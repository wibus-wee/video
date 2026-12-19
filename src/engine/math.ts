import type { ShotState, TimelineSpec, Vec3 } from './types';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function inverseLerp(a: number, b: number, v: number): number {
  if (Math.abs(b - a) < 1e-8) return 0;
  return clamp((v - a) / (b - a), 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = inverseLerp(edge0, edge1, x);
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = inverseLerp(edge0, edge1, x);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function easeOutQuart(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 4);
}

export function easeInOutQuint(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 16 * c * c * c * c * c : 1 - Math.pow(-2 * c + 2, 5) / 2;
}

export function remap(
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
  value: number,
  easeFn?: (t: number) => number
): number {
  const raw = inverseLerp(inMin, inMax, value);
  const eased = easeFn ? easeFn(raw) : raw;
  return lerp(outMin, outMax, eased);
}

/**
 * Converts a 35mm equivalent focal length (mm) into vertical FOV (degrees)
 * assuming a full-frame 36x24 mm sensor height (24 mm).
 */
export function focalLengthToFovDeg(focalLengthMm: number, sensorHeightMm = 24): number {
  const safeFocal = Math.max(focalLengthMm, 1);
  return (2 * Math.atan(sensorHeightMm / (2 * safeFocal)) * 180) / Math.PI;
}

/**
 * Computes world-space camera position from polar ShotState coordinates.
 * Window lies flat on Y = 0 with +Y upward off the glass and +Z toward the bottom edge.
 */
export function sphericalCameraPosition(shot: ShotState): Vec3 {
  const elev = (shot.elevationDeg * Math.PI) / 180;
  const azim = (shot.azimuthDeg * Math.PI) / 180;
  const horiz = shot.distance * Math.cos(elev);

  return {
    x: shot.target.x + horiz * Math.sin(azim),
    y: shot.target.y + shot.distance * Math.sin(elev),
    z: shot.target.z + horiz * Math.cos(azim),
  };
}

export function vec3Distance(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Reusable beat-locked cursor blink level [0, 1]:
 * lit on every beat for `holdSec` (default 500 ms), then decays exponentially
 * with a phosphor-like afterglow (`afterglowSec`, default 26 ms).
 */
export function defaultCursorBlink(
  t: number,
  bpm = 60,
  holdSec = 0.5,
  afterglowSec = 0.026
): number {
  if (t < 0) return 0;
  const beatPeriod = 60 / Math.max(bpm, 1);
  const phase = t % beatPeriod;
  if (phase < holdSec) return 1;
  const offElapsed = phase - holdSec;
  if (afterglowSec <= 0) return 0;
  return Math.exp(-offElapsed / (afterglowSec * 0.35));
}

export interface CameraSpeedEnvelope {
  sampleRateHz: number;
  rawSpeeds: Float32Array;
  smoothedNormalized: Float32Array;
  peakSpeed: number;
}

/**
 * Derives a normalized [0, 1] camera speed envelope from `timeline.shotAt(t)`
 * using central finite differences and an asymmetric attack/release follower.
 * Both the Studio Dolly lane and Web Audio Pull filter cutoff consume this curve.
 */
export function deriveCameraSpeedCurve(
  timeline: TimelineSpec,
  sampleRateHz = 60,
  attackSec = 0.33,
  releaseSec = 2.0
): CameraSpeedEnvelope {
  const totalSamples = Math.max(2, Math.ceil(timeline.duration * sampleRateHz) + 1);
  const rawSpeeds = new Float32Array(totalSamples);
  const dt = 1 / sampleRateHz;
  const eps = Math.min(0.02, dt * 0.5);

  let peakSpeed = 0;
  for (let i = 0; i < totalSamples; i++) {
    const t = Math.min(timeline.duration, i * dt);
    const t0 = Math.max(0, t - eps);
    const t1 = Math.min(timeline.duration, t + eps);
    const span = Math.max(t1 - t0, 1e-4);
    const p0 = sphericalCameraPosition(timeline.shotAt(t0));
    const p1 = sphericalCameraPosition(timeline.shotAt(t1));
    const speed = vec3Distance(p0, p1) / span;
    rawSpeeds[i] = speed;
    if (speed > peakSpeed) peakSpeed = speed;
  }

  const smoothedNormalized = new Float32Array(totalSamples);
  const normDiv = peakSpeed > 1e-4 ? peakSpeed : 1;
  const attackAlpha = 1 - Math.exp(-dt / Math.max(attackSec * 0.35, 1e-3));
  const releaseAlpha = 1 - Math.exp(-dt / Math.max(releaseSec * 0.45, 1e-3));

  let env = 0;
  for (let i = 0; i < totalSamples; i++) {
    const target = clamp(rawSpeeds[i] / normDiv, 0, 1);
    const alpha = target > env ? attackAlpha : releaseAlpha;
    env += (target - env) * alpha;
    smoothedNormalized[i] = clamp(env, 0, 1);
  }

  return {
    sampleRateHz,
    rawSpeeds,
    smoothedNormalized,
    peakSpeed,
  };
}

export function sampleEnvelopeAt(envelope: CameraSpeedEnvelope, t: number): number {
  const idxFloat = clamp(t * envelope.sampleRateHz, 0, envelope.smoothedNormalized.length - 1);
  const i0 = Math.floor(idxFloat);
  const i1 = Math.min(i0 + 1, envelope.smoothedNormalized.length - 1);
  const frac = idxFloat - i0;
  return lerp(envelope.smoothedNormalized[i0], envelope.smoothedNormalized[i1], frac);
}

export function formatSmpte(t: number, fps = 24): string {
  const safeT = Math.max(0, t);
  const totalFrames = Math.floor(safeT * fps + 1e-5);
  const frames = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60) % 60;
  const hrs = Math.floor(totalSec / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatBarBeat(t: number, bpm = 60, beatsPerBar = 4): string {
  const beats = Math.max(0, t) * (bpm / 60);
  const bar = Math.floor(beats / beatsPerBar) + 1;
  const beat = Math.floor(beats % beatsPerBar) + 1;
  const frac = beats - Math.floor(beats);
  const div = Math.floor(frac * 4) + 1;
  const tick = Math.floor(((frac * 4) % 1) * 4) + 1;
  return `${bar} ${beat} ${div} ${tick}`;
}

export function dbToGain(db: number): number {
  if (db <= -96) return 0;
  return Math.pow(10, db / 20);
}

export function gainToDb(gain: number): number {
  if (gain <= 1e-5) return -96;
  return 20 * Math.log10(gain);
}
