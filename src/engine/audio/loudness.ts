import { dbToGain } from '../math';
import type { LoudnessReport } from '../types';

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Computes ITU-R BS.1770-4 K-weighting stage 1 (high shelf +4 dB @ 1681.97 Hz)
 * and stage 2 (RLB high-pass @ 38.135 Hz) biquad filter coefficients for any sample rate.
 */
function computeKWeightingCoeffs(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  // Stage 1: pre-filter high shelf
  const db = 3.999843853973347;
  const f0Shelf = 1681.974450955533;
  const qShelf = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * f0Shelf) / sampleRate);
  const Vh = Math.pow(10, db / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0_1 = 1 + K1 / qShelf + K1 * K1;
  const stage1: BiquadCoeffs = {
    b0: (Vh + (Vb * K1) / qShelf + K1 * K1) / a0_1,
    b1: (2 * (K1 * K1 - Vh)) / a0_1,
    b2: (Vh - (Vb * K1) / qShelf + K1 * K1) / a0_1,
    a1: (2 * (K1 * K1 - 1)) / a0_1,
    a2: (1 - K1 / qShelf + K1 * K1) / a0_1,
  };

  // Stage 2: RLB high-pass filter
  const f0Hp = 38.13547087602444;
  const qHp = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * f0Hp) / sampleRate);
  const a0_2 = 1 + K2 / qHp + K2 * K2;
  const stage2: BiquadCoeffs = {
    b0: 1 / a0_2,
    b1: -2 / a0_2,
    b2: 1 / a0_2,
    a1: (2 * (K2 * K2 - 1)) / a0_2,
    a2: (1 - K2 / qHp + K2 * K2) / a0_2,
  };

  return [stage1, stage2];
}

function applyBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

function meanSquareToLufs(ms: number): number {
  if (ms <= 1e-12) return -96;
  return -0.691 + 10 * Math.log10(ms);
}

/**
 * Estimates 4x oversampled True Peak (dBTP) using Catmull-Rom cubic interpolation.
 */
export function measureTruePeakDbtp(channels: Float32Array[]): number {
  let maxPeak = 1e-6;
  for (const ch of channels) {
    const n = ch.length;
    for (let i = 1; i < n - 2; i++) {
      const y0 = ch[i - 1];
      const y1 = ch[i];
      const y2 = ch[i + 1];
      const y3 = ch[i + 2];

      const a0 = Math.abs(y1);
      if (a0 > maxPeak) maxPeak = a0;

      // 3 intermediate quarter-sample points
      for (let sub = 1; sub <= 3; sub++) {
        const t = sub * 0.25;
        const t2 = t * t;
        const t3 = t2 * t;
        const interp =
          0.5 *
          (2 * y1 +
            (-y0 + y2) * t +
            (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 +
            (-y0 + 3 * y1 - 3 * y2 + y3) * t3);
        const absVal = Math.abs(interp);
        if (absVal > maxPeak) maxPeak = absVal;
      }
    }
  }
  return 20 * Math.log10(maxPeak);
}

/**
 * Full ITU-R BS.1770-4 / EBU R128 loudness measurement on stereo audio buffers.
 */
export function measureEbuR128(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): LoudnessReport {
  const [stage1, stage2] = computeKWeightingCoeffs(sampleRate);
  const kL = applyBiquad(applyBiquad(left, stage1), stage2);
  const kR = applyBiquad(applyBiquad(right, stage1), stage2);

  const stepSamples = Math.max(1, Math.round(sampleRate * 0.1)); // 100 ms hop
  const blockSamples400 = Math.max(1, Math.round(sampleRate * 0.4));
  const blockSamples3000 = Math.max(1, Math.round(sampleRate * 3.0));

  const n = Math.min(kL.length, kR.length);
  const blockPowers400: number[] = [];
  const shortTermHistory: number[] = [];

  for (let start = 0; start + blockSamples400 <= n; start += stepSamples) {
    let sumL = 0;
    let sumR = 0;
    const end = start + blockSamples400;
    for (let i = start; i < end; i++) {
      sumL += kL[i] * kL[i];
      sumR += kR[i] * kR[i];
    }
    const power = sumL / blockSamples400 + sumR / blockSamples400;
    blockPowers400.push(power);
  }

  for (let start = 0; start + blockSamples3000 <= n; start += stepSamples) {
    let sumL = 0;
    let sumR = 0;
    const end = start + blockSamples3000;
    for (let i = start; i < end; i++) {
      sumL += kL[i] * kL[i];
      sumR += kR[i] * kR[i];
    }
    const power = sumL / blockSamples3000 + sumR / blockSamples3000;
    shortTermHistory.push(meanSquareToLufs(power));
  }

  // Integrated loudness with BS.1770 absolute (-70 LUFS) and relative (-10 LU) gates
  const absGatePower = Math.pow(10, (-70 + 0.691) / 10);
  const aboveAbs = blockPowers400.filter((p) => p > absGatePower);
  let integratedLufs = -96;
  if (aboveAbs.length > 0) {
    const meanAbs = aboveAbs.reduce((acc, p) => acc + p, 0) / aboveAbs.length;
    const relThreshold = meanAbs * Math.pow(10, -10 / 10);
    const aboveRel = aboveAbs.filter((p) => p > relThreshold);
    if (aboveRel.length > 0) {
      const meanRel = aboveRel.reduce((acc, p) => acc + p, 0) / aboveRel.length;
      integratedLufs = meanSquareToLufs(meanRel);
    }
  }

  // Loudness Range (LRA): 95th - 10th percentile of gated short-term blocks
  const gatedShort = shortTermHistory
    .filter((v) => v > -70 && v > integratedLufs - 20)
    .sort((a, b) => a - b);
  let loudnessRangeLu = 0;
  if (gatedShort.length >= 2) {
    const p10 = gatedShort[Math.floor(gatedShort.length * 0.1)];
    const p95 = gatedShort[Math.min(gatedShort.length - 1, Math.floor(gatedShort.length * 0.95))];
    loudnessRangeLu = Math.max(0, p95 - p10);
  }

  const momentaryLufs =
    blockPowers400.length > 0
      ? meanSquareToLufs(blockPowers400[blockPowers400.length - 1])
      : integratedLufs;
  const shortTermLufs =
    shortTermHistory.length > 0 ? shortTermHistory[shortTermHistory.length - 1] : integratedLufs;
  const truePeakDbtp = measureTruePeakDbtp([left, right]);

  return {
    momentaryLufs,
    shortTermLufs,
    integratedLufs,
    truePeakDbtp,
    loudnessRangeLu,
    shortTermHistory,
  };
}

/**
 * Applies target integrated LUFS loudness gain and smooth brickwall true-peak limiting
 * in place on stereo Float32Array channels before WAV encoding.
 */
export function masterNormalizeAndLimit(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  targetLufs: number,
  truePeakCeilingDb: number
): LoudnessReport {
  const initial = measureEbuR128(left, right, sampleRate);
  if (initial.integratedLufs > -60) {
    const deltaDb = Math.max(-18, Math.min(24, targetLufs - initial.integratedLufs));
    const gain = dbToGain(deltaDb);
    for (let i = 0; i < left.length; i++) {
      left[i] *= gain;
      right[i] *= gain;
    }
  }

  // Smooth lookahead-style envelope brickwall limiter keeping peaks below truePeakCeilingDb
  const ceiling = dbToGain(truePeakCeilingDb);
  const releaseCoeff = Math.exp(-1 / (sampleRate * 0.08));
  let env = 1.0;

  for (let i = 0; i < left.length; i++) {
    const peak = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    const desiredGain = peak > ceiling ? ceiling / peak : 1.0;
    if (desiredGain < env) {
      env = desiredGain;
    } else {
      env = env * releaseCoeff + desiredGain * (1 - releaseCoeff);
    }
    left[i] = Math.max(-ceiling, Math.min(ceiling, left[i] * env));
    right[i] = Math.max(-ceiling, Math.min(ceiling, right[i] * env));
  }

  return measureEbuR128(left, right, sampleRate);
}
