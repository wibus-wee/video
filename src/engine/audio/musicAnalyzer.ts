import { clamp, lerp } from '../math';
import type { AudioAnalysis, DetectedBeat, FadeCurve } from '../types';

/**
 * Evaluates a musical fade gain [0, 1] at normalized progress `u` in [0, 1].
 * For `equal-power`, fadeIn(u)^2 + fadeOut(u)^2 === 1 everywhere, eliminating the
 * classic -3 dB volume dip at the midpoint of an audio crossfade.
 */
export function evaluateFadeGain(
  u: number,
  direction: 'in' | 'out',
  curve: FadeCurve = 'equal-power'
): number {
  const c = clamp(u, 0, 1);
  if (curve === 'linear') {
    return direction === 'in' ? c : 1 - c;
  }
  if (curve === 'exponential') {
    return direction === 'in' ? Math.pow(c, 2.2) : Math.pow(1 - c, 2.2);
  }
  if (curve === 's-curve') {
    const s = 0.5 - 0.5 * Math.cos(c * Math.PI);
    return direction === 'in' ? s : 1 - s;
  }
  // equal-power (quarter-sine / quarter-cosine)
  return direction === 'in' ? Math.sin(c * Math.PI * 0.5) : Math.cos(c * Math.PI * 0.5);
}

/**
 * Generates a Float32Array gain automation curve suitable for Web Audio
 * `AudioParam.setValueCurveAtTime(curve, startTime, duration)`.
 */
export function generateFadeCurve(
  direction: 'in' | 'out',
  curve: FadeCurve = 'equal-power',
  samples = 128,
  scale = 1.0
): Float32Array {
  const n = Math.max(2, samples);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    out[i] = evaluateFadeGain(u, direction, curve) * scale;
  }
  return out;
}

/** In-place iterative radix-2 Cooley-Tukey FFT. Length must be a power of 2. */
function fftRadix2(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
}

function normalizeArray(arr: Float32Array): Float32Array {
  let maxVal = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] > maxVal) maxVal = arr[i];
  }
  const out = new Float32Array(arr.length);
  const div = maxVal > 1e-8 ? maxVal : 1;
  for (let i = 0; i < arr.length; i++) {
    out[i] = clamp(arr[i] / div, 0, 1);
  }
  return out;
}

/** Zero-phase forward-backward exponential smoother for macro emotional progression. */
function zeroPhaseSmooth(input: Float32Array, alpha: number): Float32Array {
  const n = input.length;
  if (n === 0) return new Float32Array(0);
  const fwd = new Float32Array(n);
  fwd[0] = input[0];
  for (let i = 1; i < n; i++) {
    fwd[i] = fwd[i - 1] + (input[i] - fwd[i - 1]) * alpha;
  }
  const out = new Float32Array(n);
  out[n - 1] = fwd[n - 1];
  for (let i = n - 2; i >= 0; i--) {
    out[i] = out[i + 1] + (fwd[i] - out[i + 1]) * alpha;
  }
  return out;
}

function sampleCurveAt(arr: Float32Array, frameRateHz: number, t: number): number {
  if (arr.length === 0) return 0;
  const idx = clamp(t * frameRateHz, 0, arr.length - 1);
  const i0 = Math.floor(idx);
  const i1 = Math.min(i0 + 1, arr.length - 1);
  return lerp(arr[i0], arr[i1], idx - i0);
}

/**
 * Pure-TypeScript Music Information Retrieval (MIR) analyzer operating on a mono PCM signal.
 * Extracts:
 * - RMS loudness & 3-band spectral energies (kick/low, snare/mid, hi-hat/high)
 * - Spectral centroid brightness (timbral openness / tension)
 * - Half-wave rectified spectral flux onset novelty curve
 * - Adaptive-threshold peak-picked beats classified by dominant band
 * - Autocorrelation tempo (BPM) estimate
 * - Zero-phase smoothed macro emotional arc (Intro -> Build -> Drop -> Release)
 */
export function analyzeMonoSignal(mono: Float32Array, sampleRate: number): AudioAnalysis {
  const fftSize = 1024;
  const hopSize = 512;
  const halfFft = fftSize >> 1;
  const frameRateHz = sampleRate / hopSize;
  const duration = mono.length / sampleRate;
  const numFrames = Math.max(1, Math.floor((mono.length - fftSize) / hopSize) + 1);

  // Precompute Hann window
  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const rawEnergy = new Float32Array(numFrames);
  const rawLow = new Float32Array(numFrames);
  const rawMid = new Float32Array(numFrames);
  const rawHigh = new Float32Array(numFrames);
  const rawBrightness = new Float32Array(numFrames);
  const rawFlux = new Float32Array(numFrames);
  const rawLowFlux = new Float32Array(numFrames);
  const rawMidFlux = new Float32Array(numFrames);
  const rawHighFlux = new Float32Array(numFrames);

  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const prevMag = new Float32Array(halfFft);
  const binHz = sampleRate / fftSize;

  const lowEndBin = Math.min(halfFft - 1, Math.max(1, Math.round(150 / binHz)));
  const midEndBin = Math.min(halfFft - 1, Math.max(lowEndBin + 1, Math.round(2500 / binHz)));
  const highEndBin = Math.min(halfFft - 1, Math.max(midEndBin + 1, Math.round(12000 / binHz)));

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize;
    let sumSq = 0;
    for (let i = 0; i < fftSize; i++) {
      const sample = start + i < mono.length ? mono[start + i] : 0;
      sumSq += sample * sample;
      re[i] = sample * hann[i];
      im[i] = 0;
    }
    rawEnergy[f] = Math.sqrt(sumSq / fftSize);

    fftRadix2(re, im);

    let lowSum = 0;
    let midSum = 0;
    let highSum = 0;
    let weightedFreqSum = 0;
    let magSum = 0;
    let flux = 0;
    let lowFlux = 0;
    let midFlux = 0;
    let highFlux = 0;

    for (let k = 1; k <= highEndBin; k++) {
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      const diff = f === 0 ? 0 : mag - prevMag[k];
      const posDiff = diff > 0 ? diff : 0;
      prevMag[k] = mag;

      flux += posDiff;
      weightedFreqSum += k * binHz * mag;
      magSum += mag;

      if (k <= lowEndBin) {
        lowSum += mag;
        lowFlux += posDiff;
      } else if (k <= midEndBin) {
        midSum += mag;
        midFlux += posDiff;
      } else {
        highSum += mag;
        highFlux += posDiff;
      }
    }

    rawLow[f] = lowSum;
    rawMid[f] = midSum;
    rawHigh[f] = highSum;
    rawFlux[f] = flux;
    rawLowFlux[f] = lowFlux;
    rawMidFlux[f] = midFlux;
    rawHighFlux[f] = highFlux;

    // Log-normalized spectral centroid brightness [0, 1] across [150 Hz, 6000 Hz]
    const centroidHz = magSum > 1e-6 ? weightedFreqSum / magSum : 150;
    rawBrightness[f] = clamp(
      (Math.log2(Math.max(150, centroidHz)) - Math.log2(150)) /
        (Math.log2(6000) - Math.log2(150)),
      0,
      1
    );
  }

  const energy = normalizeArray(rawEnergy);
  const lowEnergy = normalizeArray(rawLow);
  const midEnergy = normalizeArray(rawMid);
  const highEnergy = normalizeArray(rawHigh);
  const brightness = zeroPhaseSmooth(rawBrightness, 0.2);
  const onsetFlux = normalizeArray(rawFlux);

  // Adaptive local threshold peak picking on spectral flux -> beats[]
  const beats: DetectedBeat[] = [];
  const winRadius = Math.max(4, Math.round(frameRateHz * 0.25));
  const minGapFrames = Math.max(2, Math.round(frameRateHz * 0.11)); // ~110ms refractory
  let lastBeatFrame = -minGapFrames;

  for (let f = 1; f < numFrames - 1; f++) {
    const val = onsetFlux[f];
    if (val < 0.16) continue;
    if (val < onsetFlux[f - 1] || val < onsetFlux[f + 1]) continue;
    if (f - lastBeatFrame < minGapFrames) continue;

    const wStart = Math.max(0, f - winRadius);
    const wEnd = Math.min(numFrames - 1, f + winRadius);
    const count = wEnd - wStart + 1;
    let mean = 0;
    for (let j = wStart; j <= wEnd; j++) mean += onsetFlux[j];
    mean /= count;

    let varSum = 0;
    for (let j = wStart; j <= wEnd; j++) {
      const d = onsetFlux[j] - mean;
      varSum += d * d;
    }
    const std = Math.sqrt(varSum / count);
    const threshold = mean + std * 1.15 + 0.04;

    if (val > threshold) {
      lastBeatFrame = f;
      const lf = rawLowFlux[f];
      const mf = rawMidFlux[f];
      const hf = rawHighFlux[f];
      let band: DetectedBeat['band'] = 'full';
      if (lf > mf * 0.65 && lf > hf) band = 'kick';
      else if (hf > mf && hf > lf) band = 'hihat';
      else if (mf > lf) band = 'snare';

      beats.push({
        time: (f * hopSize) / sampleRate,
        strength: clamp(val, 0, 1),
        band,
      });
    }
  }

  // Autocorrelation BPM estimation across [65, 175] BPM with perceptual tempo weighting
  const minLag = Math.max(1, Math.floor((60 / 175) * frameRateHz));
  const maxLag = Math.min(numFrames - 1, Math.ceil((60 / 65) * frameRateHz));
  let bestLag = Math.round((60 / 120) * frameRateHz);
  let bestScore = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    const limit = numFrames - lag;
    for (let i = 0; i < limit; i++) {
      corr += onsetFlux[i] * onsetFlux[i + lag];
    }
    corr /= Math.max(1, limit);
    const candBpm = (60 * frameRateHz) / lag;
    // Gentle Gaussian prior favoring common 95–140 BPM pulse range over half/double-time
    const tempoPrior = Math.exp(-Math.pow((candBpm - 118) / 48, 2));
    const score = corr * (0.65 + 0.35 * tempoPrior);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  const estimatedBpm =
    bestScore > 1e-4 ? Math.round((60 * frameRateHz) / Math.max(1, bestLag)) : 120;

  // Macro emotional arc: smoothed combination of energy + brightness + local onset density
  const onsetDensity = zeroPhaseSmooth(onsetFlux, 1 / Math.max(4, frameRateHz * 0.8));
  const combinedArc = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    combinedArc[i] = 0.52 * energy[i] + 0.28 * brightness[i] + 0.2 * onsetDensity[i];
  }
  const emotionalArc = normalizeArray(
    zeroPhaseSmooth(combinedArc, 1 / Math.max(6, frameRateHz * 1.4))
  );

  return {
    sampleRate,
    duration,
    estimatedBpm,
    frameRateHz,
    energy,
    lowEnergy,
    midEnergy,
    highEnergy,
    brightness,
    emotionalArc,
    onsetFlux,
    beats,
    energyAt: (t: number) => sampleCurveAt(energy, frameRateHz, t),
    kickAt: (t: number) => sampleCurveAt(lowEnergy, frameRateHz, t),
    brightnessAt: (t: number) => sampleCurveAt(brightness, frameRateHz, t),
    arcAt: (t: number) => sampleCurveAt(emotionalArc, frameRateHz, t),
    beatPulseAt: (t: number, decaySec = 0.18, band?: DetectedBeat['band']) => {
      if (beats.length === 0 || t < 0) return 0;
      let bestPulse = 0;
      // Scan beats within the recent decay window
      for (let i = beats.length - 1; i >= 0; i--) {
        const b = beats[i];
        if (b.time > t) continue;
        const dt = t - b.time;
        if (dt > decaySec * 5) break;
        if (band && band !== 'full' && b.band !== band) continue;
        const p = b.strength * Math.exp(-dt / Math.max(decaySec, 0.01));
        if (p > bestPulse) bestPulse = p;
      }
      return clamp(bestPulse, 0, 1);
    },
  };
}

/**
 * Mixes a multi-channel Web Audio `AudioBuffer` down to mono and runs full MIR analysis.
 */
export function analyzeAudioBuffer(buffer: AudioBuffer): AudioAnalysis {
  const length = buffer.length;
  const mono = new Float32Array(length);
  const numCh = buffer.numberOfChannels;
  for (let ch = 0; ch < numCh; ch++) {
    const data = buffer.getChannelData(ch);
    const scale = 1 / numCh;
    for (let i = 0; i < length; i++) {
      mono[i] += data[i] * scale;
    }
  }
  return analyzeMonoSignal(mono, buffer.sampleRate);
}
