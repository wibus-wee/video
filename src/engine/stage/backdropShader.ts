import { clamp, easeInOutCubic } from '../math';
import type { BackdropKind, BackdropState, SceneSegment, TimelineSpec } from '../types';

export const BACKDROP_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.999, 1.0);
}
`;

/**
 * Procedural Linear-HDR Atmospheric Backdrop Shader supporting 4 modes:
 * 0 = dark-desk       (matte near-black void; studio floor handles lighting)
 * 1 = aurora-cloud    (Offloop 0:01 / 0:07 luminous drifting sky/aurora cloud wash)
 * 2 = halftone-matrix (Offloop 0:14 animated dot-matrix light wave over deep cobalt)
 * 3 = cosmic-horizon  (Offloop 0:21 / 0:36 curved planetary atmosphere arc + drifting comet)
 *
 * Packs far depth (uFarDepth) in Alpha so DoF naturally softens the distant backdrop.
 */
export const BACKDROP_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform int uKind;
uniform vec3 uBaseColor;
uniform vec3 uPrimaryColor;
uniform vec3 uSecondaryColor;
uniform float uTime;
uniform float uSpeed;
uniform float uIntensity;
uniform float uHalftoneDensity;
uniform float uHorizonOffset;
uniform float uAspect;
uniform float uEnergy;
uniform float uBeatPulse;
uniform float uArc;
uniform float uFarDepth;
uniform float uTransitionFlash;
uniform float uTransitionDim;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2d(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += amp * noise2d(p);
    p = rot * p * 2.02 + vec2(13.1, 7.7);
    amp *= 0.5;
  }
  return v;
}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

void main() {
  vec3 baseLin = srgbToLinear(uBaseColor);
  vec3 primLin = srgbToLinear(uPrimaryColor);
  vec3 secLin = srgbToLinear(uSecondaryColor);

  float t = uTime * uSpeed;
  vec2 uv = vUv;
  vec2 centered = (uv - 0.5) * vec2(uAspect, 1.0);
  vec3 col = baseLin;

  if (uKind == 1) {
    // ── Aurora Cloud: fluid volumetric blue-white cloud wash (Offloop Intro / Introducing) ──
    vec2 p = centered * 1.35 + vec2(t * 0.08, -t * 0.05);
    float n1 = fbm(p);
    float n2 = fbm(p * 1.7 - vec2(n1 * 0.65, t * 0.11));
    float sweep = smoothstep(-0.7, 0.75, centered.x * 0.45 + centered.y * 0.55 + (n2 - 0.5) * 0.9);
    float coreGlow = exp(-dot(centered - vec2(-0.1, 0.12), centered - vec2(-0.1, 0.12)) * 1.45);
    float breath = 1.0 + uArc * 0.18 + uBeatPulse * 0.12;

    col = mix(baseLin, primLin, clamp(sweep * 0.85 + n1 * 0.35, 0.0, 1.0));
    col = mix(col, secLin, clamp(pow(n2, 1.45) * 0.75 + coreGlow * 0.42, 0.0, 1.0));
    col *= uIntensity * breath;
  } else if (uKind == 2) {
    // ── Halftone Matrix: kinetic dot-matrix wave over deep atmospheric gradient ──
    float wave = fbm(centered * 1.4 + vec2(t * 0.14, -t * 0.09));
    float radial = exp(-dot(centered - vec2(0.0, -0.05), centered - vec2(0.0, -0.05)) * 1.35);
    float field = clamp(radial * 0.72 + wave * 0.58 + uEnergy * 0.18 + uBeatPulse * 0.12, 0.0, 1.0);

    // Crisp halftone circular dots scaled by underlying luminance field
    vec2 grid = uv * vec2(uHalftoneDensity * uAspect, uHalftoneDensity);
    vec2 cellFrac = fract(grid) - 0.5;
    float dotRadius = clamp(0.11 + field * 0.34, 0.08, 0.46);
    float dotDist = length(cellFrac);
    float dotMask = 1.0 - smoothstep(dotRadius - 0.06, dotRadius + 0.06, dotDist);

    vec3 bgGrad = mix(baseLin, primLin * 0.32, clamp(radial * 0.9 + wave * 0.3, 0.0, 1.0));
    vec3 dotColor = mix(primLin, secLin, smoothstep(0.35, 0.92, field));
    col = mix(bgGrad, dotColor, dotMask * (0.28 + 0.72 * field)) * uIntensity;
  } else if (uKind == 3) {
    // ── Cosmic Horizon: curved planetary light arc + dispersion rim + drifting star/comet ──
    vec2 arcCenter = vec2(0.18, -1.72 + uHorizonOffset * 0.4);
    float distArc = length(centered - arcCenter);
    float arcRadius = 1.62;
    float signedD = distArc - arcRadius;

    // Tight bright atmospheric horizon band + wider soft outer nebula bloom
    float horizonCore = exp(-abs(signedD) * 16.0);
    float outerAura = exp(-max(signedD, 0.0) * 4.2) * smoothstep(-0.35, 0.04, signedD);
    float innerShadow = smoothstep(0.06, -0.18, signedD);
    float swirl = fbm(centered * 2.1 + vec2(t * 0.06, t * 0.03));
    float breath = 1.0 + uArc * 0.22 + uBeatPulse * 0.14;

    col = baseLin;
    col += primLin * outerAura * (0.65 + 0.35 * swirl) * breath;
    col += secLin * horizonCore * (0.95 + 0.25 * uBeatPulse);
    // Subtle dark planetary limb occlusion underneath the horizon curve
    col = mix(col, baseLin * 0.45, innerShadow * 0.62);

    // Drifting luminous comet/glint streaking softly across the upper sky
    float cometPhase = fract(t * 0.12);
    vec2 cometPos = vec2(mix(-0.65, 0.65, cometPhase), mix(0.28, -0.02, cometPhase));
    vec2 dComet = centered - cometPos;
    // Slight diagonal motion tail
    float cometCore = exp(-dot(dComet, dComet) * 950.0);
    float cometHalo = exp(-dot(dComet, dComet) * 42.0) * 0.32;
    col += secLin * (cometCore * 2.2 + cometHalo) * (0.6 + 0.4 * uArc);
    col *= uIntensity;
  } else if (uKind == 4) {
    // ── Solid Light Studio Cut (crisp white/off-white editorial card with subtle sky tint at top) ──
    float topTint = smoothstep(0.62, 1.0, uv.y) * 0.14;
    col = mix(baseLin, primLin, topTint) * uIntensity;
  }

  // Apply transition dim (dip-to-black) and light-flash blooms seamlessly in linear HDR
  col *= uTransitionDim;
  col += secLin * uTransitionFlash * 1.45;

  gl_FragColor = vec4(max(col, vec3(0.0)), uFarDepth);
}
`;

export const BACKDROP_KIND_INT: Record<BackdropKind, number> = {
  'dark-desk': 0,
  'aurora-cloud': 1,
  'halftone-matrix': 2,
  'cosmic-horizon': 3,
  'solid-light': 4,
};

export interface ResolvedSceneState {
  active: SceneSegment | null;
  backdrop: BackdropState;
  transitionDim: number;
  transitionFlash: number;
}

export const DEFAULT_DARK_DESK_BACKDROP: BackdropState = {
  kind: 'dark-desk',
  baseColor: '#080809',
  primaryColor: '#161618',
  secondaryColor: '#e85d38',
  speed: 1,
  intensity: 1,
};

/**
 * Resolves the active `SceneSegment`, backdrop config, and GPU transition modulation
 * (`transitionDim` for dip-to-black / dissolve, `transitionFlash` for light-flash) at time `t`.
 */
export function resolveSceneAt(timeline: TimelineSpec, t: number): ResolvedSceneState {
  const scenes = timeline.scenes;
  if (!scenes || scenes.length === 0) {
    return {
      active: null,
      backdrop: DEFAULT_DARK_DESK_BACKDROP,
      transitionDim: 1,
      transitionFlash: 0,
    };
  }

  let active = scenes[scenes.length - 1];
  for (const s of scenes) {
    if (t >= s.startSec && t < s.endSec) {
      active = s;
      break;
    }
  }
  if (t < scenes[0].startSec) active = scenes[0];

  let transitionDim = 1;
  let transitionFlash = 0;

  const transDur = active.transitionDurationSec ?? 0.45;
  const elapsed = t - active.startSec;
  if (transDur > 0.01 && elapsed >= 0 && elapsed < transDur) {
    const u = easeInOutCubic(clamp(elapsed / transDur, 0, 1));
    if (active.transitionIn === 'dip-black') {
      transitionDim = u;
    } else if (active.transitionIn === 'dissolve') {
      transitionDim = 0.35 + 0.65 * u;
    } else if (active.transitionIn === 'light-flash') {
      transitionFlash = Math.pow(1 - u, 2.2) * 0.85;
    }
  }

  return {
    active,
    backdrop: active.backdrop,
    transitionDim,
    transitionFlash,
  };
}
