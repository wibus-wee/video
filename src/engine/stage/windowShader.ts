export const WINDOW_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

/**
 * Physical display fragment shader:
 * - Quantizes UV into discrete Retina display pixels (floor(uv * uDisplayPixels) + 0.5)
 * - Optional shader-level cursor paint-out + phosphor afterglow without duplicate PNG captures
 * - R/G/B subpixel stripe mask with energy-conserving gain & internal glass glow
 * - Anti-moiré adaptive blend driven by fwidth(pxCoord)
 * - Analytical Gaussian overhead light pool + Fresnel glass sheen + anodized bezel rim
 * - Outputs linear HDR light in RGB and Euclidean lens distance in Alpha for DoF pass
 */
export const WINDOW_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uMap;
uniform vec2 uWindowSizePt;
uniform vec2 uDisplayPixels;
uniform float uMipBias;
uniform float uSubpixelEnabled;
uniform float uSubpixelGap;
uniform vec2 uSubpixelRows;
uniform float uSubpixelGain;
uniform float uGlassGlow;

uniform vec4 uCursorBoxPt; // [x, y, w, h] in logical points from top-left; w <= 0 disables
uniform float uCursorLevel;

uniform vec2 uLightCenterPt;
uniform float uLightSigmaPt;
uniform vec2 uLightRange;

uniform float uGlassSheen;
uniform float uRimWidthPt;
uniform float uRimIntensity;
uniform float uCornerRadiusPt;
uniform float uOpacity;
uniform float uTransparentMode; // 0 = opaque display window, 1 = transparent floating glass UI

uniform float uMacroSplitMode; // 0 = normal, 1 = split (left raw pixels, right subpixel mask)
uniform float uMacroSplitPos;  // [0, 1] screen-space UV split X
uniform vec2 uViewportSize;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

float sdRoundedBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + vec2(radius);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
}

float stripeBand(float x, float lo, float hi) {
  float edge = 0.018;
  return smoothstep(lo - edge, lo + edge, x) * (1.0 - smoothstep(hi - edge, hi + edge, x));
}

vec3 sampleWithCursorPaintOut(vec2 uv, float bias) {
  vec3 col = texture2D(uMap, uv, bias).rgb;
  if (uCursorBoxPt.z > 0.0 && uCursorLevel < 0.999) {
    // Convert UV (origin bottom-left) into UI logical points (origin top-left)
    vec2 ptTopLeft = vec2(uv.x * uWindowSizePt.x, (1.0 - uv.y) * uWindowSizePt.y);
    bool inBox =
      ptTopLeft.x >= uCursorBoxPt.x &&
      ptTopLeft.x <= (uCursorBoxPt.x + uCursorBoxPt.z) &&
      ptTopLeft.y >= uCursorBoxPt.y &&
      ptTopLeft.y <= (uCursorBoxPt.y + uCursorBoxPt.w);

    if (inBox) {
      vec2 bgUv = vec2(min(uv.x + 2.5 / uDisplayPixels.x, 1.0), uv.y);
      vec3 bg = texture2D(uMap, bgUv, bias).rgb;
      col = mix(bg, col, clamp(uCursorLevel, 0.0, 1.0));
    }
  }
  return srgbToLinear(col);
}

void main() {
  // Window-local coordinates centered at (0, 0) in logical points
  vec2 localPt = (vUv - 0.5) * uWindowSizePt;
  vec2 halfSize = uWindowSizePt * 0.5;
  float distEdge = sdRoundedBox(localPt, halfSize, uCornerRadiusPt);

  // Soft antialiased alpha cutout outside rounded window corners
  if (distEdge > 0.5) {
    discard;
  }

  // Transparent floating glass mode: discard empty regions around floating bubbles/cards
  float texAlpha = texture2D(uMap, vUv).a;
  if (uTransparentMode > 0.5 && (texAlpha < 0.04 || uOpacity < 0.005)) {
    discard;
  }

  // Display pixel quantization and screen-space footprint for anti-moiré
  vec2 pxCoord = vUv * uDisplayPixels;
  vec2 cellUv = (floor(pxCoord) + 0.5) / uDisplayPixels;
  vec2 cellFrac = fract(pxCoord);
  vec2 fw = fwidth(pxCoord);
  float footprint = max(fw.x, fw.y);

  // Sample both smooth mip-filtered color and cell-quantized pixel color
  vec3 smoothCol = sampleWithCursorPaintOut(vUv, uMipBias);
  vec3 cellCol = sampleWithCursorPaintOut(cellUv, -1.0);

  // Physical RGB subpixel stripe mask
  float rowMask =
    smoothstep(uSubpixelRows.x - 0.02, uSubpixelRows.x + 0.02, cellFrac.y) *
    (1.0 - smoothstep(uSubpixelRows.y - 0.02, uSubpixelRows.y + 0.02, cellFrac.y));

  float third = 1.0 / 3.0;
  float halfGap = uSubpixelGap * 0.5;
  float rMask = stripeBand(cellFrac.x, halfGap, third - halfGap);
  float gMask = stripeBand(cellFrac.x, third + halfGap, 2.0 * third - halfGap);
  float bMask = stripeBand(cellFrac.x, 2.0 * third + halfGap, 1.0 - halfGap);

  vec3 subpixelMask = vec3(rMask, gMask, bMask) * rowMask;
  vec3 subpixelLit = cellCol * (subpixelMask * uSubpixelGain + uGlassGlow);

  // Anti-moiré detail factor: fades out subpixels smoothly before pixels shrink below ~3 screen px
  float detailFac = (1.0 - smoothstep(0.10, 0.30, footprint)) * uSubpixelEnabled;
  vec3 displayCol = mix(smoothCol, subpixelLit, detailFac);

  // Optional macro inspection split view (left = raw pixel grid, right = RGB subpixel mask)
  if (uMacroSplitMode > 0.5) {
    float screenX = gl_FragCoord.x / max(uViewportSize.x, 1.0);
    if (screenX < uMacroSplitPos) {
      float gridX = 1.0 - smoothstep(0.0, 0.06, min(cellFrac.x, 1.0 - cellFrac.x));
      float gridY = 1.0 - smoothstep(0.0, 0.06, min(cellFrac.y, 1.0 - cellFrac.y));
      float grid = max(gridX, gridY) * 0.14;
      displayCol = cellCol + vec3(grid * 0.25);
    } else {
      displayCol = subpixelLit;
    }
  }

  // Analytical 2D Gaussian overhead light pool
  vec2 deltaLight = localPt - uLightCenterPt;
  float gauss = exp(-dot(deltaLight, deltaLight) / max(2.0 * uLightSigmaPt * uLightSigmaPt, 1.0));
  float lightPool = mix(uLightRange.x, uLightRange.y, gauss);

  // Fresnel grazing-angle glass sheen + beveled window rim
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndotv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndotv, 4.0);
  vec3 sheen = vec3(0.86, 0.90, 1.0) * fresnel * uGlassSheen * lightPool;

  float rimBand = smoothstep(-uRimWidthPt, 0.0, distEdge) * (1.0 - smoothstep(0.0, 0.6, distEdge));
  vec3 rimCol = vec3(0.85, 0.88, 0.96) * rimBand * uRimIntensity * lightPool;

  // Anti-aliased outer edge mask (skip outer rectangle rim when rendering free-floating glass cards)
  float cornerMask = 1.0 - smoothstep(-0.6, 0.5, distEdge);
  float rimFactor = uTransparentMode > 0.5 ? 0.0 : 1.0;
  vec3 emission = (displayCol * lightPool + sheen + rimCol * rimFactor) * cornerMask * uOpacity;

  // Pack exact Euclidean lens distance into Alpha for golden-angle DoF pass
  float camDist = length(cameraPosition - vWorldPos);
  gl_FragColor = vec4(emission, camDist);
}
`;
