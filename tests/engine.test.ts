import { describe, expect, it } from 'vitest';
import templateProject from '../projects/_template/project';
import motionTemplateProject from '../projects/_template-motion/project';
import {
  analyzeMonoSignal,
  defaultCursorBlink,
  deriveCameraSpeedCurve,
  encodeWav,
  evaluateCursorAt,
  evaluateFadeGain,
  focalLengthToFovDeg,
  formatBarBeat,
  formatSmpte,
  generateFadeCurve,
  masterNormalizeAndLimit,
  measureEbuR128,
  resolveSceneAt,
  sampleEnvelopeAt,
  sphericalCameraPosition,
} from '../src/engine';

describe('Engine Math & Procedural Timeline', () => {
  it('converts 35mm focal lengths to accurate vertical FOV degrees', () => {
    // 50mm on 24mm sensor height -> ~26.99 degrees
    expect(focalLengthToFovDeg(50)).toBeCloseTo(26.99, 1);
    // 33.1mm on 24mm sensor height -> ~39.8 degrees (matches standard 24mm film gate)
    expect(focalLengthToFovDeg(33.1)).toBeGreaterThan(35);
  });

  it('computes deterministic spherical camera coordinates', () => {
    const pos = sphericalCameraPosition({
      target: { x: 0, y: 0, z: 0 },
      distance: 1000,
      elevationDeg: 90,
      azimuthDeg: 0,
      rollDeg: 0,
      focalLengthMm: 35,
      dofBlur: 0.05,
    });
    expect(pos.x).toBeCloseTo(0, 3);
    expect(pos.y).toBeCloseTo(1000, 3);
    expect(pos.z).toBeCloseTo(0, 3);
  });

  it('derives a camera-velocity envelope peaking during the pull-back section', () => {
    const env = deriveCameraSpeedCurve(templateProject.timeline, 60);
    expect(env.peakSpeed).toBeGreaterThan(50);

    const macroSpeed = sampleEnvelopeAt(env, 2.0);
    const pullbackSpeed = sampleEnvelopeAt(env, 8.2);
    const endSpeed = sampleEnvelopeAt(env, 22.0);

    expect(pullbackSpeed).toBeGreaterThan(macroSpeed * 2);
    expect(pullbackSpeed).toBeGreaterThan(endSpeed * 2);
  });

  it('generates beat-locked cursor blink with phosphor afterglow decay', () => {
    expect(defaultCursorBlink(0.0, 60, 0.5, 0.026)).toBe(1);
    expect(defaultCursorBlink(0.49, 60, 0.5, 0.026)).toBe(1);
    const decay = defaultCursorBlink(0.51, 60, 0.5, 0.026);
    expect(decay).toBeGreaterThan(0.05);
    expect(decay).toBeLessThan(0.95);
    expect(defaultCursorBlink(0.9, 60, 0.5, 0.026)).toBeLessThan(0.001);
  });

  it('formats SMPTE and Bar.Beat timecodes deterministically', () => {
    expect(formatSmpte(10.25, 24)).toBe('00:00:10:06');
    expect(formatBarBeat(0, 60)).toBe('1 1 1 1');
    expect(formatBarBeat(8.0, 60)).toBe('3 1 1 1');
  });
});

describe('Audio Mastering, EBU R128 Loudness & WAV Encoding', () => {
  it('measures K-weighted loudness and normalizes stereo audio to -16 LUFS / -1.3 dBTP', () => {
    const sr = 48000;
    const dur = 4;
    const n = sr * dur;
    const left = new Float32Array(n);
    const right = new Float32Array(n);

    // 1 kHz stereo test tone at -20 dBFS
    const amp = 0.1;
    for (let i = 0; i < n; i++) {
      const s = Math.sin((2 * Math.PI * 1000 * i) / sr) * amp;
      left[i] = s;
      right[i] = s;
    }

    const raw = measureEbuR128(left, right, sr);
    expect(raw.integratedLufs).toBeGreaterThan(-25);
    expect(raw.integratedLufs).toBeLessThan(-16);

    const mastered = masterNormalizeAndLimit(left, right, sr, -16.0, -1.3);
    expect(mastered.integratedLufs).toBeCloseTo(-16.0, 0);
    expect(mastered.truePeakDbtp).toBeLessThanOrEqual(-1.25);
  });

  it('encodes valid 24-bit PCM RIFF WAV headers and payload size', () => {
    const sr = 48000;
    const frames = 240;
    const left = new Float32Array(frames).fill(0.25);
    const right = new Float32Array(frames).fill(-0.25);
    const buf = encodeWav([left, right], sr, 24);
    const view = new DataView(buf);

    // "RIFF" and "WAVE" magic bytes
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF');
    expect(String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(2); // Stereo
    expect(view.getUint32(24, true)).toBe(sr);
    expect(view.getUint16(34, true)).toBe(24);
    expect(buf.byteLength).toBe(44 + frames * 2 * 3);
  });
});

describe('External Audio MIR Analysis & Equal-Power Crossfades', () => {
  it('preserves constant acoustic power across equal-power crossfade curves (sin² + cos² = 1)', () => {
    const fadeIn = generateFadeCurve('in', 'equal-power', 64);
    const fadeOut = generateFadeCurve('out', 'equal-power', 64);

    for (let i = 0; i < 64; i++) {
      const powerSum = fadeIn[i] * fadeIn[i] + fadeOut[i] * fadeOut[i];
      expect(powerSum).toBeCloseTo(1.0, 5);
    }

    // S-curve endpoints and midpoint
    expect(evaluateFadeGain(0, 'in', 's-curve')).toBeCloseTo(0, 5);
    expect(evaluateFadeGain(0.5, 'in', 's-curve')).toBeCloseTo(0.5, 5);
    expect(evaluateFadeGain(1, 'in', 's-curve')).toBeCloseTo(1, 5);
  });

  it('detects 120 BPM kick onsets, beat pulses, and rising emotional arc from a synthetic track', () => {
    const sr = 24000;
    const dur = 8; // 8 seconds @ 120 BPM = 16 beats (every 0.5s)
    const mono = new Float32Array(sr * dur);

    // Synthesize a progressively intensifying 120 BPM track:
    // quiet low-passed pulse in first half -> louder kick + bright harmonic energy in second half
    for (let beat = 0; beat < 16; beat++) {
      const beatStart = Math.floor(beat * 0.5 * sr);
      const intensity = beat < 8 ? 0.35 : 0.95;
      const hitLen = Math.floor(0.14 * sr);
      for (let i = 0; i < hitLen && beatStart + i < mono.length; i++) {
        const dt = i / sr;
        const env = Math.exp(-dt / 0.035) * intensity;
        // Pitch-swept kick (110 Hz -> 52 Hz)
        const kick = Math.sin(2 * Math.PI * (52 + 58 * Math.exp(-dt * 28)) * dt);
        // Add bright high-frequency energy in the second half (emotional climax!)
        const bright = beat >= 8 ? 0.45 * Math.sin(2 * Math.PI * 3200 * dt) : 0;
        mono[beatStart + i] += (kick + bright) * env;
      }
    }

    const analysis = analyzeMonoSignal(mono, sr);

    // Should detect beats reliably around 120 BPM
    expect(analysis.beats.length).toBeGreaterThanOrEqual(10);
    expect(Math.abs(analysis.estimatedBpm - 120)).toBeLessThanOrEqual(4);

    // Emotional arc & energy should rise significantly from quiet intro (t=1.5s) to drop (t=6.0s)
    expect(analysis.arcAt(6.0)).toBeGreaterThan(analysis.arcAt(1.5) * 1.4);
    expect(analysis.energyAt(6.0)).toBeGreaterThan(analysis.energyAt(1.5));

    // A beat should be detected tightly near t = 4.0s, and beatPulseAt should spike then decay
    const beatNear4s = analysis.beats.find((b) => Math.abs(b.time - 4.0) < 0.05);
    expect(beatNear4s).toBeDefined();
    const tBeat = beatNear4s!.time;
    const pulseOnBeat = analysis.beatPulseAt(tBeat + 0.01, 0.12);
    const pulseMidGap = analysis.beatPulseAt(tBeat + 0.42, 0.12);
    expect(pulseOnBeat).toBeGreaterThan(0.35);
    expect(pulseOnBeat).toBeGreaterThan(pulseMidGap * 4);
  });
});

describe('Multi-Scene Compositor & Choreographed Pointers', () => {
  it('resolves active scenes, atmospheric backdrops, and light-flash transitions cleanly', () => {
    const s1 = resolveSceneAt(motionTemplateProject.timeline, 2.0);
    expect(s1.backdrop.kind).toBe('aurora-cloud');

    // Light-flash transition entering halftone-matrix at t = 5.5s
    const s2Enter = resolveSceneAt(motionTemplateProject.timeline, 5.55);
    expect(s2Enter.backdrop.kind).toBe('halftone-matrix');
    expect(s2Enter.transitionFlash).toBeGreaterThan(0.3);

    const s3 = resolveSceneAt(motionTemplateProject.timeline, 14.0);
    expect(s3.backdrop.kind).toBe('cosmic-horizon');
  });

  it('interpolates choreographed pointer paths and triggers click press + ripple', () => {
    const pointer = motionTemplateProject.timeline.cursors![0];
    const before = evaluateCursorAt(pointer, 5.0);
    expect(before.visible).toBe(false);

    const onClick = evaluateCursorAt(pointer, 8.15);
    expect(onClick.visible).toBe(true);
    expect(onClick.scale).toBeLessThan(0.95);
    expect(onClick.rippleProgress).not.toBeNull();
    expect(onClick.rippleProgress!).toBeGreaterThan(0);
    expect(onClick.rippleProgress!).toBeLessThan(0.5);
  });
});
