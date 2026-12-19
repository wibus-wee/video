import * as THREE from 'three';
import type { InspectPassMode } from '../types';

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOF_VERTEX_GLSL3 = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Pass 2 — Depth of Field (Golden-Angle Vogel Disk Spiral Gather, GLSL3 explicit textureLod).
 * Using explicit textureLod eliminates 2x2 pixel-quad derivative seams across the focus boundary
 * while pre-filtering thin 1px lines so low interactive tap counts never stamp ghost wireframes.
 */
const DOF_FRAGMENT_GLSL3 = /* glsl */ `
precision highp float;

uniform sampler2D uScene;
uniform vec2 uResolution;
uniform float uFocusDistance;
uniform float uFocusTolerance;
uniform float uBlurScale;
uniform float uMaxBlurFraction;
uniform int uTaps;

in vec2 vUv;
out vec4 fragColor;

const float GOLDEN_ANGLE = 2.399963229728653;
const float TWO_PI = 6.283185307179586;

// Jimenez (2014) Interleaved Gradient Noise: breaks spiral tap coherence into smooth filmic bokeh
float interleavedGradientNoise(vec2 pixelCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(pixelCoord, magic.xy)));
}

float computeCoC(float dist) {
  float relErr = abs(dist - uFocusDistance) / max(uFocusDistance, 1.0);
  float excess = max(relErr - uFocusTolerance, 0.0);
  float coc = excess * uBlurScale * 1.65;
  return clamp(coc, 0.0, uMaxBlurFraction);
}

void main() {
  vec4 center = textureLod(uScene, vUv, 0.0);
  float centerDist = center.a;
  float centerCoC = computeCoC(centerDist);

  if (centerCoC < 0.0005 || uTaps <= 1) {
    fragColor = vec4(center.rgb, centerCoC);
    return;
  }

  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 radiusUv = vec2(centerCoC / aspect, centerCoC);

  float radiusPx = centerCoC * uResolution.y;
  float tapsF = float(uTaps);
  float tapSpacingPx = radiusPx / max(sqrt(tapsF) * 0.58, 1.0);
  float lod = clamp(log2(max(tapSpacingPx, 1.0)), 0.0, 4.5);

  float jitterAngle = interleavedGradientNoise(gl_FragCoord.xy) * TWO_PI;

  vec3 accum = center.rgb;
  float totalWeight = 1.0;

  for (int i = 0; i < 256; i++) {
    if (i >= uTaps) break;
    float idx = float(i);
    float r = sqrt((idx + 0.5) / tapsF);
    float theta = idx * GOLDEN_ANGLE + jitterAngle;
    vec2 offset = vec2(cos(theta), sin(theta)) * r * radiusUv;

    vec2 sampleUv = clamp(vUv + offset, vec2(0.001), vec2(0.999));
    float tapDist = textureLod(uScene, sampleUv, 0.0).a;
    vec3 tapRgb = textureLod(uScene, sampleUv, lod).rgb;
    float tapCoC = computeCoC(tapDist);

    float w = tapDist < centerDist ? smoothstep(0.0, centerCoC + 0.002, tapCoC + 0.002) : 1.0;
    float weight = max(w, 0.22);

    accum += tapRgb * weight;
    totalWeight += weight;
  }

  fragColor = vec4(accum / totalWeight, centerCoC);
}
`;

/**
 * Pass 3 — Per-channel soft-threshold downsample for optical Bloom (1/4 size).
 */
const BLOOM_EXTRACT_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uInput;
uniform float uThreshold;

varying vec2 vUv;

void main() {
  vec3 col = texture2D(uInput, vUv).rgb;
  // Per-channel soft knee preserves rich hue saturation on colored cursors & badges
  float knee = 0.25;
  vec3 soft = clamp(col - uThreshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / max(4.0 * knee, 0.0001);
  vec3 extracted = max(col - uThreshold, soft);
  gl_FragColor = vec4(max(extracted, vec3(0.0)), 1.0);
}
`;

/**
 * Passes 4-9 — Separable 9-tap Gaussian blur (run 3x H+V at 1/4 resolution).
 */
const BLOOM_BLUR_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uInput;
uniform vec2 uTexelSize;
uniform vec2 uDirection;
uniform float uSpread;

varying vec2 vUv;

void main() {
  vec2 stepUv = uDirection * uTexelSize * uSpread;
  vec3 sum = texture2D(uInput, vUv).rgb * 0.2270270270;
  sum += texture2D(uInput, vUv + stepUv * 1.3846153846).rgb * 0.3162162162;
  sum += texture2D(uInput, vUv - stepUv * 1.3846153846).rgb * 0.3162162162;
  sum += texture2D(uInput, vUv + stepUv * 3.2307692308).rgb * 0.0702702703;
  sum += texture2D(uInput, vUv - stepUv * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}
`;

/**
 * Pass 10 — Final film grade & diagnostic pass visualizer.
 * Exposure -> Bloom composite -> Filmic Shoulder -> Vignette -> Linear->sRGB -> Grain.
 */
const FINAL_COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;

uniform sampler2D uScene;
uniform sampler2D uDof;
uniform sampler2D uBloom;
uniform float uExposure;
uniform float uBloomIntensity;
uniform float uShoulderKnee;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;
uniform float uFocusDistance;
uniform float uMaxBlurFraction;
uniform int uInspectMode; // 0=final, 1=scene, 2=depth, 3=coc, 4=dof, 5=bloom, 6=macro-split
uniform float uMacroSplitPos;

varying vec2 vUv;

vec3 filmicShoulder(vec3 x, float knee) {
  vec3 over = max(x - knee, vec3(0.0));
  vec3 compressed = knee + (1.0 - knee) * (over / (over + max(1.0 - knee, 0.001)));
  return mix(x, compressed, step(vec3(knee), x));
}

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 cocHeatmap(float cocNorm) {
  // Deep indigo for in-focus band -> violet -> magenta -> warm rose for out-of-focus
  vec3 c0 = vec3(0.05, 0.02, 0.16);
  vec3 c1 = vec3(0.28, 0.05, 0.44);
  vec3 c2 = vec3(0.68, 0.08, 0.48);
  vec3 c3 = vec3(0.95, 0.28, 0.46);
  float t = clamp(cocNorm, 0.0, 1.0);
  if (t < 0.33) return mix(c0, c1, t / 0.33);
  if (t < 0.66) return mix(c1, c2, (t - 0.33) / 0.33);
  return mix(c2, c3, (t - 0.66) / 0.34);
}

void main() {
  vec4 sceneSample = texture2D(uScene, vUv);
  vec4 dofSample = texture2D(uDof, vUv);
  vec3 bloomSample = texture2D(uBloom, vUv).rgb;

  // Diagnostic pass visualizers
  if (uInspectMode == 1) {
    vec3 col = linearToSrgb(filmicShoulder(sceneSample.rgb * uExposure, uShoulderKnee));
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  if (uInspectMode == 2) {
    float rel = (sceneSample.a - uFocusDistance * 0.5) / max(uFocusDistance, 1.0);
    float d = clamp(rel, 0.0, 1.0);
    gl_FragColor = vec4(vec3(d), 1.0);
    return;
  }
  if (uInspectMode == 3) {
    float cocNorm = dofSample.a / max(uMaxBlurFraction, 0.001);
    gl_FragColor = vec4(cocHeatmap(cocNorm), 1.0);
    return;
  }
  if (uInspectMode == 4) {
    vec3 col = linearToSrgb(filmicShoulder(dofSample.rgb * uExposure, uShoulderKnee));
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  if (uInspectMode == 5) {
    vec3 col = linearToSrgb(filmicShoulder(bloomSample * uExposure * 1.8, 0.85));
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  if (uInspectMode == 6) {
    vec3 col = linearToSrgb(filmicShoulder(sceneSample.rgb * uExposure, uShoulderKnee));
    // Crisp 1px vertical divider line for macro split view
    if (abs(vUv.x - uMacroSplitPos) < 0.0012) {
      col = vec3(0.95, 0.95, 0.98);
    }
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Pass 10: Final film composite
  vec3 linear = (dofSample.rgb + bloomSample * uBloomIntensity) * uExposure;
  vec3 graded = filmicShoulder(linear, uShoulderKnee);

  // Smooth optical vignette
  vec2 centered = (vUv - 0.5) * vec2(1.15, 1.0);
  float vig = 1.0 - dot(centered, centered) * uVignette;
  graded *= clamp(vig, 0.0, 1.0);

  vec3 srgb = linearToSrgb(graded);

  // Subtle deterministic film grain keyed to frame timestamp
  float grainSeed = floor(uTime * 24.0);
  float n = (hash12(gl_FragCoord.xy + vec2(grainSeed * 17.3, grainSeed * 31.7)) - 0.5) * 2.0;
  srgb = clamp(srgb + n * uGrain * 0.045, 0.0, 1.0);

  gl_FragColor = vec4(srgb, 1.0);
}
`;

export interface PostProcessUniforms {
  focusDistance: number;
  focusTolerance: number;
  blurScale: number;
  maxBlurFraction: number;
  dofTaps: number;
  exposure: number;
  bloomIntensity: number;
  bloomThreshold: number;
  shoulderKnee: number;
  vignette: number;
  grain: number;
  time: number;
  inspectMode: InspectPassMode;
  macroSplitPos: number;
}

const INSPECT_MODE_INT: Record<InspectPassMode, number> = {
  final: 0,
  scene: 1,
  depth: 2,
  coc: 3,
  dof: 4,
  bloom: 5,
  'macro-split': 6,
};

/**
 * 10-Pass Linear HDR Post-Processing Pipeline:
 * Pass 1: Scene HDR + Depth in Alpha
 * Pass 2: Golden-angle Vogel disk DoF (up to 256 taps)
 * Pass 3: Per-channel Bloom extract (1/4 res)
 * Pass 4-9: 3x separable H+V Gaussian blur (1/4 res)
 * Pass 10: Exposure, filmic shoulder, vignette, sRGB, grain
 */
export class PostProcessPipeline {
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadGeometry = new THREE.PlaneGeometry(2, 2);
  private readonly quadMesh: THREE.Mesh;

  private readonly dofMaterial: THREE.ShaderMaterial;
  private readonly bloomExtractMaterial: THREE.ShaderMaterial;
  private readonly bloomBlurMaterial: THREE.ShaderMaterial;
  private readonly finalMaterial: THREE.ShaderMaterial;

  public sceneRT: THREE.WebGLRenderTarget;
  private dofRT: THREE.WebGLRenderTarget;
  private bloomA: THREE.WebGLRenderTarget;
  private bloomB: THREE.WebGLRenderTarget;

  private width = 1;
  private height = 1;
  private readonly textureType: THREE.TextureDataType;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    const isWebGL2 = renderer.capabilities.isWebGL2;
    const hasHalfFloat =
      isWebGL2 &&
      (renderer.extensions.has('EXT_color_buffer_float') ||
        renderer.extensions.has('EXT_color_buffer_half_float'));

    this.textureType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
    if (!hasHalfFloat) {
      console.warn(
        '[PostProcessPipeline] HalfFloat render targets unavailable; falling back to UnsignedByteType.'
      );
    }

    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));

    this.sceneRT = this.createTarget(this.width, this.height, true, isWebGL2);
    this.dofRT = this.createTarget(this.width, this.height, false, false);
    const bw = Math.max(1, Math.floor(this.width / 4));
    const bh = Math.max(1, Math.floor(this.height / 4));
    this.bloomA = this.createTarget(bw, bh, false, false);
    this.bloomB = this.createTarget(bw, bh, false, false);

    this.dofMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: DOF_VERTEX_GLSL3,
      fragmentShader: DOF_FRAGMENT_GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uScene: { value: this.sceneRT.texture },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uFocusDistance: { value: 1000 },
        uFocusTolerance: { value: 0.012 },
        uBlurScale: { value: 0.05 },
        uMaxBlurFraction: { value: 0.045 },
        uTaps: { value: 48 },
      },
    });

    this.bloomExtractMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BLOOM_EXTRACT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uInput: { value: this.dofRT.texture },
        uThreshold: { value: 0.55 },
      },
    });

    this.bloomBlurMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BLOOM_BLUR_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uInput: { value: this.bloomA.texture },
        uTexelSize: { value: new THREE.Vector2(1 / bw, 1 / bh) },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uSpread: { value: 1.0 },
      },
    });

    this.finalMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: FINAL_COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uScene: { value: this.sceneRT.texture },
        uDof: { value: this.dofRT.texture },
        uBloom: { value: this.bloomA.texture },
        uExposure: { value: 1.75 },
        uBloomIntensity: { value: 0.55 },
        uShoulderKnee: { value: 0.7 },
        uVignette: { value: 0.6 },
        uGrain: { value: 0.05 },
        uTime: { value: 0 },
        uFocusDistance: { value: 1000 },
        uMaxBlurFraction: { value: 0.045 },
        uInspectMode: { value: 0 },
        uMacroSplitPos: { value: 0.5 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeometry, this.finalMaterial);
    this.quadScene.add(this.quadMesh);
  }

  private createTarget(
    width: number,
    height: number,
    depthBuffer: boolean,
    withMipmaps = false
  ): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(width, height, {
      minFilter: withMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: this.textureType,
      depthBuffer,
      stencilBuffer: false,
      generateMipmaps: withMipmaps,
    });
  }

  public resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height) return;

    this.width = w;
    this.height = h;
    this.sceneRT.setSize(w, h);
    this.dofRT.setSize(w, h);

    const bw = Math.max(1, Math.floor(w / 4));
    const bh = Math.max(1, Math.floor(h / 4));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);

    this.dofMaterial.uniforms.uResolution.value.set(w, h);
    this.bloomBlurMaterial.uniforms.uTexelSize.value.set(1 / bw, 1 / bh);
  }

  /**
   * Executes Passes 2–10 assuming Pass 1 has already been rendered into `this.sceneRT`.
   */
  public executePasses(
    renderer: THREE.WebGLRenderer,
    params: PostProcessUniforms,
    outputTarget: THREE.WebGLRenderTarget | null = null
  ): void {
    // Pass 2: Depth of Field
    this.dofMaterial.uniforms.uScene.value = this.sceneRT.texture;
    this.dofMaterial.uniforms.uFocusDistance.value = params.focusDistance;
    this.dofMaterial.uniforms.uFocusTolerance.value = params.focusTolerance;
    this.dofMaterial.uniforms.uBlurScale.value = params.blurScale;
    this.dofMaterial.uniforms.uMaxBlurFraction.value = params.maxBlurFraction;
    this.dofMaterial.uniforms.uTaps.value = Math.max(1, Math.min(256, Math.round(params.dofTaps)));

    this.quadMesh.material = this.dofMaterial;
    renderer.setRenderTarget(this.dofRT);
    renderer.render(this.quadScene, this.quadCamera);

    // Pass 3: Bloom extract at 1/4 resolution
    this.bloomExtractMaterial.uniforms.uInput.value = this.dofRT.texture;
    this.bloomExtractMaterial.uniforms.uThreshold.value = params.bloomThreshold;
    this.quadMesh.material = this.bloomExtractMaterial;
    renderer.setRenderTarget(this.bloomA);
    renderer.render(this.quadScene, this.quadCamera);

    // Passes 4–9: 3x separable H + V Gaussian blur
    this.quadMesh.material = this.bloomBlurMaterial;
    const spreads = [1.0, 1.85, 2.9];
    for (let i = 0; i < spreads.length; i++) {
      this.bloomBlurMaterial.uniforms.uSpread.value = spreads[i];

      // Horizontal
      this.bloomBlurMaterial.uniforms.uInput.value = this.bloomA.texture;
      this.bloomBlurMaterial.uniforms.uDirection.value.set(1, 0);
      renderer.setRenderTarget(this.bloomB);
      renderer.render(this.quadScene, this.quadCamera);

      // Vertical
      this.bloomBlurMaterial.uniforms.uInput.value = this.bloomB.texture;
      this.bloomBlurMaterial.uniforms.uDirection.value.set(0, 1);
      renderer.setRenderTarget(this.bloomA);
      renderer.render(this.quadScene, this.quadCamera);
    }

    // Pass 10: Final film composite (or diagnostic mode)
    this.finalMaterial.uniforms.uScene.value = this.sceneRT.texture;
    this.finalMaterial.uniforms.uDof.value = this.dofRT.texture;
    this.finalMaterial.uniforms.uBloom.value = this.bloomA.texture;
    this.finalMaterial.uniforms.uExposure.value = params.exposure;
    this.finalMaterial.uniforms.uBloomIntensity.value = params.bloomIntensity;
    this.finalMaterial.uniforms.uShoulderKnee.value = params.shoulderKnee;
    this.finalMaterial.uniforms.uVignette.value = params.vignette;
    this.finalMaterial.uniforms.uGrain.value = params.grain;
    this.finalMaterial.uniforms.uTime.value = params.time;
    this.finalMaterial.uniforms.uFocusDistance.value = params.focusDistance;
    this.finalMaterial.uniforms.uMaxBlurFraction.value = params.maxBlurFraction;
    this.finalMaterial.uniforms.uInspectMode.value = INSPECT_MODE_INT[params.inspectMode];
    this.finalMaterial.uniforms.uMacroSplitPos.value = params.macroSplitPos;

    this.quadMesh.material = this.finalMaterial;
    renderer.setRenderTarget(outputTarget);
    renderer.render(this.quadScene, this.quadCamera);
  }

  /**
   * Executes Passes 2–9 once, then draws all 6 diagnostic passes into a 3x2 grid
   * on the default framebuffer using WebGL scissor/viewport tiles.
   */
  public executeSixPassGrid(
    renderer: THREE.WebGLRenderer,
    params: PostProcessUniforms,
    cssWidth: number,
    cssHeight: number,
    gapPx = 8
  ): void {
    // Pass 2: Depth of Field
    this.dofMaterial.uniforms.uScene.value = this.sceneRT.texture;
    this.dofMaterial.uniforms.uFocusDistance.value = params.focusDistance;
    this.dofMaterial.uniforms.uFocusTolerance.value = params.focusTolerance;
    this.dofMaterial.uniforms.uBlurScale.value = params.blurScale;
    this.dofMaterial.uniforms.uMaxBlurFraction.value = params.maxBlurFraction;
    this.dofMaterial.uniforms.uTaps.value = Math.max(1, Math.min(256, Math.round(params.dofTaps)));

    this.quadMesh.material = this.dofMaterial;
    renderer.setRenderTarget(this.dofRT);
    renderer.render(this.quadScene, this.quadCamera);

    // Pass 3: Bloom extract at 1/4 resolution
    this.bloomExtractMaterial.uniforms.uInput.value = this.dofRT.texture;
    this.bloomExtractMaterial.uniforms.uThreshold.value = params.bloomThreshold;
    this.quadMesh.material = this.bloomExtractMaterial;
    renderer.setRenderTarget(this.bloomA);
    renderer.render(this.quadScene, this.quadCamera);

    // Passes 4–9: 3x separable H + V Gaussian blur
    this.quadMesh.material = this.bloomBlurMaterial;
    const spreads = [1.0, 1.85, 2.9];
    for (let i = 0; i < spreads.length; i++) {
      this.bloomBlurMaterial.uniforms.uSpread.value = spreads[i];
      this.bloomBlurMaterial.uniforms.uInput.value = this.bloomA.texture;
      this.bloomBlurMaterial.uniforms.uDirection.value.set(1, 0);
      renderer.setRenderTarget(this.bloomB);
      renderer.render(this.quadScene, this.quadCamera);

      this.bloomBlurMaterial.uniforms.uInput.value = this.bloomB.texture;
      this.bloomBlurMaterial.uniforms.uDirection.value.set(0, 1);
      renderer.setRenderTarget(this.bloomA);
      renderer.render(this.quadScene, this.quadCamera);
    }

    // Common Pass 10 uniforms
    this.finalMaterial.uniforms.uScene.value = this.sceneRT.texture;
    this.finalMaterial.uniforms.uDof.value = this.dofRT.texture;
    this.finalMaterial.uniforms.uBloom.value = this.bloomA.texture;
    this.finalMaterial.uniforms.uExposure.value = params.exposure;
    this.finalMaterial.uniforms.uBloomIntensity.value = params.bloomIntensity;
    this.finalMaterial.uniforms.uShoulderKnee.value = params.shoulderKnee;
    this.finalMaterial.uniforms.uVignette.value = params.vignette;
    this.finalMaterial.uniforms.uGrain.value = params.grain;
    this.finalMaterial.uniforms.uTime.value = params.time;
    this.finalMaterial.uniforms.uFocusDistance.value = params.focusDistance;
    this.finalMaterial.uniforms.uMaxBlurFraction.value = params.maxBlurFraction;
    this.finalMaterial.uniforms.uMacroSplitPos.value = params.macroSplitPos;

    this.quadMesh.material = this.finalMaterial;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, cssWidth, cssHeight);
    renderer.setClearColor(0x080809, 1);
    renderer.clear();

    const cols = 3;
    const rows = 2;
    const tileW = (cssWidth - gapPx * (cols - 1)) / cols;
    const tileH = (cssHeight - gapPx * (rows - 1)) / rows;

    // Top row: Scene, Depth, CoC  |  Bottom row: DoF, Bloom, Final
    const layout: Array<{ mode: InspectPassMode; col: number; rowFromTop: number }> = [
      { mode: 'scene', col: 0, rowFromTop: 0 },
      { mode: 'depth', col: 1, rowFromTop: 0 },
      { mode: 'coc', col: 2, rowFromTop: 0 },
      { mode: 'dof', col: 0, rowFromTop: 1 },
      { mode: 'bloom', col: 1, rowFromTop: 1 },
      { mode: 'final', col: 2, rowFromTop: 1 },
    ];

    renderer.setScissorTest(true);
    for (const tile of layout) {
      const x = tile.col * (tileW + gapPx);
      // WebGL viewport origin is bottom-left
      const y = (rows - 1 - tile.rowFromTop) * (tileH + gapPx);
      renderer.setViewport(x, y, tileW, tileH);
      renderer.setScissor(x, y, tileW, tileH);
      this.finalMaterial.uniforms.uInspectMode.value = INSPECT_MODE_INT[tile.mode];
      renderer.render(this.quadScene, this.quadCamera);
    }

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, cssWidth, cssHeight);
  }

  public dispose(): void {
    this.sceneRT.dispose();
    this.dofRT.dispose();
    this.bloomA.dispose();
    this.bloomB.dispose();
    this.quadGeometry.dispose();
    this.dofMaterial.dispose();
    this.bloomExtractMaterial.dispose();
    this.bloomBlurMaterial.dispose();
    this.finalMaterial.dispose();
  }
}
