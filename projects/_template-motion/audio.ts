import type { AudioSpec } from '../../src/engine/types';

/**
 * Motion template audio configuration (Music First):
 * Drop your curated/composed track into `audio/` and switch `mode` to `'external'` or `'hybrid'`
 * with `externalClips` (fades, equal-power crossfades, and intro LPF sweeps).
 * Defaults to a clean 120 BPM procedural placeholder so the template previews immediately.
 */
export const motionTemplateAudio: AudioSpec = {
  mode: 'procedural',
  externalClips: [],
  sampleRate: 48000,
  targetLufs: -16.0,
  truePeakCeilingDb: -1.3,
  rootHz: 65.41, // C2
  ticksWindow: [0, 19.5],
  pullWindow: [4.5, 20.0],
  pullCutoffRangeHz: [90, 580],
  pullResonanceQ: 2.2,
  swellWindow: [9.5, 21.0],
  roomToneWindow: [0, 23.0],
  reverb: {
    durationSec: 4.8,
    decayExponent: 3.0,
    lowPassHz: 5800,
  },
  stems: {
    ticks: { gainDb: -6.0, reverbSend: 0.55 },
    pull: { gainDb: -7.0, reverbSend: 0.45 },
    swell: { gainDb: -8.0, reverbSend: 0.9 },
    roomTone: { gainDb: -22.0, reverbSend: 0.0 },
    reverb: { gainDb: -4.0, reverbSend: 0.0 },
  },
  master: {
    highPassHz: 22,
    compressorThresholdDb: -24,
    compressorRatio: 1.8,
    makeupGainDb: 6.5,
  },
};
