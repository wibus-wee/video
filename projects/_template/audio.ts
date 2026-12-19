import type { AudioSpec } from '../../src/engine/types';

/**
 * Starter 5-stem procedural Web Audio specification:
 * - Ticks locked to 60 BPM beats
 * - Pull bass bed low-pass filter automatically driven by camera velocity from timeline.ts
 * - Swell harmonic pad opening during the hero reveal
 * - Subtle room tone + 5.5s procedural convolution reverb
 * - Mastered to EBU R128 -16.0 LUFS / -1.3 dBTP
 */
export const templateAudio: AudioSpec = {
  sampleRate: 48000,
  targetLufs: -16.0,
  truePeakCeilingDb: -1.3,
  rootHz: 55.0, // A1
  ticksWindow: [0, 18],
  pullWindow: [4.5, 18],
  pullCutoffRangeHz: [70, 450],
  pullResonanceQ: 2.5,
  swellWindow: [8.0, 18.2],
  roomToneWindow: [0, 18.5],
  reverb: {
    durationSec: 5.5,
    decayExponent: 3.2,
    lowPassHz: 5200,
  },
  stems: {
    ticks: { gainDb: -4.0, reverbSend: 0.7 },
    pull: { gainDb: -6.0, reverbSend: 0.45 },
    swell: { gainDb: -9.0, reverbSend: 1.0 },
    roomTone: { gainDb: -18.0, reverbSend: 0.0 },
    reverb: { gainDb: -3.5, reverbSend: 0.0 },
  },
  master: {
    highPassHz: 22,
    compressorThresholdDb: -26,
    compressorRatio: 1.6,
    makeupGainDb: 6.0,
  },
};
