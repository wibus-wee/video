import { useEffect, useRef, useState } from 'react';
import {
  clamp,
  formatSmpte,
  lerp,
  sampleEnvelopeAt,
  STEM_IDS,
  type AudioAnalysis,
  type AudioControlOverrides,
  type AudioMode,
  type CameraSpeedEnvelope,
  type FadeCurve,
  type LoudnessReport,
  type ProjectDefinition,
  type StemId,
  type StemMeterLevels,
  type StudioOverrides,
} from '../../engine';
import { DawTransportBar } from './DawTransportBar';
import { MovieMonitor } from './MovieMonitor';

const STEM_COLORS: Record<StemId | 'master', string> = {
  ticks: '#eae6df',
  pull: '#e85d38',
  swell: '#c8944a',
  roomTone: '#88a89a',
  reverb: '#8c92c4',
  master: '#eae6df',
};

const STEM_LABELS: Record<StemId, { name: string; sub: string }> = {
  ticks: { name: 'Ticks', sub: 'noise + knock' },
  pull: { name: 'Pull', sub: 'A1 saws, A0 sub' },
  swell: { name: 'Swell', sub: 'A1 + E2 saws, opening' },
  roomTone: { name: 'Room tone', sub: 'noise under 320 Hz' },
  reverb: { name: 'Reverb', sub: '5.5 s convolution' },
};

interface RotaryKnobProps {
  label: string;
  valueNorm: number; // [0, 1]
  readout: string;
  accent?: boolean;
  automated?: boolean;
}

function RotaryKnob({ label, valueNorm, readout, accent = false, automated = false }: RotaryKnobProps) {
  const startDeg = -135;
  const sweepDeg = 270;
  const endDeg = startDeg + clamp(valueNorm, 0, 1) * sweepDeg;
  const r = 16;
  const cx = 22;
  const cy = 22;

  const polar = (deg: number, rad: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad };
  };

  const arcPath = (fromDeg: number, toDeg: number) => {
    const p1 = polar(fromDeg, r);
    const p2 = polar(toDeg, r);
    const large = toDeg - fromDeg > 180 ? 1 : 0;
    return `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  };

  const pointerEnd = polar(endDeg, r - 4);
  const strokeColor = accent || automated ? '#e85d38' : '#eae6df';

  return (
    <div className="knob-unit">
      <span className="knob-label">{label}</span>
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <path
          d={arcPath(startDeg, startDeg + sweepDeg)}
          fill="none"
          stroke="rgba(255,255,255,0.1)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d={arcPath(startDeg, Math.max(startDeg + 4, endDeg))}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="10.5" fill="#141416" stroke="rgba(255,255,255,0.14)" strokeWidth="1" />
        <line
          x1={cx}
          y1={cy}
          x2={pointerEnd.x}
          y2={pointerEnd.y}
          stroke={strokeColor}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
      <span className="knob-readout">
        {automated && <span className="f-glyph">f</span>}
        {readout}
      </span>
    </div>
  );
}

export interface ExternalClipUiControls {
  fadeInSec: number;
  fadeOutSec: number;
  fadeCurve: FadeCurve;
  offsetSec: number;
}

interface SoundScoreViewProps {
  project: ProjectDefinition;
  currentTime: number;
  playing: boolean;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  overrides: StudioOverrides;
  audioOverrides: AudioControlOverrides;
  onChangeAudioOverrides: (next: AudioControlOverrides) => void;
  meters: StemMeterLevels;
  spectrumBins: Uint8Array;
  cameraSpeed: CameraSpeedEnvelope;
  loudness: LoudnessReport | null;
  audioAnalysis: AudioAnalysis | null;
  audioMode: AudioMode;
  onChangeAudioMode: (mode: AudioMode) => void;
  onImportAudioFile: (file: File) => void;
  importedTrackName: string | null;
  externalControls: ExternalClipUiControls;
  onChangeExternalControls: (next: ExternalClipUiControls) => void;
  bouncing: boolean;
  onBounceWav: () => void;
}

/**
 * `05 / 06 · Sound · Scored to picture` (modeled after ui-references/882ba91f).
 * Displays synchronized picture monitor, multi-track arrangement with camera-speed
 * Cutoff automation lane, horizontal dBFS meters, Smart Controls rotary knobs,
 * and live logarithmic Channel EQ / FFT Analyser.
 */
export function SoundScoreView({
  project,
  currentTime,
  playing,
  onSeek,
  onTogglePlay,
  onStop,
  overrides,
  audioOverrides,
  onChangeAudioOverrides,
  meters,
  spectrumBins,
  cameraSpeed,
  loudness,
  audioAnalysis,
  audioMode,
  onChangeAudioMode,
  onImportAudioFile,
  importedTrackName,
  externalControls,
  onChangeExternalControls,
  bouncing,
  onBounceWav,
}: SoundScoreViewProps) {
  const [selectedStem, setSelectedStem] = useState<StemId>('pull');
  const lanesCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const speedNorm = sampleEnvelopeAt(cameraSpeed, currentTime);
  const [minCut, maxCut] = project.audio.pullCutoffRangeHz;
  const liveCutoffHz = lerp(minCut, maxCut, speedNorm);
  const liveAirHz = lerp(110, 420, speedNorm);

  const toggleStemFlag = (id: StemId, field: 'muted' | 'solo') => {
    onChangeAudioOverrides({
      ...audioOverrides,
      stems: {
        ...audioOverrides.stems,
        [id]: {
          ...audioOverrides.stems[id],
          [field]: !audioOverrides.stems[id][field],
        },
      },
    });
  };

  // Draw the multi-track arrangement lanes canvas
  useEffect(() => {
    const canvas = lanesCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    const dur = project.timeline.duration;
    const xOf = (t: number) => (t / dur) * w;

    // Row geometry (matching left track headers exactly: 8 rows totaling height `h`)
    const rowFracs = [0.075, 0.085, 0.13, 0.145, 0.14, 0.135, 0.145, 0.145];
    const rowY: number[] = [];
    const rowH: number[] = [];
    let accY = 0;
    for (const f of rowFracs) {
      rowY.push(accY);
      const rh = f * h;
      rowH.push(rh);
      accY += rh;
    }

    // Vertical bar grid lines every 4 seconds
    const beatPeriod = 60 / Math.max(project.timeline.bpm, 1);
    const barPeriod = beatPeriod * 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    ctx.font = `${9.5 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;

    let barNum = 1;
    for (let t = 0; t <= dur + 0.01; t += barPeriod) {
      const x = xOf(t);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();

      ctx.fillStyle = '#9a9995';
      ctx.fillText(`${barNum}`, x + 4 * dpr, rowY[0] + rowH[0] * 0.65);
      ctx.fillStyle = '#555450';
      const mins = Math.floor(t / 60);
      const secs = Math.floor(t % 60);
      ctx.fillText(
        `${mins}:${String(secs).padStart(2, '0')}`,
        x + 15 * dpr,
        rowY[0] + rowH[0] * 0.65
      );
      barNum++;
    }

    // Horizontal row separators
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    for (let r = 1; r < rowY.length; r++) {
      ctx.beginPath();
      ctx.moveTo(0, rowY[r]);
      ctx.lineTo(w, rowY[r]);
      ctx.stroke();
    }

    // Row 1: Markers pills
    for (const m of project.timeline.markers) {
      const mx = xOf(m.time);
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.moveTo(mx, rowY[1] + 4 * dpr);
      ctx.lineTo(mx, rowY[1] + rowH[1] - 4 * dpr);
      ctx.stroke();

      ctx.fillStyle = '#9a9995';
      ctx.fillText(m.label, mx + 6 * dpr, rowY[1] + rowH[1] * 0.65);
    }

    // Row 2: Movie filmstrip cells
    const stripCells = 8;
    const cellW = w / stripCells;
    for (let i = 0; i < stripCells; i++) {
      const cx = i * cellW + 2 * dpr;
      const cy = rowY[2] + 4 * dpr;
      const cw = cellW - 4 * dpr;
      const ch = rowH[2] - 8 * dpr;
      ctx.fillStyle = '#09090b';
      ctx.fillRect(cx, cy, cw, ch);
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.strokeRect(cx, cy, cw, ch);

      const sampleT = ((i + 0.5) / stripCells) * dur;
      const shot = project.timeline.shotAt(sampleT);
      const scaleHint = clamp(180 / Math.max(shot.distance, 40), 0.15, 1.0);
      ctx.fillStyle = `rgba(232, 93, 56, ${(0.12 + 0.28 * scaleHint) * (shot.sceneOpacity ?? 1)})`;
      ctx.fillRect(cx + cw * 0.18, cy + ch * 0.25, cw * 0.64 * scaleHint, ch * 0.5);
    }

    // Helper to draw rounded clip region
    const drawClipBox = (
      rowIdx: number,
      t0: number,
      t1: number,
      color: string,
      label: string
    ) => {
      const x0 = xOf(t0);
      const x1 = xOf(t1);
      const y0 = rowY[rowIdx] + 5 * dpr;
      const ch = rowH[rowIdx] - 10 * dpr;
      ctx.fillStyle = `${color}14`;
      ctx.strokeStyle = `${color}55`;
      ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.roundRect(x0, y0, Math.max(8, x1 - x0), ch, 4 * dpr);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.globalAlpha = 0.78;
      ctx.fillText(label, x0 + 6 * dpr, y0 + 11 * dpr);
      ctx.globalAlpha = 1;
      return { x0, x1, y0, ch };
    };

    // Row 3: Ticks clip + transient spikes
    const [tick0, tick1] = project.audio.ticksWindow;
    const tBox = drawClipBox(3, tick0, tick1, STEM_COLORS.ticks, 'Ticks');
    const tMid = tBox.y0 + tBox.ch * 0.56;
    ctx.strokeStyle = 'rgba(234,230,223,0.18)';
    ctx.beginPath();
    ctx.moveTo(tBox.x0, tMid);
    ctx.lineTo(tBox.x1, tMid);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(234,230,223,0.85)';
    for (let t = tick0; t <= tick1 + 0.01; t += beatPeriod) {
      const tx = xOf(t);
      const spike = tBox.ch * 0.28;
      ctx.beginPath();
      ctx.moveTo(tx, tMid - spike);
      ctx.lineTo(tx, tMid + spike);
      ctx.stroke();
    }

    // Row 4: Pull clip + camera-speed shaped waveform
    const [pull0, pull1] = project.audio.pullWindow;
    const pBox = drawClipBox(4, pull0, pull1, STEM_COLORS.pull, 'Pull');
    const pMid = pBox.y0 + pBox.ch * 0.58;
    ctx.fillStyle = 'rgba(232, 93, 56, 0.78)';
    const pullBins = 96;
    for (let i = 0; i < pullBins; i++) {
      const frac = i / pullBins;
      const t = lerp(pull0, pull1, frac);
      const env = sampleEnvelopeAt(cameraSpeed, t);
      const wobble = 0.72 + 0.28 * Math.sin(i * 1.9);
      const amp = Math.max(1.5 * dpr, env * wobble * pBox.ch * 0.36);
      const bx = lerp(pBox.x0, pBox.x1, frac);
      ctx.fillRect(bx, pMid - amp, Math.max(1, (pBox.x1 - pBox.x0) / pullBins - 0.5), amp * 2);
    }

    // Row 5: Cutoff f automation curve driven directly by camera velocity (+ MIR Emotional Arc overlay!)
    const cutY0 = rowY[5] + 6 * dpr;
    const cutH = rowH[5] - 12 * dpr;
    const cutBaseY = cutY0 + cutH - 2 * dpr;

    // Optional MIR macro emotional arc curve (drawn in warm amber when external/hybrid or analysis ready)
    if (audioAnalysis && audioAnalysis.emotionalArc.length > 1) {
      const arc = audioAnalysis.emotionalArc;
      ctx.beginPath();
      for (let i = 0; i < arc.length; i++) {
        const x = (i / (arc.length - 1)) * w;
        const y = cutBaseY - arc[i] * (cutH - 6 * dpr);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle =
        audioMode === 'external' ? '#c8944a' : 'rgba(200, 148, 74, 0.45)';
      ctx.lineWidth = 1.4 * dpr;
      ctx.stroke();

      // Draw MIR detected beat ticks cleanly along the bottom of Row 3 when external/hybrid
      if (audioMode !== 'procedural') {
        for (const beat of audioAnalysis.beats) {
          const bx = xOf(beat.time);
          ctx.strokeStyle =
            beat.band === 'kick'
              ? 'rgba(232, 93, 56, 0.85)'
              : beat.band === 'hihat'
                ? 'rgba(136, 168, 154, 0.7)'
                : 'rgba(234, 230, 223, 0.7)';
          ctx.beginPath();
          ctx.moveTo(bx, rowY[3] + 6 * dpr);
          ctx.lineTo(bx, rowY[3] + 6 * dpr + beat.strength * (rowH[3] - 14 * dpr));
          ctx.stroke();
        }
      }
    }

    ctx.beginPath();
    const envArr = cameraSpeed.smoothedNormalized;
    for (let i = 0; i < envArr.length; i++) {
      const x = (i / (envArr.length - 1)) * w;
      const y = cutBaseY - envArr[i] * (cutH - 6 * dpr);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#e85d38';
    ctx.lineWidth = 1.6 * dpr;
    ctx.stroke();

    // Right-aligned frequency scale annotations
    ctx.fillStyle = '#666561';
    ctx.fillText(`${maxCut} Hz`, w - 42 * dpr, cutY0 + 10 * dpr);
    ctx.fillText(`${minCut} Hz`, w - 38 * dpr, cutBaseY - 3 * dpr);

    // Highlighted dot at playhead on Cutoff automation curve
    const curX = xOf(currentTime);
    const curCutY = cutBaseY - speedNorm * (cutH - 6 * dpr);
    ctx.fillStyle = '#e85d38';
    ctx.beginPath();
    ctx.arc(curX, curCutY, 3.2 * dpr, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(`${Math.round(liveCutoffHz)} Hz`, curX + 6 * dpr, curCutY - 5 * dpr);

    // Row 6: Swell clip + opening waveform
    const [sw0, sw1] = project.audio.swellWindow;
    const sBox = drawClipBox(6, sw0, sw1, STEM_COLORS.swell, 'Swell');
    const sMid = sBox.y0 + sBox.ch * 0.58;
    ctx.fillStyle = 'rgba(200, 148, 74, 0.72)';
    const swBins = 90;
    for (let i = 0; i < swBins; i++) {
      const f = i / swBins;
      const shape = f < 0.85 ? Math.pow(f / 0.85, 1.45) : Math.max(0, 1 - (f - 0.85) / 0.15);
      const amp = Math.max(1 * dpr, shape * (0.75 + 0.25 * Math.cos(i * 2.7)) * sBox.ch * 0.34);
      const bx = lerp(sBox.x0, sBox.x1, f);
      ctx.fillRect(bx, sMid - amp, Math.max(1, (sBox.x1 - sBox.x0) / swBins - 0.5), amp * 2);
    }

    // Row 7: Room tone & Reverb summary (drawn cleanly in bottom row)
    const [rt0, rt1] = project.audio.roomToneWindow;
    const rBox = drawClipBox(7, rt0, Math.min(dur, rt1 + 4), STEM_COLORS.reverb, 'Reverb & Room');
    const rMid = rBox.y0 + rBox.ch * 0.58;
    ctx.fillStyle = 'rgba(140, 146, 196, 0.65)';
    const rBins = 130;
    for (let i = 0; i < rBins; i++) {
      const f = i / rBins;
      const tail = f > 0.75 ? Math.pow(1 - (f - 0.75) / 0.25, 2) : 0.45 + 0.45 * Math.sin(f * Math.PI);
      const amp = Math.max(1 * dpr, tail * (0.6 + 0.4 * Math.sin(i * 3.1)) * rBox.ch * 0.32);
      const bx = lerp(rBox.x0, rBox.x1, f);
      ctx.fillRect(bx, rMid - amp, Math.max(1, (rBox.x1 - rBox.x0) / rBins - 0.5), amp * 2);
    }

    // Shared vermilion playhead vertical line
    ctx.strokeStyle = '#e85d38';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(curX, 0);
    ctx.lineTo(curX, h);
    ctx.stroke();

    // Small playhead cap triangle at top
    ctx.fillStyle = '#e85d38';
    ctx.beginPath();
    ctx.moveTo(curX - 4 * dpr, 0);
    ctx.lineTo(curX + 4 * dpr, 0);
    ctx.lineTo(curX, 6 * dpr);
    ctx.closePath();
    ctx.fill();
  }, [project, currentTime, cameraSpeed, speedNorm, liveCutoffHz, minCut, maxCut, audioAnalysis, audioMode]);

  // Draw Channel EQ / Analyser spectrum + biquad low-pass filter response curve
  useEffect(() => {
    const canvas = eqCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(rect.width * dpr));
    const h = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, w, h);

    const minF = 20;
    const maxF = 2500;
    const xOfFreq = (hz: number) =>
      ((Math.log10(clamp(hz, minF, maxF)) - Math.log10(minF)) /
        (Math.log10(maxF) - Math.log10(minF))) *
      w;

    // Vertical log-frequency grid lines
    const gridFreqs = [20, 30, 50, 100, 200, 300, 500, 1000, 2000];
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.fillStyle = '#5c5b58';
    ctx.font = `${9 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    for (const f of gridFreqs) {
      const gx = xOfFreq(f);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h - 14 * dpr);
      ctx.stroke();
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, gx + 2 * dpr, h - 4 * dpr);
    }

    // Harmonic spectrum fill (uses live FFT when playing, harmonic synth preview when paused)
    const plotH = h - 16 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, plotH);
    const root = project.audio.rootHz;
    for (let px = 0; px < w; px += 2) {
      const logF =
        Math.log10(minF) + (px / w) * (Math.log10(maxF) - Math.log10(minF));
      const freq = Math.pow(10, logF);

      let mag = 0;
      if (playing) {
        const nyquist = project.audio.sampleRate / 2;
        const bin = clamp(
          Math.round((freq / nyquist) * spectrumBins.length),
          0,
          spectrumBins.length - 1
        );
        mag = spectrumBins[bin] / 255;
      } else {
        // Analytical harmonic preview of A0, A1, A2 saws filtered by liveCutoffHz
        const harmonics = [root * 0.5, root, root * 2, root * 3, root * 4, root * 6, root * 8];
        for (let hi = 0; hi < harmonics.length; hi++) {
          const dist = Math.abs(Math.log2(freq / harmonics[hi]));
          mag += Math.exp(-dist * dist * 42) * (0.75 / (1 + hi * 0.25));
        }
        const ratio = freq / Math.max(liveCutoffHz, 40);
        const lp = 1 / Math.sqrt(1 + Math.pow(ratio, 4));
        mag = clamp(mag * lp * 0.9, 0, 0.92);
      }
      ctx.lineTo(px, plotH - mag * (plotH - 12 * dpr));
    }
    ctx.lineTo(w, plotH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(232, 93, 56, 0.22)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(232, 93, 56, 0.72)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.stroke();

    // Resonant low-pass filter response white curve
    const Q = project.audio.pullResonanceQ;
    ctx.beginPath();
    for (let px = 0; px <= w; px += 3) {
      const logF =
        Math.log10(minF) + (px / w) * (Math.log10(maxF) - Math.log10(minF));
      const freq = Math.pow(10, logF);
      const r = freq / Math.max(liveCutoffHz, 30);
      const r2 = r * r;
      const resp = 1 / Math.sqrt(Math.pow(1 - r2, 2) + r2 / (Q * Q));
      const db = clamp(20 * Math.log10(Math.max(resp, 1e-3)), -36, 12);
      const y = plotH * (0.34 - db / 54);
      if (px === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.strokeStyle = '#eae9e5';
    ctx.lineWidth = 1.4 * dpr;
    ctx.stroke();

    // Glowing dot on cutoff frequency
    const cutX = xOfFreq(liveCutoffHz);
    const cutY = plotH * 0.26;
    ctx.fillStyle = '#e85d38';
    ctx.beginPath();
    ctx.arc(cutX, cutY, 3.2 * dpr, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#eae9e5';
    ctx.fillText('Low pass', cutX + 8 * dpr, cutY - 6 * dpr);
    ctx.fillStyle = '#9a9995';
    ctx.fillText(
      `${Math.round(liveCutoffHz)} Hz · Q ${Q.toFixed(1)} · f camera`,
      cutX + 8 * dpr,
      cutY + 6 * dpr
    );
  }, [project, playing, spectrumBins, liveCutoffHz]);

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    onSeek(frac * project.timeline.duration);
  };

  const meterPct = (db: number) => `${clamp(((db + 60) / 60) * 100, 2, 100)}%`;

  return (
    <div className="sound-shell">
      <DawTransportBar
        project={project}
        currentTime={currentTime}
        playing={playing}
        onTogglePlay={onTogglePlay}
        onStop={onStop}
        onRewind={() => onSeek(0)}
        loudness={loudness}
        audioAnalysis={audioAnalysis}
        audioMode={audioMode}
        onChangeAudioMode={onChangeAudioMode}
        onImportAudioFile={onImportAudioFile}
        importedTrackName={importedTrackName}
        rightMode="master-summary"
        bouncing={bouncing}
        onBounceWav={onBounceWav}
      />

      <div className="score-main-grid">
        {/* Top Split: Track Arrangement + Movie/Levels */}
        <div className="score-top-split">
          <div className="panel score-tracks-panel">
            {/* Left Track Header Column */}
            <div className="track-headers-col">
              <div className="track-header-row" style={{ flex: 0.075 }}>
                <span className="micro-label">TRACKS</span>
              </div>
              <div className="track-header-row" style={{ flex: 0.085 }}>
                <span className="track-name">Markers</span>
              </div>
              <div className="track-header-row" style={{ flex: 0.13 }}>
                <div className="track-name-stack" style={{ paddingLeft: 0 }}>
                  <span className="track-name">Movie</span>
                  <span className="track-sub">
                    {Math.ceil(project.timeline.duration * project.timeline.fps)} frames
                  </span>
                </div>
              </div>

              {/* Ticks */}
              <div
                className={`track-header-row selectable ${selectedStem === 'ticks' ? 'selected' : ''}`}
                style={{ flex: 0.145 }}
                onClick={() => setSelectedStem('ticks')}
              >
                <span className="track-color-bar" style={{ background: STEM_COLORS.ticks }} />
                <div className="track-name-stack">
                  <span className="track-name">{STEM_LABELS.ticks.name}</span>
                  <span className="track-sub">{STEM_LABELS.ticks.sub}</span>
                </div>
                <div className="mini-ms" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.ticks.muted ? 'on-m' : ''}`}
                    onClick={() => toggleStemFlag('ticks', 'muted')}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.ticks.solo ? 'on-s' : ''}`}
                    onClick={() => toggleStemFlag('ticks', 'solo')}
                  >
                    S
                  </button>
                </div>
              </div>

              {/* Pull */}
              <div
                className={`track-header-row selectable ${selectedStem === 'pull' ? 'selected' : ''}`}
                style={{ flex: 0.14 }}
                onClick={() => setSelectedStem('pull')}
              >
                <span className="track-color-bar" style={{ background: STEM_COLORS.pull }} />
                <div className="track-name-stack">
                  <span className="track-name">{STEM_LABELS.pull.name}</span>
                  <span className="track-sub">{STEM_LABELS.pull.sub}</span>
                </div>
                <div className="mini-ms" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.pull.muted ? 'on-m' : ''}`}
                    onClick={() => toggleStemFlag('pull', 'muted')}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.pull.solo ? 'on-s' : ''}`}
                    onClick={() => toggleStemFlag('pull', 'solo')}
                  >
                    S
                  </button>
                </div>
              </div>

              {/* Cutoff f Automation Lane */}
              <div className="track-header-row" style={{ flex: 0.135 }}>
                <div className="track-name-stack">
                  <span className="track-name">
                    Cutoff <span className="f-glyph">f</span>
                  </span>
                  <span className="track-sub">from camera speed</span>
                </div>
                <span className="read-badge">READ</span>
              </div>

              {/* Swell */}
              <div
                className={`track-header-row selectable ${selectedStem === 'swell' ? 'selected' : ''}`}
                style={{ flex: 0.145 }}
                onClick={() => setSelectedStem('swell')}
              >
                <span className="track-color-bar" style={{ background: STEM_COLORS.swell }} />
                <div className="track-name-stack">
                  <span className="track-name">{STEM_LABELS.swell.name}</span>
                  <span className="track-sub">{STEM_LABELS.swell.sub}</span>
                </div>
                <div className="mini-ms" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.swell.muted ? 'on-m' : ''}`}
                    onClick={() => toggleStemFlag('swell', 'muted')}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.swell.solo ? 'on-s' : ''}`}
                    onClick={() => toggleStemFlag('swell', 'solo')}
                  >
                    S
                  </button>
                </div>
              </div>

              {/* Reverb & Room */}
              <div
                className={`track-header-row selectable ${selectedStem === 'reverb' ? 'selected' : ''}`}
                style={{ flex: 0.145, borderBottom: 'none' }}
                onClick={() => setSelectedStem('reverb')}
              >
                <span className="track-color-bar" style={{ background: STEM_COLORS.reverb }} />
                <div className="track-name-stack">
                  <span className="track-name">Reverb &amp; Room</span>
                  <span className="track-sub">{project.audio.reverb.durationSec} s conv</span>
                </div>
                <div className="mini-ms" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.reverb.muted ? 'on-m' : ''}`}
                    onClick={() => toggleStemFlag('reverb', 'muted')}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`mini-ms-btn ${audioOverrides.stems.reverb.solo ? 'on-s' : ''}`}
                    onClick={() => toggleStemFlag('reverb', 'solo')}
                  >
                    S
                  </button>
                </div>
              </div>
            </div>

            {/* Right Multi-Track Canvas */}
            <div
              className="score-lanes-canvas-wrap"
              onMouseDown={handleScrub}
              onMouseMove={(e) => {
                if (e.buttons === 1) handleScrub(e);
              }}
            >
              <canvas ref={lanesCanvasRef} className="score-lanes-canvas" />
            </div>
          </div>

          {/* Right Column: Live Picture Monitor + Playhead Levels */}
          <div className="sound-right-col">
            <MovieMonitor project={project} currentTime={currentTime} overrides={overrides} />

            <div className="panel levels-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="micro-label">LEVELS AT THE PLAYHEAD</span>
                <span className="micro-label">DBFS · PEAK</span>
              </div>

              {([...STEM_IDS, 'master'] as Array<StemId | 'master'>).map((id) => {
                const db = meters[id];
                const label = id === 'master' ? 'Master' : STEM_LABELS[id].name;
                return (
                  <div
                    key={id}
                    className={`level-row ${id === 'master' ? 'master-row' : ''}`}
                  >
                    <span style={{ color: id === 'master' ? 'var(--ink)' : 'var(--ink-secondary)' }}>
                      {label}
                    </span>
                    <div className="h-meter-track">
                      <div
                        className="h-meter-fill"
                        style={{
                          width: meterPct(db),
                          background: STEM_COLORS[id],
                        }}
                      />
                    </div>
                    <span style={{ textAlign: 'right', color: 'var(--ink-dim)' }}>
                      {db <= -59.5 ? '-∞' : db.toFixed(1)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Dock: Smart Controls + Channel EQ */}
        <div className="panel score-bottom-dock">
          <div className="smart-controls-col">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="micro-label">
                SMART CONTROLS · {STEM_LABELS[selectedStem].name.toUpperCase()}
              </span>
              <span className="micro-label" style={{ color: 'var(--ink-faint)' }}>
                <span className="f-glyph">f</span> RIDES THE CAMERA · VALUES AT{' '}
                {formatSmpte(currentTime, project.timeline.fps)}
              </span>
            </div>

            <div className="smart-controls-body">
              <div className="smart-desc">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ink)', fontWeight: 500 }}>
                  <span
                    className="node-dot"
                    style={{ background: audioMode !== 'procedural' ? '#c8944a' : STEM_COLORS[selectedStem] }}
                  />
                  <span>
                    {audioMode !== 'procedural'
                      ? `External Track (${audioMode})`
                      : STEM_LABELS[selectedStem].name}
                  </span>
                </div>
                {audioMode !== 'procedural' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div className="tune-row" style={{ gridTemplateColumns: '56px 1fr 34px' }}>
                      <span>Fade In</span>
                      <input
                        type="range"
                        min={0}
                        max={6}
                        step={0.1}
                        value={externalControls.fadeInSec}
                        onChange={(e) =>
                          onChangeExternalControls({
                            ...externalControls,
                            fadeInSec: Number(e.target.value),
                          })
                        }
                      />
                      <span>{externalControls.fadeInSec.toFixed(1)}s</span>
                    </div>
                    <div className="tune-row" style={{ gridTemplateColumns: '56px 1fr 34px' }}>
                      <span>Fade Out</span>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={0.1}
                        value={externalControls.fadeOutSec}
                        onChange={(e) =>
                          onChangeExternalControls({
                            ...externalControls,
                            fadeOutSec: Number(e.target.value),
                          })
                        }
                      />
                      <span>{externalControls.fadeOutSec.toFixed(1)}s</span>
                    </div>
                    <div className="tune-row" style={{ gridTemplateColumns: '56px 1fr 34px' }}>
                      <span>Offset</span>
                      <input
                        type="range"
                        min={0}
                        max={120}
                        step={0.5}
                        value={externalControls.offsetSec}
                        onChange={(e) =>
                          onChangeExternalControls({
                            ...externalControls,
                            offsetSec: Number(e.target.value),
                          })
                        }
                      />
                      <span>{externalControls.offsetSec.toFixed(1)}s</span>
                    </div>
                    <select
                      className="project-picker"
                      aria-label="Fade Curve"
                      value={externalControls.fadeCurve}
                      onChange={(e) =>
                        onChangeExternalControls({
                          ...externalControls,
                          fadeCurve: e.target.value as FadeCurve,
                        })
                      }
                    >
                      <option value="equal-power">Curve: equal-power (sin/cos)</option>
                      <option value="s-curve">Curve: s-curve (raised cosine)</option>
                      <option value="exponential">Curve: exponential</option>
                      <option value="linear">Curve: linear</option>
                    </select>
                  </div>
                ) : (
                  <>
                    <p>
                      Procedural Web Audio stem coupled to <code>timeline.ts</code>. The filter
                      opens with camera velocity: fast attack (~0.33 s), smooth 2 s release.
                    </p>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-dim)' }}>
                      Source: projects/{project.id}/audio.ts
                    </div>
                  </>
                )}
              </div>

              <div className="knobs-row">
                <RotaryKnob
                  label="PITCH"
                  valueNorm={0.35}
                  readout={`A1 · ${project.audio.rootHz.toFixed(0)} Hz`}
                />
                <RotaryKnob
                  label="ENERGY"
                  valueNorm={audioAnalysis ? audioAnalysis.energyAt(currentTime) : 0.45}
                  readout={
                    audioAnalysis
                      ? `${Math.round(audioAnalysis.energyAt(currentTime) * 100)}%`
                      : '45%'
                  }
                  automated={Boolean(audioAnalysis)}
                />
                <RotaryKnob
                  label="KICK"
                  valueNorm={audioAnalysis ? audioAnalysis.kickAt(currentTime) : 0.4}
                  readout={
                    audioAnalysis
                      ? `${Math.round(audioAnalysis.kickAt(currentTime) * 100)}%`
                      : '40%'
                  }
                  automated={Boolean(audioAnalysis)}
                />
                <RotaryKnob
                  label="ARC"
                  valueNorm={audioAnalysis ? audioAnalysis.arcAt(currentTime) : 0.5}
                  readout={
                    audioAnalysis
                      ? `${Math.round(audioAnalysis.arcAt(currentTime) * 100)}%`
                      : '50%'
                  }
                  automated={Boolean(audioAnalysis)}
                />
                <RotaryKnob
                  label="CUTOFF"
                  valueNorm={speedNorm}
                  readout={`${Math.round(liveCutoffHz)} Hz`}
                  automated
                />
                <RotaryKnob
                  label="RESONANCE"
                  valueNorm={project.audio.pullResonanceQ / 6}
                  readout={`Q ${project.audio.pullResonanceQ.toFixed(1)}`}
                />
                <RotaryKnob
                  label="AIR"
                  valueNorm={speedNorm}
                  readout={`${Math.round(liveAirHz)} Hz`}
                  automated
                />
                <RotaryKnob
                  label="LEVEL"
                  valueNorm={clamp((audioOverrides.stems[selectedStem].gainDb + 36) / 42, 0, 1)}
                  readout={`${audioOverrides.stems[selectedStem].gainDb.toFixed(1)} dB`}
                  automated={selectedStem === 'pull'}
                />
              </div>
            </div>
          </div>

          <div className="eq-analyser-col">
            <span className="micro-label">CHANNEL EQ · ANALYSER</span>
            <div className="eq-canvas-wrap">
              <canvas ref={eqCanvasRef} className="eq-canvas" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
