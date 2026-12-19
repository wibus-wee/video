# Web Audio Synthesis, External Music & MIR Mastering

> Document type: **Technical reference**
> Scope: Procedural synthesis, external audio clip arrangement (fades, equal-power crossfades, EQ sweeps), Music Information Retrieval (MIR) beat/emotion analysis, and EBU R128 mastering in [`src/engine/audio/`](../src/engine/audio/).

## 1. Three Audio Modes

Every project declares `audio.mode` in `projects/<slug>/audio.ts` (and can switch or audition tracks live in Studio via `+ Import Audio`):

| Mode | Behavior | Best For |
| --- | --- | --- |
| `'procedural'` (default) | Pure Web Audio synthesis driven by `timeline.ts` camera velocity and BPM. | Minimalist, tightly coupled sound design where camera motion directly modulates synth filters. |
| `'external'` | Arranges imported `.mp3` / `.wav` / `.ogg` clips (`externalClips`) with fades, equal-power crossfades, and dynamic EQ sweeps, mastered through EBU R128. | Licensed or stock tracks edited to kinetic product cuts with automatic beat/energy extraction. |
| `'hybrid'` | Layers `externalClips` together with procedural SFX stems (`Ticks`, `Pull`, `Swell`, `Reverb`) into the shared master bus. | External music bed enhanced with camera-synced UI clicks, sub-risers, and spatial reverb tails. |

## 2. Signal Routing Topology

```mermaid
flowchart LR
  EXT["External Clips<br/>MP3 / WAV / OGG<br/>Fade · Crossfade · Filter Sweep"] --> MBUS["External Music Bus"]
  S1["01 Ticks<br/>Noise burst + Dual BP + Knock"] --> M1["Stem Gain"]
  S2["02 Pull<br/>Detuned Saws + Tri + Sub<br/>LPF driven by camera speed"] --> M2["Stem Gain"]
  S3["03 Swell<br/>Harmonic Saws (Root + 5th)"] --> M3["Stem Gain"]
  S4["04 Room Tone<br/>Looped Noise · LPF 320 Hz"] --> M4["Stem Gain"]

  MBUS --> DRY["Master Input Bus"]
  M1 --> DRY
  M2 --> DRY
  M3 --> DRY
  M4 --> DRY

  MBUS -. "Optional Send" .-> REV["05 Reverb Aux<br/>Convolver 5.5s (1-t)^3.2<br/>LPF 5.2 kHz"]
  M1 -- "Send 0.70" --> REV
  M2 -- "Send 0.45" --> REV
  M3 -- "Send 1.00" --> REV
  REV --> DRY

  DRY --> HPF["HPF 22 Hz"] --> COMP["Compressor<br/>-26 dB · 1.6:1"] --> GAIN["Makeup Gain"] --> LIM["Limiter<br/>-1.3 dBTP"] --> OUT["Stereo Out / WAV"]
  OUT --> MIR["MIR Analyzer<br/>FFT · Beats · Emotional Arc"]
```

## 3. External Clips, Fades & Equal-Power Crossfades

Place audio assets under `projects/<slug>/audio/` and declare segments in `externalClips`:

```ts
export const myAudio: AudioSpec = {
  mode: 'hybrid',
  externalClips: [
    {
      id: 'intro-bed',
      src: '/projects/my-launch/audio/track.mp3',
      startSec: 0,
      offsetSec: 12.0, // Jump straight to 0:12 in the source song
      durationSec: 10.0,
      fadeIn: { durationSec: 1.5, curve: 'equal-power' },
      crossfadeOutSec: 2.0, // Equal-power crossfade into clip #2
      filterAutomation: {
        type: 'lowpass',
        points: [
          { time: 0, freqHz: 420, q: 1.2 }, // Warm muffled intro
          { time: 8.0, freqHz: 18000, q: 0.7 }, // Opens cleanly into the drop
        ],
      },
    },
    {
      id: 'drop-climax',
      src: '/projects/my-launch/audio/track.mp3',
      startSec: 8.0, // Overlaps 2.0s with intro-bed
      offsetSec: 54.0, // Cut directly to the chorus drop
      durationSec: 16.0,
      fadeOut: { durationSec: 2.8, curve: 's-curve' },
    },
  ],
  // ...stems & master config
};
```

### Mathematical Fade & Crossfade Curves (`musicAnalyzer.ts`)

| Curve | Fade-In `g_in(u)` | Fade-Out `g_out(u)` | Acoustic Property |
| --- | --- | --- | --- |
| `'equal-power'` (default) | `sin(u · π/2)` | `cos(u · π/2)` | `g_in² + g_out² = 1` everywhere; avoids the `-3 dB` midpoint dip during crossfades between uncorrelated audio. |
| `'s-curve'` | `0.5 - 0.5·cos(u · π)` | `0.5 + 0.5·cos(u · π)` | Smooth zero-slope start and finish (raised cosine) for cinematic tails. |
| `'exponential'` | `u^2.2` | `(1 - u)^2.2` | Matches logarithmic human loudness perception for dramatic risers/decays. |
| `'linear'` | `u` | `1 - u` | Constant amplitude slope for phase-coherent correlated stems. |

## 4. Programmatic MIR Analysis (`musicAnalyzer.ts`)

To make visuals react mathematically to an external song's drums, energy swells, and emotional progression, [`analyzeAudioBuffer()`](../src/engine/audio/musicAnalyzer.ts) runs a pure-TypeScript radix-2 STFT (`1024` FFT / `512` hop, Hann window) and exposes deterministic curves to `timeline.ts`:

| Signal | Method / Field | Mathematical Basis | Typical Visual Binding |
| --- | --- | --- | --- |
| Beat / onset triggers | `audio.beats`, `audio.beatPulseAt(t, decaySec, band)` | Half-wave rectified spectral flux `Σ max(0, \|X_n\| - \|X_{n-1}\|)` + adaptive local threshold (`mean + 1.15·σ`), classified into `kick` / `snare` / `hihat`. | Camera punch-in, cursor pulse, bloom flash, shot cut snaps. |
| Estimated tempo | `audio.estimatedBpm` | Lag autocorrelation on onset flux across `65–175 BPM` with perceptual prior. | Bar/beat grid sync and rhythmic pacing. |
| Sub-band energy | `audio.energyAt(t)`, `audio.kickAt(t)` | Normalized RMS + `20–150 Hz` (low), `150–2500 Hz` (mid), `2500–12000 Hz` (high) band sums. | Subtle camera shake, depth-of-field breathing, light pool intensity. |
| Timbral brightness | `audio.brightnessAt(t)` | Log-normalized spectral centroid `Σ f_k\|X_k\| / Σ\|X_k\|`. | Exposure lift or highlight bloom openness during drops. |
| Macro emotional arc | `audio.arcAt(t)` | Zero-phase forward-backward smoothed blend (`0.52·energy + 0.28·brightness + 0.20·onsetDensity`). | Macro dolly speed, focal length widening, section intensity progression. |

Inside `timeline.ts`, `shotAt(t, audio)` receives the analyzed `AudioAnalysis` automatically in both interactive Studio and headless `?render=1` 4K exports:

```ts
shotAt(t, audio) {
  const kickPunch = audio ? audio.beatPulseAt(t, 0.14, 'kick') : 0;
  const arc = audio ? audio.arcAt(t) : 0.5;
  return {
    distance: baseDistance - kickPunch * 24,
    focalLengthMm: 35 + arc * 12,
    // ...
  };
}
```

## 5. Procedural Stem Recipes & Camera-Velocity Coupling

In `'procedural'` and `'hybrid'` modes, five canonical Web Audio stems are generated deterministically:

| # | Stem | Default DSP Chain | Reverb Send |
| --- | --- | --- | --- |
| **01** | `Ticks` | `35 ms` noise burst → `HPF 1.4 kHz` → dual narrow bandpass (`3.2 kHz Q 9`, `1.25 kHz Q 14`) + sine pitch-drop knock (`600 → 180 Hz`) | `0.70` |
| **02** | `Pull` | `2× Saw` (`-5 / +6 ct`) + `Triangle` (+1 oct) + `Sine` sub (-1 oct) → resonant `LPF (Q 2.5)` automated by camera velocity (`70 → 450 Hz`) | `0.45` |
| **03** | `Swell` | `3× Saw` root + perfect fifth (`1.498×`) → slow-opening `LPF` | `1.00` |
| **04** | `Room tone` | Seeded looped noise → `LPF 320 Hz (Q 0.4)` | `0.00` |
| **05** | `Reverb` | `ConvolverNode` with procedural stereo impulse `(1 - t)^3.2` (`5.5 s`) → `LPF 5.2 kHz` | — |

## 6. Mastering Chain & EBU R128 Loudness

All modes pass through the same stereo master bus targeting `-16.0 LUFS` integrated loudness and `-1.3 dBTP` true-peak ceiling:
1. `22 Hz` high-pass filter (sub-sonic / DC cut).
2. `DynamicsCompressorNode` (`-26 dB`, `1.6:1`) + makeup gain.
3. 4x oversampled soft-knee / brickwall true-peak limiter (`-1.3 dBTP`).
4. ITU-R BS.1770-4 K-weighted measurement (`Momentary`, `Short-Term`, `Integrated`, `True Peak`, `LRA`) in [`src/engine/audio/loudness.ts`](../src/engine/audio/loudness.ts) and 24-bit PCM WAV encoding in [`src/engine/audio/wav.ts`](../src/engine/audio/wav.ts).
