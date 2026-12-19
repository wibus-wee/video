export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Procedural camera and optical state at a single timestamp `t` (seconds).
 * Coordinates use logical points (`pt`) where the UI window lies flat on Y = 0,
 * centered at (0, 0, 0), with +X right, +Y up off the glass, and +Z toward bottom edge.
 */
export interface ShotState {
  /** Focus / look-at point on or near the window plane in logical points. */
  target: Vec3;
  /** Lens distance from target in logical points (e.g. 30 pt macro -> 1150 pt wide). */
  distance: number;
  /** Camera elevation angle above the window plane in degrees (0 = edge-on, 90 = top-down). */
  elevationDeg: number;
  /** Camera azimuth orbit angle around Y axis in degrees (0 = front/+Z side). */
  azimuthDeg: number;
  /** Camera Dutch roll angle around optical axis in degrees. */
  rollDeg: number;
  /** 35mm equivalent focal length in millimeters (sensor height = 24 mm). */
  focalLengthMm: number;
  /** Explicit focus plane distance from lens in pt; defaults to `distance` if omitted. */
  focusDistance?: number;
  /** Depth-of-field blur strength multiplier (0 = pinhole sharp, ~0.05 = cinema shallow DoF). */
  dofBlur: number;
  /** Optional scene-wide fade multiplier [0, 1] for fade-to-black transitions or end cards. */
  sceneOpacity?: number;
  /** Optional title card overlay text rendered cleanly during black/end sections. */
  titleCard?: {
    text: string;
    subtitle?: string;
    opacity: number;
  };
}

export interface TimelineMarker {
  id: string;
  label: string;
  time: number;
}

export interface CaptureRange {
  startTime: number;
  endTime: number;
  fps: number;
  prefix: string;
}

export interface CaptureSchedule {
  /** DPR scale factor for Playwright twin screenshots (default 4). */
  scale: number;
  /** Discrete timestamps captured as single key PNGs. */
  keys: Array<{ id: string; time: number }>;
  /** Optional continuous ranges captured frame-by-frame. */
  ranges?: CaptureRange[];
}

export type BackdropKind =
  | 'dark-desk'
  | 'aurora-cloud'
  | 'halftone-matrix'
  | 'cosmic-horizon'
  | 'solid-light';

export type SceneTransitionKind = 'cut' | 'dissolve' | 'dip-black' | 'light-flash';

export interface BackdropState {
  kind: BackdropKind;
  /** Primary atmospheric / glow color hex (e.g. '#5a9cf8'). */
  primaryColor: string;
  /** Secondary highlight / rim color hex (e.g. '#d8e9ff'). */
  secondaryColor: string;
  /** Deep void / base color hex (e.g. '#070b18'). */
  baseColor: string;
  /** Motion drift speed multiplier (default 1.0). */
  speed?: number;
  /** Glow / atmospheric intensity [0, 2] (default 1.0). */
  intensity?: number;
  /** Dot density for `halftone-matrix` backdrop (default 72). */
  halftoneDensity?: number;
  /** Vertical horizon position [-1, 1] for `cosmic-horizon` (default -0.15). */
  horizonOffset?: number;
}

export interface SceneSegment {
  id: string;
  label: string;
  startSec: number;
  endSec: number;
  /** Track color accent in the multi-track editor timeline. */
  color: string;
  backdrop: BackdropState;
  transitionIn?: SceneTransitionKind;
  transitionDurationSec?: number;
}

export interface KineticTitleSpec {
  id: string;
  startSec: number;
  endSec: number;
  /** Main display copy (or prefix before inline badge). */
  text: string;
  /** Optional suffix text rendered after the inline badge (e.g. `Your local [✦] Claude`). */
  afterBadgeText?: string;
  /** Optional inline brand/icon badge between `text` and `afterBadgeText`. */
  badge?: {
    glyph: string;
    bgColor: string;
    fgColor?: string;
  };
  subtitle?: string;
  /** Visual scale preset. */
  style?: 'hero' | 'editorial' | 'pill' | 'highlight-box';
  /** Light text for dark/aurora scenes (default) or dark ink for white studio cuts. */
  theme?: 'light' | 'dark';
  /** Optional gradient accent applied to `text` while `afterBadgeText` uses standard ink. */
  textGradient?: string;
  /** Optional brand mark glyph rendered before `text` on logo lockups. */
  leadMark?: 'offloop';
  /** Draw four subtle corner registration dots around the title block. */
  registrationMarks?: boolean;
  /** Vertical screen placement in percentage [0..100] (default 50 = centered). */
  yPct?: number;
  /** Enter / exit animation durations in seconds. */
  enterSec?: number;
  exitSec?: number;
  /** Subtle scale punch amount synced to audio beatPulseAt(t). */
  beatPunch?: number;
}

export interface CursorWaypoint {
  time: number;
  /** Normalized viewport X in [0, 1]. */
  x: number;
  /** Normalized viewport Y in [0, 1]. */
  y: number;
  /** Triggers a tactile press scale + expanding ripple ring at this timestamp. */
  click?: boolean;
}

export interface ChoreographedCursorSpec {
  id: string;
  /** Optional collaborator name tag (e.g. 'Rae', 'Kai', 'Lena'). */
  label?: string;
  color: string;
  style: 'macos' | 'collab-badge';
  startSec: number;
  endSec: number;
  waypoints: CursorWaypoint[];
}

export interface LayerVisibility {
  backdrop: boolean;
  window: boolean;
  titles: boolean;
  cursors: boolean;
}

export interface TimelineSpec {
  /** Total film duration in seconds. */
  duration: number;
  /** Target output frame rate (default 24). */
  fps: number;
  /** Musical tempo locking visual beats (e.g. 60 BPM = 1 beat/sec). */
  bpm: number;
  /** Named timeline sections shown on Studio and Sound timelines. */
  markers: TimelineMarker[];
  /** Optional multi-scene sequence defining atmospheric backdrops & GPU transitions. */
  scenes?: SceneSegment[];
  /** Optional kinetic typography & registration-mark title overlays synced to the timeline. */
  titles?: KineticTitleSpec[];
  /** Optional choreographed pointer & multiplayer cursor paths. */
  cursors?: ChoreographedCursorSpec[];
  /**
   * Pure procedural camera/lens function. Must be deterministic for any t in [0, duration].
   * Receives optional `audioAnalysis` when an external or hybrid music track is analyzed,
   * enabling beat-reactive camera punches, focal breathing, and energy-driven pacing.
   */
  shotAt(t: number, audio?: AudioAnalysis | null): ShotState;
  /** Optional blinking cursor or accent level [0, 1] at time t. */
  cursorLevel?(t: number, audio?: AudioAnalysis | null): number;
  /** Returns the active frame key ID from captureSchedule / manifest at time t. */
  frameAt?(t: number, audio?: AudioAnalysis | null): string;
}

export interface WindowShaderConfig {
  /** Logical UI window dimensions in points (e.g. 1440 x 900). */
  sizePt: Vec2;
  /** Display pixel density in physical px per logical pt (2 = Retina). */
  densityPxPerPt: number;
  /** Enable physical RGB subpixel stripe mask in macro views. */
  subpixelEnabled: boolean;
  /** Fraction of each subpixel width carved as dark matrix gap (default 0.055). */
  subpixelGap: number;
  /** Vertical active row bounds inside each display pixel [min, max] (default [0.07, 0.93]). */
  subpixelRows: [number, number];
  /** Energy conservation gain compensating for black matrix fill factor (~3.4). */
  subpixelGain: number;
  /** Subtle internal glass scatter glow floor (default 0.06). */
  glassGlow: number;
  /** Mipmap LOD bias for crisp smooth-mode texture sampling (default -0.35). */
  mipBias: number;
  /** Optional cursor paint-out rectangle in logical points [x, y, width, height] from top-left. */
  cursorBoxPt?: [number, number, number, number];
  /** Overhead analytical Gaussian key light center in window-local pt. */
  lightCenterPt: Vec2;
  /** Gaussian light pool sigma in pt. */
  lightSigmaPt: number;
  /** Gaussian light pool multiplier range [edge, center] (default [0.85, 1.08]). */
  lightRange: [number, number];
  /** Grazing-angle Fresnel sheen strength (default 0.010). */
  glassSheen: number;
  /** Anodized edge rim width in pt and intensity (default { widthPt: 1.6, intensity: 0.012 }). */
  rim: {
    widthPt: number;
    intensity: number;
  };
  /** Corner radius of the UI window in logical pt (default 14). */
  cornerRadiusPt: number;
  /**
   * When true, preserves source texture alpha so floating frosted-glass cards and
   * chat bubbles composite cleanly over procedural Aurora / Cosmic Horizon backdrops.
   */
  transparent?: boolean;
}

export interface FilmConfig {
  exposure: number;
  bloom: number;
  bloomThreshold: number;
  shoulderKnee: number;
  vignette: number;
  grain: number;
  /** In-focus depth tolerance as fraction of focus distance (default 0.012 = +/-1.2%). */
  focusTolerance: number;
  /** Maximum Circle of Confusion diameter as fraction of frame height (default 0.045 = 4.5%). */
  maxBlurFraction: number;
  /** Default output resolution for offline renders. */
  outputWidth: number;
  outputHeight: number;
}

export type StemId = 'ticks' | 'pull' | 'swell' | 'roomTone' | 'reverb';

export type AudioMode = 'procedural' | 'external' | 'hybrid';

export type FadeCurve = 'linear' | 'exponential' | 'equal-power' | 's-curve';

export interface FadeSpec {
  durationSec: number;
  curve?: FadeCurve;
}

export interface AudioClipFilterPoint {
  /** Offset in seconds from the clip's start on the film timeline. */
  time: number;
  /** Target cutoff frequency in Hz. */
  freqHz: number;
  /** Optional filter resonance Q (default 0.9). */
  q?: number;
}

export interface AudioClipSpec {
  id: string;
  label?: string;
  /** URL or project-relative path (e.g. `/projects/<slug>/audio/track.mp3`). */
  src: string;
  /** Start timestamp on the film timeline (seconds). */
  startSec: number;
  /** Seek offset inside the source audio file (seconds, default 0). */
  offsetSec?: number;
  /** Playback duration on the film timeline (seconds; defaults to remaining source/film duration). */
  durationSec?: number;
  /** Clip gain trim in dB (default 0). */
  gainDb?: number;
  /** Playback rate multiplier (default 1.0). */
  playbackRate?: number;
  /** Aux send amount into the shared convolution reverb [0, 1] (default 0). */
  reverbSend?: number;
  /** Musical fade-in at clip start. */
  fadeIn?: FadeSpec;
  /** Musical fade-out at clip end. */
  fadeOut?: FadeSpec;
  /**
   * Equal-power crossfade duration (seconds) overlapping into the following clip.
   * Applies cos(π/2·u) fade-out on this clip and sin(π/2·u) fade-in on the next clip
   * so combined acoustic power stays flat (sin² + cos² = 1) with no midpoint dip.
   */
  crossfadeOutSec?: number;
  /** Optional dynamic low-pass / high-pass filter automation sculpting emotional progression. */
  filterAutomation?: {
    type: 'lowpass' | 'highpass';
    points: AudioClipFilterPoint[];
  };
}

export interface DetectedBeat {
  time: number;
  strength: number;
  band: 'kick' | 'snare' | 'hihat' | 'full';
}

/**
 * Deterministic Music Information Retrieval (MIR) analysis extracted from an external
 * or rendered audio buffer. Consumed by `timeline.ts` for beat-locked visuals and by Studio.
 */
export interface AudioAnalysis {
  sampleRate: number;
  duration: number;
  estimatedBpm: number;
  frameRateHz: number;
  /** Sliding RMS loudness envelope [0, 1]. */
  energy: Float32Array;
  /** Low-frequency band (20–150 Hz) kick/sub energy [0, 1]. */
  lowEnergy: Float32Array;
  /** Mid-frequency band (150–2500 Hz) body/snare energy [0, 1]. */
  midEnergy: Float32Array;
  /** High-frequency band (2500–12000 Hz) air/hi-hat energy [0, 1]. */
  highEnergy: Float32Array;
  /** Spectral centroid brightness [0, 1] tracking timbre openness & intensity. */
  brightness: Float32Array;
  /** Heavily smoothed macro emotional arc [0, 1] (Intro -> Build -> Drop -> Outro). */
  emotionalArc: Float32Array;
  /** Half-wave rectified spectral flux onset novelty curve [0, 1]. */
  onsetFlux: Float32Array;
  /** Peak-picked rhythmic hits. */
  beats: DetectedBeat[];
  energyAt(t: number): number;
  kickAt(t: number): number;
  brightnessAt(t: number): number;
  arcAt(t: number): number;
  /** Exponentially decaying trigger pulse [0, 1] from the nearest preceding beat. */
  beatPulseAt(t: number, decaySec?: number, band?: DetectedBeat['band']): number;
}

export interface StemMixDefaults {
  gainDb: number;
  reverbSend: number;
  muted?: boolean;
}

export interface AudioSpec {
  /**
   * 'procedural' (default): pure Web Audio synthesized stems.
   * 'external': plays `externalClips` (MP3/WAV/OGG) with fades, crossfades, and EQ sweeps.
   * 'hybrid': layers `externalClips` together with procedural SFX stems through the shared master.
   */
  mode?: AudioMode;
  /** External music or SFX clips arranged on the film timeline. */
  externalClips?: AudioClipSpec[];
  /** Master gain trim for the external music bus in dB (default 0). */
  externalGainDb?: number;
  sampleRate: number;
  /** Target integrated loudness in LUFS (default -16). */
  targetLufs: number;
  /** True-peak ceiling in dBTP (default -1.3). */
  truePeakCeilingDb: number;
  /** Root fundamental pitch in Hz (e.g. A1 = 55 Hz). */
  rootHz: number;
  /** Time range [start, end] where beat-locked ticks fire. */
  ticksWindow: [number, number];
  /** Time range [start, end] for the camera-velocity-coupled Pull bass bed. */
  pullWindow: [number, number];
  /** Low-pass cutoff range [minHz, maxHz] mapped from camera velocity on the Pull stem. */
  pullCutoffRangeHz: [number, number];
  /** Low-pass resonance Q on the Pull stem. */
  pullResonanceQ: number;
  /** Time range [start, end] for the harmonic Swell pad. */
  swellWindow: [number, number];
  /** Time range [start, end] for room tone noise floor. */
  roomToneWindow: [number, number];
  /** Procedural convolution reverb impulse parameters. */
  reverb: {
    durationSec: number;
    decayExponent: number;
    lowPassHz: number;
  };
  /** Initial mixer values per stem. */
  stems: Record<StemId, StemMixDefaults>;
  /** Master dynamics settings. */
  master: {
    highPassHz: number;
    compressorThresholdDb: number;
    compressorRatio: number;
    makeupGainDb: number;
  };
}

export interface AudioControlOverrides {
  stems: Record<
    StemId,
    {
      gainDb: number;
      reverbSend: number;
      muted: boolean;
      solo: boolean;
    }
  >;
  masterGainDb: number;
}

export interface LoudnessReport {
  momentaryLufs: number;
  shortTermLufs: number;
  integratedLufs: number;
  truePeakDbtp: number;
  loudnessRangeLu: number;
  shortTermHistory: number[];
}

export type InspectPassMode =
  | 'final'
  | 'scene'
  | 'depth'
  | 'coc'
  | 'dof'
  | 'bloom'
  | 'macro-split';

export interface StudioOverrides {
  exposure: number;
  bloom: number;
  dofBlurMultiplier: number;
  subpixelEnabled: boolean;
  vignette: number;
  grain: number;
  dofTaps: number;
  macroSplitPosition: number;
}

export interface FrameManifest {
  projectId: string;
  scale: number;
  width: number;
  height: number;
  frames: Record<string, string>;
}

/**
 * Self-contained project contract stored at `projects/<slug>/project.ts`.
 */
export interface ProjectDefinition {
  id: string;
  name: string;
  description: string;
  /** True for the `_template` reference project; still selectable when no user projects exist. */
  isTemplate?: boolean;
  timeline: TimelineSpec;
  windowShader: WindowShaderConfig;
  film: FilmConfig;
  audio: AudioSpec;
  captureSchedule: CaptureSchedule;
  /**
   * Optional deterministic Canvas2D fallback surface rendered when captured PNG
   * frames are not yet present in `projects/<slug>/frames/`.
   */
  renderFallbackCanvas?: (
    ctx: CanvasRenderingContext2D,
    t: number,
    width: number,
    height: number
  ) => void;
}

/**
 * Global bridge mounted on `window.__CINEMA__` when running in `?render=1` offline mode.
 */
export interface CinemaBridge {
  projectId: string;
  duration: number;
  fps: number;
  totalFrames: number;
  setSize(width: number, height: number): void;
  setDofTaps(taps: number): void;
  renderFrame(frameIndex: number): Promise<void>;
  renderAtTime(t: number): Promise<void>;
  renderAudioWavBase64(): Promise<{
    wavBase64: string;
    loudness: LoudnessReport;
  }>;
}
