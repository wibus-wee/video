import {
  clamp,
  dbToGain,
  deriveCameraSpeedCurve,
  gainToDb,
  lerp,
  type CameraSpeedEnvelope,
} from '../math';
import type {
  AudioAnalysis,
  AudioClipSpec,
  AudioControlOverrides,
  AudioMode,
  LoudnessReport,
  ProjectDefinition,
  StemId,
} from '../types';
import { masterNormalizeAndLimit, measureEbuR128 } from './loudness';
import { analyzeAudioBuffer, evaluateFadeGain } from './musicAnalyzer';
import { encodeWav } from './wav';

export interface ExternalAudioRuntime {
  mode?: AudioMode;
  clips?: AudioClipSpec[];
  decodedBuffers?: Map<string, AudioBuffer>;
  gainDb?: number;
}

export const STEM_IDS: StemId[] = ['ticks', 'pull', 'swell', 'roomTone', 'reverb'];

export interface StemMeterLevels {
  ticks: number;
  pull: number;
  swell: number;
  roomTone: number;
  reverb: number;
  master: number;
}

/** Deterministic Mulberry32 PRNG so procedural noise & reverb IR are 100% repeatable. */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDefaultAudioOverrides(project: ProjectDefinition): AudioControlOverrides {
  const stems = {} as AudioControlOverrides['stems'];
  for (const id of STEM_IDS) {
    const def = project.audio.stems[id];
    stems[id] = {
      gainDb: def.gainDb,
      reverbSend: def.reverbSend,
      muted: Boolean(def.muted),
      solo: false,
    };
  }
  return {
    stems,
    masterGainDb: 0,
  };
}

function createNoiseBuffer(ctx: BaseAudioContext, durationSec: number, seed: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const rng = createSeededRng(seed);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = rng() * 2 - 1;
    }
  }
  return buffer;
}

/**
 * Generates a procedural stereo convolution reverb impulse response:
 * white noise shaped by decay curve `(1 - t)^decayExponent` (e.g. 5.5s, exponent 3.2).
 */
function createReverbImpulseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  decayExponent: number,
  seed: number
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const rng = createSeededRng(seed);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const progress = i / length;
      const env = Math.pow(Math.max(0, 1 - progress), decayExponent);
      // Slight early-reflection stereo decorrelation
      const early = i < ctx.sampleRate * 0.04 ? 0.35 : 1.0;
      data[i] = (rng() * 2 - 1) * env * early;
    }
  }
  return buffer;
}

function isStemAudible(id: StemId, overrides: AudioControlOverrides): boolean {
  const anySolo = STEM_IDS.some((s) => overrides.stems[s].solo);
  if (anySolo) return overrides.stems[id].solo && !overrides.stems[id].muted;
  return !overrides.stems[id].muted;
}

interface BuiltGraphHandles {
  stemGains: Record<StemId, GainNode>;
  reverbSends: Partial<Record<StemId, GainNode>>;
  masterGain: GainNode;
  stemAnalysers?: Record<StemId | 'master', AnalyserNode>;
  stopSources: () => void;
}

/**
 * Fetches and decodes any project `externalClips` whose buffers are not yet cached.
 */
export async function resolveExternalClipBuffers(
  ctx: BaseAudioContext,
  clips: AudioClipSpec[],
  existing?: Map<string, AudioBuffer>
): Promise<Map<string, AudioBuffer>> {
  const map = new Map<string, AudioBuffer>(existing ?? []);
  for (const clip of clips) {
    if (map.has(clip.src)) continue;
    try {
      const res = await fetch(clip.src);
      if (!res.ok) continue;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      map.set(clip.src, decoded);
    } catch {
      // Skip missing/unreadable clip gracefully
    }
  }
  return map;
}

/**
 * Shared deterministic Web Audio graph builder used identically for BOTH
 * real-time Studio playback (`AudioContext`) and offline export (`OfflineAudioContext`).
 * Supports `procedural`, `external`, and `hybrid` audio modes with fades,
 * equal-power crossfades, and dynamic clip filter sweeps.
 */
export function buildProjectAudioGraph(
  ctx: BaseAudioContext,
  project: ProjectDefinition,
  overrides: AudioControlOverrides,
  cameraSpeed: CameraSpeedEnvelope,
  startOffsetSec = 0,
  attachAnalysers = false,
  externalRuntime?: ExternalAudioRuntime
): BuiltGraphHandles {
  const audio = project.audio;
  const now = ctx.currentTime;
  const stopCallbacks: Array<() => void> = [];
  const activeMode: AudioMode = externalRuntime?.mode ?? audio.mode ?? 'procedural';
  const runProcedural = activeMode === 'procedural' || activeMode === 'hybrid';
  const runExternal = activeMode === 'external' || activeMode === 'hybrid';

  // ── Master Bus Chain: HPF 22Hz -> Compressor -> Makeup Gain -> Master Fader -> Out ──
  const masterInput = ctx.createGain();
  const masterHpf = ctx.createBiquadFilter();
  masterHpf.type = 'highpass';
  masterHpf.frequency.value = audio.master.highPassHz;

  const masterComp = ctx.createDynamicsCompressor();
  masterComp.threshold.value = audio.master.compressorThresholdDb;
  masterComp.ratio.value = audio.master.compressorRatio;
  masterComp.knee.value = 10;
  masterComp.attack.value = 0.015;
  masterComp.release.value = 0.18;

  const makeupGain = ctx.createGain();
  makeupGain.gain.value = dbToGain(audio.master.makeupGainDb);

  const masterGain = ctx.createGain();
  masterGain.gain.value = dbToGain(overrides.masterGainDb);

  // Soft-knee wave shaper prevents hard digital clipping in real-time playback
  const limiterShaper = ctx.createWaveShaper();
  const curve = new Float32Array(2048);
  const ceiling = dbToGain(audio.truePeakCeilingDb);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x / ceiling) * ceiling;
  }
  limiterShaper.curve = curve;
  limiterShaper.oversample = '4x';

  masterInput.connect(masterHpf);
  masterHpf.connect(masterComp);
  masterComp.connect(makeupGain);
  makeupGain.connect(masterGain);
  masterGain.connect(limiterShaper);

  let stemAnalysers: Record<StemId | 'master', AnalyserNode> | undefined;
  if (attachAnalysers) {
    const makeAnalyser = () => {
      const a = ctx.createAnalyser();
      a.fftSize = 1024;
      a.smoothingTimeConstant = 0.78;
      return a;
    };
    stemAnalysers = {
      ticks: makeAnalyser(),
      pull: makeAnalyser(),
      swell: makeAnalyser(),
      roomTone: makeAnalyser(),
      reverb: makeAnalyser(),
      master: makeAnalyser(),
    };
    limiterShaper.connect(stemAnalysers.master);
    stemAnalysers.master.connect(ctx.destination);
  } else {
    limiterShaper.connect(ctx.destination);
  }

  // ── Per-Stem Output Gains ──
  const stemGains = {} as Record<StemId, GainNode>;
  for (const id of STEM_IDS) {
    const g = ctx.createGain();
    g.gain.value = isStemAudible(id, overrides) ? dbToGain(overrides.stems[id].gainDb) : 0;
    if (stemAnalysers) {
      g.connect(stemAnalysers[id]);
      stemAnalysers[id].connect(masterInput);
    } else {
      g.connect(masterInput);
    }
    stemGains[id] = g;
  }

  // ── 05 Reverb Aux Bus: Convolver (5.5s, (1-t)^3.2) -> LPF 5.2 kHz ──
  const reverbInput = ctx.createGain();
  const convolver = ctx.createConvolver();
  convolver.buffer = createReverbImpulseBuffer(
    ctx,
    audio.reverb.durationSec,
    audio.reverb.decayExponent,
    1337
  );
  const reverbLpf = ctx.createBiquadFilter();
  reverbLpf.type = 'lowpass';
  reverbLpf.frequency.value = audio.reverb.lowPassHz;

  reverbInput.connect(convolver);
  convolver.connect(reverbLpf);
  reverbLpf.connect(stemGains.reverb);

  const reverbSends: Partial<Record<StemId, GainNode>> = {};
  const connectWithReverbSend = (id: StemId, sourceOut: AudioNode) => {
    sourceOut.connect(stemGains[id]);
    const send = ctx.createGain();
    send.gain.value = isStemAudible(id, overrides) ? overrides.stems[id].reverbSend : 0;
    sourceOut.connect(send);
    send.connect(reverbInput);
    reverbSends[id] = send;
  };

  // Helper converting timeline time `t` -> AudioContext scheduled time
  const toCtxTime = (t: number) => now + (t - startOffsetSec);

  // ── External / Hybrid Audio Clips (MP3/WAV/OGG with fades, equal-power crossfades & EQ sweeps) ──
  const activeClips = externalRuntime?.clips ?? audio.externalClips ?? [];
  const decodedBuffers = externalRuntime?.decodedBuffers;
  if (runExternal && activeClips.length > 0 && decodedBuffers && decodedBuffers.size > 0) {
    const musicBus = ctx.createGain();
    musicBus.gain.value = dbToGain(externalRuntime?.gainDb ?? audio.externalGainDb ?? 0);
    musicBus.connect(masterInput);

    for (let idx = 0; idx < activeClips.length; idx++) {
      const clip = activeClips[idx];
      const prevClip = idx > 0 ? activeClips[idx - 1] : null;
      const buf = decodedBuffers.get(clip.src);
      if (!buf) continue;

      const rate = Math.max(0.25, clip.playbackRate ?? 1.0);
      const sourceOffset = Math.max(0, clip.offsetSec ?? 0);
      const maxBufDur = Math.max(0, (buf.duration - sourceOffset) / rate);
      const clipDur = Math.min(
        clip.durationSec ?? Math.max(0, project.timeline.duration - clip.startSec),
        maxBufDur
      );
      if (clipDur <= 0.01) continue;

      const clipEnd = clip.startSec + clipDur;
      if (clipEnd <= startOffsetSec) continue;

      const playStartOnTimeline = Math.max(clip.startSec, startOffsetSec);
      const trimmedLead = playStartOnTimeline - clip.startSec;
      const remainingDur = clipEnd - playStartOnTimeline;
      if (remainingDur <= 0.01) continue;

      const ctxStart = toCtxTime(playStartOnTimeline);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;

      // Per-clip gain envelope: base gain + fadeIn / equal-power crossfadeIn + fadeOut / crossfadeOut
      const clipGain = ctx.createGain();
      const baseGain = dbToGain(clip.gainDb ?? 0);

      // Determine effective fade-in (explicit or equal-power crossfade from previous clip)
      const inheritedXfadeIn = prevClip?.crossfadeOutSec ?? 0;
      const fadeInDur = Math.min(
        clipDur * 0.5,
        clip.fadeIn?.durationSec ?? inheritedXfadeIn
      );
      const fadeInCurve =
        clip.fadeIn?.curve ?? (inheritedXfadeIn > 0 ? 'equal-power' : 'equal-power');

      // Determine effective fade-out (explicit or equal-power crossfadeOutSec)
      const fadeOutDur = Math.min(
        clipDur * 0.5,
        clip.crossfadeOutSec ?? clip.fadeOut?.durationSec ?? 0
      );
      const fadeOutCurve =
        clip.crossfadeOutSec && clip.crossfadeOutSec > 0
          ? 'equal-power'
          : (clip.fadeOut?.curve ?? 'equal-power');

      const curveSamples = Math.max(16, Math.min(512, Math.ceil(remainingDur * 60)));
      const gainCurve = new Float32Array(curveSamples);
      for (let s = 0; s < curveSamples; s++) {
        const localT = trimmedLead + (s / (curveSamples - 1)) * remainingDur;
        let g = baseGain;
        if (fadeInDur > 0.001 && localT < fadeInDur) {
          g *= evaluateFadeGain(localT / fadeInDur, 'in', fadeInCurve);
        }
        const timeFromEnd = clipDur - localT;
        if (fadeOutDur > 0.001 && timeFromEnd < fadeOutDur) {
          g *= evaluateFadeGain(1 - timeFromEnd / fadeOutDur, 'out', fadeOutCurve);
        }
        gainCurve[s] = Math.max(0, g);
      }
      clipGain.gain.setValueCurveAtTime(gainCurve, ctxStart, remainingDur);

      let lastNode: AudioNode = src;

      // Optional dynamic EQ sweep (e.g. muffled LPF 380Hz intro -> 18kHz drop)
      if (clip.filterAutomation && clip.filterAutomation.points.length > 0) {
        const filter = ctx.createBiquadFilter();
        filter.type = clip.filterAutomation.type;
        const pts = [...clip.filterAutomation.points].sort((a, b) => a.time - b.time);
        const fCurve = new Float32Array(curveSamples);
        for (let s = 0; s < curveSamples; s++) {
          const localT = trimmedLead + (s / (curveSamples - 1)) * remainingDur;
          let freq = pts[0].freqHz;
          if (localT >= pts[pts.length - 1].time) {
            freq = pts[pts.length - 1].freqHz;
          } else {
            for (let p = 0; p < pts.length - 1; p++) {
              if (localT >= pts[p].time && localT <= pts[p + 1].time) {
                const span = Math.max(1e-4, pts[p + 1].time - pts[p].time);
                const frac = (localT - pts[p].time) / span;
                // Exponential frequency interpolation feels perceptually linear in octaves
                freq = pts[p].freqHz * Math.pow(pts[p + 1].freqHz / Math.max(20, pts[p].freqHz), frac);
                break;
              }
            }
          }
          fCurve[s] = clamp(freq, 20, Math.min(20000, ctx.sampleRate * 0.48));
        }
        filter.Q.value = pts[0].q ?? 0.9;
        filter.frequency.setValueCurveAtTime(fCurve, ctxStart, remainingDur);
        lastNode.connect(filter);
        lastNode = filter;
      }

      lastNode.connect(clipGain);
      clipGain.connect(musicBus);

      if ((clip.reverbSend ?? 0) > 0.001) {
        const send = ctx.createGain();
        send.gain.value = clip.reverbSend ?? 0;
        clipGain.connect(send);
        send.connect(reverbInput);
      }

      src.start(ctxStart, sourceOffset + trimmedLead * rate, remainingDur * rate);
      stopCallbacks.push(() => {
        try {
          src.stop();
        } catch {
          // Already stopped
        }
      });
    }
  }

  // Skip procedural stem synthesis cleanly when running in pure `external` mode
  if (!runProcedural) {
    return {
      stemGains,
      reverbSends,
      masterGain,
      stemAnalysers,
      stopSources: () => {
        for (const stop of stopCallbacks) stop();
      },
    };
  }

  // ── 01 Ticks: Beat-locked noise burst (35ms) + dual narrow bandpass + sine knock ──
  const ticksBus = ctx.createGain();
  connectWithReverbSend('ticks', ticksBus);

  const tickNoiseBuf = createNoiseBuffer(ctx, 0.05, 4201);
  const beatPeriod = 60 / Math.max(project.timeline.bpm, 1);
  const [tickStart, tickEnd] = audio.ticksWindow;

  for (let t = tickStart; t <= tickEnd + 1e-4; t += beatPeriod) {
    if (t < startOffsetSec - 0.04) continue;
    const hitTime = Math.max(now, toCtxTime(t));

    // Noise click burst
    const nSrc = ctx.createBufferSource();
    nSrc.buffer = tickNoiseBuf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;

    const bp1 = ctx.createBiquadFilter();
    bp1.type = 'bandpass';
    bp1.frequency.value = 3200;
    bp1.Q.value = 9;

    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'bandpass';
    bp2.frequency.value = 1250;
    bp2.Q.value = 14;

    const nEnv = ctx.createGain();
    nEnv.gain.setValueAtTime(0.0001, hitTime);
    nEnv.gain.exponentialRampToValueAtTime(0.32, hitTime + 0.003);
    nEnv.gain.exponentialRampToValueAtTime(0.0001, hitTime + 0.035);

    nSrc.connect(hp);
    hp.connect(bp1);
    hp.connect(bp2);
    bp1.connect(nEnv);
    bp2.connect(nEnv);
    nEnv.connect(ticksBus);

    nSrc.start(hitTime);
    nSrc.stop(hitTime + 0.045);
    stopCallbacks.push(() => {
      try {
        nSrc.stop();
      } catch {
        // Already stopped
      }
    });

    // Low-mid mechanical knock (600 -> 180 Hz)
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(600, hitTime);
    osc.frequency.exponentialRampToValueAtTime(180, hitTime + 0.038);

    const kEnv = ctx.createGain();
    kEnv.gain.setValueAtTime(0.0001, hitTime);
    kEnv.gain.exponentialRampToValueAtTime(0.22, hitTime + 0.002);
    kEnv.gain.exponentialRampToValueAtTime(0.0001, hitTime + 0.045);

    osc.connect(kEnv);
    kEnv.connect(ticksBus);
    osc.start(hitTime);
    osc.stop(hitTime + 0.05);
    stopCallbacks.push(() => {
      try {
        osc.stop();
      } catch {
        // Already stopped
      }
    });
  }

  // ── 02 Pull: Detuned A1 Saws + A2 Triangle + A0 Sub driven by camera velocity ──
  const [pullStart, pullEnd] = audio.pullWindow;
  if (pullEnd > startOffsetSec) {
    const segStart = Math.max(pullStart, startOffsetSec);
    const segDur = Math.max(0.05, pullEnd - segStart);
    const ctxStart = toCtxTime(segStart);
    const ctxEnd = ctxStart + segDur;

    const pullBus = ctx.createGain();
    const pullFilter = ctx.createBiquadFilter();
    pullFilter.type = 'lowpass';
    pullFilter.Q.value = audio.pullResonanceQ;

    // Sample camera velocity curve over [segStart, pullEnd] to automate filter cutoff
    const curveLen = Math.max(8, Math.ceil(segDur * 40));
    const cutoffCurve = new Float32Array(curveLen);
    const levelCurve = new Float32Array(curveLen);
    const [minCut, maxCut] = audio.pullCutoffRangeHz;

    for (let i = 0; i < curveLen; i++) {
      const t = segStart + (i / (curveLen - 1)) * segDur;
      const idx = clamp(
        Math.round(t * cameraSpeed.sampleRateHz),
        0,
        cameraSpeed.smoothedNormalized.length - 1
      );
      const speedNorm = cameraSpeed.smoothedNormalized[idx];
      cutoffCurve[i] = lerp(minCut, maxCut, speedNorm);

      // Gentle fade in/out at clip edges + velocity boost
      const edgeIn = clamp((t - pullStart) / 0.8, 0, 1);
      const edgeOut = clamp((pullEnd - t) / 1.4, 0, 1);
      levelCurve[i] = edgeIn * edgeOut * (0.18 + 0.82 * speedNorm);
    }

    pullFilter.frequency.setValueCurveAtTime(cutoffCurve, ctxStart, segDur);
    pullBus.gain.setValueCurveAtTime(levelCurve, ctxStart, segDur);

    const makeOsc = (type: OscillatorType, freq: number, detuneCents: number, gainAmt: number) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detuneCents;
      const g = ctx.createGain();
      g.gain.value = gainAmt;
      osc.connect(g);
      g.connect(pullFilter);
      osc.start(ctxStart);
      osc.stop(ctxEnd + 0.05);
      stopCallbacks.push(() => {
        try {
          osc.stop();
        } catch {
          // Already stopped
        }
      });
    };

    const root = audio.rootHz;
    makeOsc('sawtooth', root, -5, 0.24);
    makeOsc('sawtooth', root, 6, 0.24);
    makeOsc('triangle', root * 2, 0, 0.14);
    makeOsc('sine', root * 0.5, 0, 0.36);

    pullFilter.connect(pullBus);
    connectWithReverbSend('pull', pullBus);
  }

  // ── 03 Swell: Opening harmonic saws (Root A1 + Fifth E2) ──
  const [swellStart, swellEnd] = audio.swellWindow;
  if (swellEnd > startOffsetSec) {
    const segStart = Math.max(swellStart, startOffsetSec);
    const segDur = Math.max(0.05, swellEnd - segStart);
    const ctxStart = toCtxTime(segStart);
    const ctxEnd = ctxStart + segDur;

    const swellBus = ctx.createGain();
    const swellLpf = ctx.createBiquadFilter();
    swellLpf.type = 'lowpass';
    swellLpf.Q.value = 1.2;

    const curveLen = Math.max(8, Math.ceil(segDur * 20));
    const swCutoff = new Float32Array(curveLen);
    const swLevel = new Float32Array(curveLen);
    const totalSpan = Math.max(0.1, swellEnd - swellStart);

    for (let i = 0; i < curveLen; i++) {
      const t = segStart + (i / (curveLen - 1)) * segDur;
      const p = clamp((t - swellStart) / totalSpan, 0, 1);
      // Slow bloom peaking at 82% of the swell window, then clean release
      const swellShape = p < 0.85 ? Math.pow(p / 0.85, 1.55) : Math.max(0, 1 - (p - 0.85) / 0.15);
      swCutoff[i] = lerp(110, 920, swellShape);
      swLevel[i] = swellShape * 0.42;
    }

    swellLpf.frequency.setValueCurveAtTime(swCutoff, ctxStart, segDur);
    swellBus.gain.setValueCurveAtTime(swLevel, ctxStart, segDur);

    const root = audio.rootHz;
    const voices: Array<[number, number, number]> = [
      [root, -6, 0.22],
      [root, 7, 0.22],
      [root + 0.2, 0, 0.18],
      [root * 1.498, 2, 0.2], // Perfect fifth (e.g. A1 -> E2)
    ];
    for (const [freq, detune, gainAmt] of voices) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = gainAmt;
      osc.connect(g);
      g.connect(swellLpf);
      osc.start(ctxStart);
      osc.stop(ctxEnd + 0.05);
      stopCallbacks.push(() => {
        try {
          osc.stop();
        } catch {
          // Already stopped
        }
      });
    }

    swellLpf.connect(swellBus);
    connectWithReverbSend('swell', swellBus);
  }

  // ── 04 Room Tone: Low-passed subtle ambient noise floor (< 320 Hz) ──
  const [rtStart, rtEnd] = audio.roomToneWindow;
  if (rtEnd > startOffsetSec) {
    const segStart = Math.max(rtStart, startOffsetSec);
    const segDur = Math.max(0.05, rtEnd - segStart);
    const ctxStart = toCtxTime(segStart);
    const ctxEnd = ctxStart + segDur;

    const roomBuf = createNoiseBuffer(ctx, 4.0, 9001);
    const roomSrc = ctx.createBufferSource();
    roomSrc.buffer = roomBuf;
    roomSrc.loop = true;

    const roomLpf = ctx.createBiquadFilter();
    roomLpf.type = 'lowpass';
    roomLpf.frequency.value = 320;
    roomLpf.Q.value = 0.4;

    const roomEnv = ctx.createGain();
    roomEnv.gain.setValueAtTime(0.0001, ctxStart);
    roomEnv.gain.linearRampToValueAtTime(0.05, Math.min(ctxEnd, ctxStart + 0.3));
    roomEnv.gain.setValueAtTime(0.05, Math.max(ctxStart, ctxEnd - 0.4));
    roomEnv.gain.linearRampToValueAtTime(0.0001, ctxEnd);

    roomSrc.connect(roomLpf);
    roomLpf.connect(roomEnv);
    roomEnv.connect(stemGains.roomTone);

    roomSrc.start(ctxStart);
    roomSrc.stop(ctxEnd + 0.05);
    stopCallbacks.push(() => {
      try {
        roomSrc.stop();
      } catch {
        // Already stopped
      }
    });
  }

  return {
    stemGains,
    reverbSends,
    masterGain,
    stemAnalysers,
    stopSources: () => {
      for (const stop of stopCallbacks) stop();
    },
  };
}

export interface OfflineBounceResult {
  wavBuffer: ArrayBuffer;
  loudness: LoudnessReport;
  analysis: AudioAnalysis;
  waveformPeaks: Float32Array;
  duration: number;
  sampleRate: number;
}

/**
 * Deterministically renders the entire project soundtrack on `OfflineAudioContext`,
 * applies target EBU R128 integrated LUFS + true-peak limiting, runs MIR analysis,
 * and returns WAV bytes + telemetry.
 */
export async function bounceProjectAudio(
  project: ProjectDefinition,
  overrides: AudioControlOverrides = createDefaultAudioOverrides(project),
  sampleRate = project.audio.sampleRate,
  externalRuntime?: ExternalAudioRuntime
): Promise<OfflineBounceResult> {
  const duration = project.timeline.duration;
  const totalSamples = Math.ceil(duration * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, totalSamples, sampleRate);
  const cameraSpeed = deriveCameraSpeedCurve(project.timeline, 60);

  const clips = externalRuntime?.clips ?? project.audio.externalClips ?? [];
  const activeMode = externalRuntime?.mode ?? project.audio.mode ?? 'procedural';
  let resolvedRuntime = externalRuntime;
  if ((activeMode === 'external' || activeMode === 'hybrid') && clips.length > 0) {
    const decodedBuffers = await resolveExternalClipBuffers(
      offlineCtx,
      clips,
      externalRuntime?.decodedBuffers
    );
    resolvedRuntime = {
      ...externalRuntime,
      mode: activeMode,
      clips,
      decodedBuffers,
    };
  }

  buildProjectAudioGraph(offlineCtx, project, overrides, cameraSpeed, 0, false, resolvedRuntime);
  const rendered = await offlineCtx.startRendering();

  const left = new Float32Array(rendered.getChannelData(0));
  const right = new Float32Array(rendered.getChannelData(1));

  const loudness = masterNormalizeAndLimit(
    left,
    right,
    sampleRate,
    project.audio.targetLufs,
    project.audio.truePeakCeilingDb
  );

  // Write normalized stereo back into rendered buffer for accurate post-master MIR analysis
  rendered.getChannelData(0).set(left);
  rendered.getChannelData(1).set(right);
  const analysis = analyzeAudioBuffer(rendered);

  // Extract 320-bin peak waveform for timeline visualization
  const bins = 320;
  const waveformPeaks = new Float32Array(bins);
  const step = Math.max(1, Math.floor(left.length / bins));
  for (let b = 0; b < bins; b++) {
    let peak = 0;
    const start = b * step;
    const end = Math.min(left.length, start + step);
    for (let i = start; i < end; i++) {
      const m = Math.max(Math.abs(left[i]), Math.abs(right[i]));
      if (m > peak) peak = m;
    }
    waveformPeaks[b] = peak;
  }

  const wavBuffer = encodeWav([left, right], sampleRate, 24);
  return {
    wavBuffer,
    loudness,
    analysis,
    waveformPeaks,
    duration,
    sampleRate,
  };
}

/**
 * Interactive Web Audio playback controller for Studio transport + real-time metering.
 */
export class CinemaAudioEngine {
  private ctx: AudioContext | null = null;
  private activeGraph: BuiltGraphHandles | null = null;
  private project: ProjectDefinition;
  private overrides: AudioControlOverrides;
  private cameraSpeed: CameraSpeedEnvelope;
  private externalRuntime?: ExternalAudioRuntime;
  private playing = false;
  private meterTmp = new Float32Array(1024);
  private spectrumTmp = new Uint8Array(512);

  constructor(project: ProjectDefinition, overrides?: AudioControlOverrides) {
    this.project = project;
    this.overrides = overrides ?? createDefaultAudioOverrides(project);
    this.cameraSpeed = deriveCameraSpeedCurve(project.timeline, 60);
  }

  public setProject(project: ProjectDefinition, overrides?: AudioControlOverrides): void {
    this.stop();
    this.project = project;
    this.overrides = overrides ?? createDefaultAudioOverrides(project);
    this.cameraSpeed = deriveCameraSpeedCurve(project.timeline, 60);
    this.externalRuntime = undefined;
  }

  public setExternalRuntime(runtime?: ExternalAudioRuntime): void {
    this.externalRuntime = runtime;
  }

  public async decodeAudioFile(file: File): Promise<AudioBuffer> {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: this.project.audio.sampleRate });
    }
    const arr = await file.arrayBuffer();
    return await this.ctx.decodeAudioData(arr.slice(0));
  }

  public updateOverrides(overrides: AudioControlOverrides): void {
    this.overrides = overrides;
    if (!this.activeGraph || !this.ctx) return;

    const now = this.ctx.currentTime;
    for (const id of STEM_IDS) {
      const audible = isStemAudible(id, overrides);
      const targetGain = audible ? dbToGain(overrides.stems[id].gainDb) : 0;
      this.activeGraph.stemGains[id].gain.setTargetAtTime(targetGain, now, 0.02);

      const send = this.activeGraph.reverbSends[id];
      if (send) {
        send.gain.setTargetAtTime(audible ? overrides.stems[id].reverbSend : 0, now, 0.02);
      }
    }
    this.activeGraph.masterGain.gain.setTargetAtTime(
      dbToGain(overrides.masterGainDb),
      now,
      0.02
    );
  }

  public async start(offsetSec: number): Promise<void> {
    this.stop();
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: this.project.audio.sampleRate });
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const clips = this.externalRuntime?.clips ?? this.project.audio.externalClips ?? [];
    const activeMode = this.externalRuntime?.mode ?? this.project.audio.mode ?? 'procedural';
    let runtime = this.externalRuntime;
    if ((activeMode === 'external' || activeMode === 'hybrid') && clips.length > 0) {
      const decodedBuffers = await resolveExternalClipBuffers(
        this.ctx,
        clips,
        this.externalRuntime?.decodedBuffers
      );
      runtime = {
        ...this.externalRuntime,
        mode: activeMode,
        clips,
        decodedBuffers,
      };
      this.externalRuntime = runtime;
    }

    this.activeGraph = buildProjectAudioGraph(
      this.ctx,
      this.project,
      this.overrides,
      this.cameraSpeed,
      clamp(offsetSec, 0, this.project.timeline.duration),
      true,
      runtime
    );
    this.playing = true;
  }

  public stop(): void {
    if (this.activeGraph) {
      this.activeGraph.stopSources();
      this.activeGraph = null;
    }
    this.playing = false;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getMeterLevelsDb(): StemMeterLevels {
    const silent: StemMeterLevels = {
      ticks: -60,
      pull: -60,
      swell: -60,
      roomTone: -60,
      reverb: -60,
      master: -60,
    };
    if (!this.playing || !this.activeGraph?.stemAnalysers) return silent;

    const readDb = (analyser: AnalyserNode) => {
      analyser.getFloatTimeDomainData(this.meterTmp);
      let peak = 0;
      for (let i = 0; i < this.meterTmp.length; i++) {
        const a = Math.abs(this.meterTmp[i]);
        if (a > peak) peak = a;
      }
      return clamp(gainToDb(peak), -60, 0);
    };

    const a = this.activeGraph.stemAnalysers;
    return {
      ticks: readDb(a.ticks),
      pull: readDb(a.pull),
      swell: readDb(a.swell),
      roomTone: readDb(a.roomTone),
      reverb: readDb(a.reverb),
      master: readDb(a.master),
    };
  }

  public getSpectrumBins(): Uint8Array {
    if (!this.playing || !this.activeGraph?.stemAnalysers) {
      this.spectrumTmp.fill(0);
      return this.spectrumTmp;
    }
    this.activeGraph.stemAnalysers.master.getByteFrequencyData(this.spectrumTmp);
    return this.spectrumTmp;
  }

  public getCameraSpeedEnvelope(): CameraSpeedEnvelope {
    return this.cameraSpeed;
  }

  public static measureBuffer(left: Float32Array, right: Float32Array, sr: number): LoudnessReport {
    return measureEbuR128(left, right, sr);
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
