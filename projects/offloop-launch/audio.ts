import type { AudioSpec } from '../../src/engine/types';

/**
 * Offloop Desktop launch film soundtrack configuration (39.2s, 124 BPM).
 * Music First: drop your curated track into `projects/offloop-launch/audio/bgm.mp3`
 * and switch `mode` to `'external'` or `'hybrid'` with `externalClips` below.
 */
export const offloopAudio: AudioSpec = {
  mode: 'procedural',
  externalClips: [],
  sampleRate: 48000,
  targetLufs: -16.0,
  truePeakCeilingDb: -1.3,
  rootHz: 65.41, // C2
  ticksWindow: [0, 36.8],
  pullWindow: [4.6, 36.8],
  pullCutoffRangeHz: [110, 640],
  pullResonanceQ: 2.1,
  swellWindow: [10.4, 37.2],
  roomToneWindow: [0, 38.8],
  reverb: {
    durationSec: 4.5,
    decayExponent: 3.1,
    lowPassHz: 6200,
  },
  stems: {
    ticks: { gainDb: -5.5, reverbSend: 0.55 },
    pull: { gainDb: -6.5, reverbSend: 0.45 },
    swell: { gainDb: -8.5, reverbSend: 0.9 },
    roomTone: { gainDb: -22.0, reverbSend: 0.0 },
    reverb: { gainDb: -4.0, reverbSend: 0.0 },
  },
  master: {
    highPassHz: 22,
    compressorThresholdDb: -24,
    compressorRatio: 1.8,
    makeupGainDb: 6.8,
  },
};
