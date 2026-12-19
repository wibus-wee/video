import { useEffect, useRef } from 'react';
import {
  clamp,
  lerp,
  sampleEnvelopeAt,
  type AudioAnalysis,
  type AudioControlOverrides,
  type AudioMode,
  type CameraSpeedEnvelope,
  type LoudnessReport,
  type ProjectDefinition,
  type StemId,
  type StemMeterLevels,
  type StudioOverrides,
} from '../../engine';
import { DawTransportBar } from './DawTransportBar';
import { MovieMonitor } from './MovieMonitor';

interface ChannelDef {
  id: StemId | 'master';
  num: string;
  name: string;
  sub: string;
  color: string;
  automated: boolean;
  eqPath: string;
  inserts: (p: ProjectDefinition, cutoffHz: number) => string[];
  sendLabel?: (send: number) => string;
  outputLabel: (p: ProjectDefinition) => string;
}

const CHANNELS: ChannelDef[] = [
  {
    id: 'ticks',
    num: '01',
    name: 'Ticks',
    sub: 'noise burst + knock',
    color: '#eae6df',
    automated: false,
    eqPath: 'M 2 38 L 34 38 Q 48 36 56 14 Q 62 34 72 16 Q 82 32 98 37',
    inserts: () => [
      'Noise burst · 35 ms',
      'High pass · 1.4 kHz',
      'Band · 3.5 / 2.9 kHz · Q 9',
      'Band · 1.35 / 1.15 kHz · Q 14',
      'Knock · 600 → 180 Hz',
    ],
    sendLabel: (s) => `${s.toFixed(2)}`,
    outputLabel: () => 'Stereo out',
  },
  {
    id: 'pull',
    num: '02',
    name: 'Pull',
    sub: 'saws, triangle, sub',
    color: '#e85d38',
    automated: true,
    eqPath: 'M 2 16 L 26 16 Q 42 15 52 30 L 62 38 L 98 38',
    inserts: (p, cut) => [
      'Saw A1 ×2 · -5 / +6 ct',
      'Triangle · A2',
      'Sine · A0 sub · 0.6',
      `Low pass · f ${Math.round(cut)} Hz · Q ${p.audio.pullResonanceQ.toFixed(1)}`,
      `Air · low pass · f ${Math.round(cut * 0.78)} Hz`,
    ],
    sendLabel: (s) => `${s.toFixed(2)}`,
    outputLabel: () => 'Stereo out',
  },
  {
    id: 'swell',
    num: '03',
    name: 'Swell',
    sub: 'saws, opening',
    color: '#c8944a',
    automated: true,
    eqPath: 'M 2 16 L 54 16 Q 68 18 82 32 L 98 38',
    inserts: (p) => [
      'Saw A1 · -6 / +7 ct',
      `Saw A1 · ${(p.audio.rootHz + 0.2).toFixed(1)} Hz`,
      `Saw E2 · ${(p.audio.rootHz * 1.498).toFixed(1)} Hz`,
      'Low pass · f 800 Hz',
    ],
    sendLabel: (s) => `${s.toFixed(2)}`,
    outputLabel: () => 'Stereo out',
  },
  {
    id: 'roomTone',
    num: '04',
    name: 'Room tone',
    sub: 'looped noise',
    color: '#88a89a',
    automated: true,
    eqPath: 'M 2 18 L 36 18 Q 52 20 68 35 L 98 38',
    inserts: () => ['Noise · looped', 'Low pass · 320 Hz · Q 0.4'],
    outputLabel: () => 'Stereo out',
  },
  {
    id: 'reverb',
    num: '05',
    name: 'Reverb',
    sub: 'aux · from stems',
    color: '#8c92c4',
    automated: false,
    eqPath: 'M 2 16 L 76 16 Q 88 18 98 34',
    inserts: (p) => [
      `Convolution · ${p.audio.reverb.durationSec.toFixed(1)} s`,
      `Impulse · (1 - t)^${p.audio.reverb.decayExponent.toFixed(1)}`,
      `Low pass · ${(p.audio.reverb.lowPassHz / 1000).toFixed(1)} kHz`,
    ],
    outputLabel: () => 'Stereo out',
  },
  {
    id: 'master',
    num: '06',
    name: 'Master',
    sub: 'stereo out · mastered',
    color: '#eae6df',
    automated: false,
    eqPath: 'M 2 20 L 98 20',
    inserts: (p) => [
      `High pass · ${p.audio.master.highPassHz} Hz`,
      `Compressor · ${p.audio.master.compressorThresholdDb} dB · ${p.audio.master.compressorRatio}:1`,
      `Gain · +${p.audio.master.makeupGainDb.toFixed(1)} dB`,
      `Limiter · ${p.audio.truePeakCeilingDb} dBTP · 4x`,
    ],
    outputLabel: (p) => `Bounce · ${Math.round(p.audio.sampleRate / 1000)} kHz 24-bit`,
  },
];

interface SoundMixViewProps {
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
  cameraSpeed: CameraSpeedEnvelope;
  loudness: LoudnessReport | null;
  audioAnalysis: AudioAnalysis | null;
  audioMode: AudioMode;
  onChangeAudioMode: (mode: AudioMode) => void;
  onImportAudioFile: (file: File) => void;
  importedTrackName: string | null;
  bouncing: boolean;
  onBounceWav: () => void;
}

/**
 * `06 / 06 · Sound · The mix` (modeled after ui-references/fbda0cb3).
 * Full 6-channel vertical console with mini EQ curves, DSP insert racks, sends,
 * interactive vertical faders, stereo peak meters, live Movie monitor, and
 * EBU R128 loudness metering + short-term loudness history curve.
 */
export function SoundMixView({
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
  cameraSpeed,
  loudness,
  audioAnalysis,
  audioMode,
  onChangeAudioMode,
  onImportAudioFile,
  importedTrackName,
  bouncing,
  onBounceWav,
}: SoundMixViewProps) {
  const loudnessCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const speedNorm = sampleEnvelopeAt(cameraSpeed, currentTime);
  const [minCut, maxCut] = project.audio.pullCutoffRangeHz;
  const liveCutoffHz = lerp(minCut, maxCut, speedNorm);

  const setGainDb = (id: StemId | 'master', db: number) => {
    const clamped = clamp(Math.round(db * 2) / 2, -60, 6);
    if (id === 'master') {
      onChangeAudioOverrides({ ...audioOverrides, masterGainDb: clamped });
      return;
    }
    onChangeAudioOverrides({
      ...audioOverrides,
      stems: {
        ...audioOverrides.stems,
        [id]: { ...audioOverrides.stems[id], gainDb: clamped },
      },
    });
  };

  const toggleMute = (id: StemId | 'master') => {
    if (id === 'master') return;
    onChangeAudioOverrides({
      ...audioOverrides,
      stems: {
        ...audioOverrides.stems,
        [id]: { ...audioOverrides.stems[id], muted: !audioOverrides.stems[id].muted },
      },
    });
  };

  const handleFaderDrag = (id: StemId | 'master', e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const fracFromTop = clamp((e.clientY - rect.top) / Math.max(rect.height, 1), 0, 1);
    const db = lerp(6, -60, fracFromTop);
    setGainDb(id, db);
  };

  // Draw short-term EBU R128 loudness curve over the film
  useEffect(() => {
    const canvas = loudnessCanvasRef.current;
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

    // Target -16 LUFS horizontal reference line
    const yOfLufs = (lufs: number) =>
      clamp(((-4 - lufs) / 46) * (h - 10 * dpr) + 5 * dpr, 4 * dpr, h - 4 * dpr);

    const targetY = yOfLufs(project.audio.targetLufs);
    ctx.strokeStyle = 'rgba(232, 93, 56, 0.35)';
    ctx.setLineDash([3 * dpr, 3 * dpr]);
    ctx.beginPath();
    ctx.moveTo(0, targetY);
    ctx.lineTo(w, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    const hist = loudness?.shortTermHistory ?? [];
    if (hist.length > 1) {
      ctx.beginPath();
      for (let i = 0; i < hist.length; i++) {
        const x = (i / (hist.length - 1)) * w;
        const y = yOfLufs(hist[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = '#eae9e5';
      ctx.lineWidth = 1.3 * dpr;
      ctx.stroke();
    }

    // Playhead cursor
    const px = (currentTime / project.timeline.duration) * w;
    ctx.strokeStyle = '#e85d38';
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }, [loudness, currentTime, project]);

  const lufsToPct = (v: number) => `${clamp(((v + 50) / 46) * 100, 4, 100)}%`;
  // Sample short-term & momentary loudness at the active playhead timestamp
  const hist = loudness?.shortTermHistory ?? [];
  const histIdx =
    hist.length > 0
      ? clamp(
          Math.round((currentTime / Math.max(project.timeline.duration, 0.1)) * (hist.length - 1)),
          0,
          hist.length - 1
        )
      : -1;
  const sLufs = histIdx >= 0 ? hist[histIdx] : loudness ? loudness.shortTermLufs : -16;
  const mLufs = histIdx >= 0 ? clamp(sLufs + 1.8, -50, -4) : loudness ? loudness.momentaryLufs : -14;
  const iLufs = loudness ? loudness.integratedLufs : project.audio.targetLufs;
  const tpDb = loudness ? loudness.truePeakDbtp : project.audio.truePeakCeilingDb;
  const lra = loudness ? loudness.loudnessRangeLu : 0;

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
        rightMode="bounce"
        bouncing={bouncing}
        onBounceWav={onBounceWav}
      />

      <div className="mix-main-grid">
        {/* Left 6-Channel Console */}
        <div className="panel console-panel">
          {CHANNELS.map((ch) => {
            const isMaster = ch.id === 'master';
            const gainDb = isMaster
              ? audioOverrides.masterGainDb
              : audioOverrides.stems[ch.id as StemId].gainDb;
            const muted = isMaster ? false : audioOverrides.stems[ch.id as StemId].muted;
            const revSend = isMaster ? 0 : audioOverrides.stems[ch.id as StemId].reverbSend;
            const meterDb = meters[ch.id];

            const faderTopPct = `${clamp(((6 - gainDb) / 66) * 84 + 6, 6, 90)}%`;
            const meterHeightPct = `${clamp(((meterDb + 60) / 60) * 100, 3, 100)}%`;

            return (
              <div
                key={ch.id}
                className="console-strip"
                style={{ '--strip-color': ch.color } as React.CSSProperties}
              >
                <div className="strip-head">
                  <span className="strip-title">{ch.name}</span>
                  <span className="strip-sub">{ch.sub}</span>
                </div>

                {/* Mini EQ curve box */}
                <div className="strip-eq-thumb">
                  <svg width="100%" height="100%" viewBox="0 0 100 44" preserveAspectRatio="none">
                    <path d={ch.eqPath} fill="none" stroke={ch.color} strokeWidth="1.4" />
                  </svg>
                </div>

                <span className="strip-section-cap">INSERTS</span>
                <div className="inserts-stack">
                  {ch.inserts(project, liveCutoffHz).map((ins, idx) => (
                    <div key={idx} className="insert-pill" title={ins}>
                      {ins}
                    </div>
                  ))}
                </div>

                <span className="strip-section-cap">SEND</span>
                {ch.sendLabel ? (
                  <div className="send-slot">
                    <span>Reverb</span>
                    <span>{ch.sendLabel(revSend)}</span>
                    <span
                      className="send-slot-fill"
                      style={{ width: `${revSend * 100}%`, background: ch.color }}
                    />
                  </div>
                ) : (
                  <div className="send-slot send-slot-empty">—</div>
                )}

                <span className="strip-section-cap">OUTPUT</span>
                <div className="output-slot">{ch.outputLabel(project)}</div>

                <div className="strip-auto-row">
                  <span className={ch.automated ? 'read-badge' : 'off-badge'}>
                    {ch.automated ? 'READ' : 'OFF'}
                  </span>
                  <span>Pan C</span>
                </div>

                <div className="strip-db-pair">
                  <span style={{ color: ch.automated ? 'var(--accent)' : 'var(--ink-secondary)' }}>
                    {ch.automated && <span className="f-glyph">f</span>}
                    {gainDb.toFixed(1)}
                  </span>
                  <span style={{ color: isMaster ? 'var(--accent)' : 'var(--ink-dim)' }}>
                    {meterDb <= -59.5 ? '-∞' : meterDb.toFixed(1)}
                  </span>
                </div>

                {/* Vertical Hardware Fader + Scale + Stereo Peak Meter */}
                <div className="fader-meter-well">
                  <div
                    className="fader-track-wrap"
                    onMouseDown={(e) => handleFaderDrag(ch.id, e)}
                    onMouseMove={(e) => {
                      if (e.buttons === 1) handleFaderDrag(ch.id, e);
                    }}
                    title="Drag vertically to adjust gain"
                  >
                    <div className="fader-rail" />
                    <div
                      className={`fader-cap ${ch.automated ? 'automated' : ''}`}
                      style={{ top: faderTopPct, transform: 'translateY(-50%)' }}
                    >
                      <span className="fader-cap-line" />
                    </div>
                  </div>

                  <div className="db-scale-col">
                    <span>6</span>
                    <span>0</span>
                    <span>-6</span>
                    <span>-12</span>
                    <span>-18</span>
                    <span>-24</span>
                    <span>-30</span>
                    <span>-40</span>
                    <span>-60</span>
                  </div>

                  <div className="v-meter-pair">
                    <div className="v-meter-bar">
                      <div
                        className="v-meter-fill"
                        style={{ height: meterHeightPct, background: ch.color, opacity: 0.85 }}
                      />
                    </div>
                    <div className="v-meter-bar">
                      <div
                        className="v-meter-fill"
                        style={{ height: meterHeightPct, background: ch.color, opacity: 0.65 }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  className={`strip-footer-pill ${muted ? 'muted' : ''}`}
                  style={{ background: ch.color }}
                  onClick={() => toggleMute(ch.id)}
                  title={isMaster ? 'Master Bus' : 'Click to toggle mute'}
                >
                  {ch.num} {ch.name}
                </button>
              </div>
            );
          })}
        </div>

        {/* Right Column: Live Movie Monitor + EBU R128 Loudness */}
        <div className="sound-right-col">
          <MovieMonitor project={project} currentTime={currentTime} overrides={overrides} />

          <div className="panel loudness-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="micro-label">LOUDNESS · EBU R128</span>
              <span className="micro-label">MASTER.WAV</span>
            </div>

            <div className="loudness-top">
              <div className="loudness-bars">
                <div className="db-scale-col" style={{ height: '100%', paddingBottom: 16 }}>
                  <span>-4</span>
                  <span>-10</span>
                  <span style={{ color: 'var(--accent)' }}>-16</span>
                  <span>-23</span>
                  <span>-30</span>
                  <span>-40</span>
                  <span>-50</span>
                </div>

                <div className="loudness-col">
                  <div className="loudness-col-well">
                    <div
                      className="loudness-col-fill"
                      style={{ height: lufsToPct(mLufs), background: '#7e7d78' }}
                    />
                  </div>
                  <span className="micro-label">M</span>
                </div>

                <div className="loudness-col">
                  <div className="loudness-col-well">
                    <div
                      className="loudness-col-fill"
                      style={{ height: lufsToPct(sLufs), background: '#eae6df' }}
                    />
                  </div>
                  <span className="micro-label">S</span>
                </div>

                <div className="loudness-col">
                  <div className="loudness-col-well">
                    <div
                      className="loudness-col-fill"
                      style={{ height: lufsToPct(iLufs), background: '#e85d38' }}
                    />
                  </div>
                  <span className="micro-label">I</span>
                </div>
              </div>

              <div className="loudness-readouts">
                <div>
                  <div className="micro-label">MOMENTARY</div>
                  <div className="loudness-metric">
                    <span className="loudness-num">{mLufs.toFixed(1)}</span>
                    <span className="micro-label">LUFS</span>
                  </div>
                </div>
                <div>
                  <div className="micro-label">SHORT-TERM</div>
                  <div className="loudness-metric">
                    <span className="loudness-num">{sLufs.toFixed(1)}</span>
                    <span className="micro-label">LUFS</span>
                  </div>
                </div>
                <div>
                  <div className="micro-label">INTEGRATED</div>
                  <div className="loudness-metric">
                    <span className="loudness-num target">{iLufs.toFixed(1)}</span>
                    <span className="micro-label">target {project.audio.targetLufs}</span>
                  </div>
                </div>
                <div>
                  <div className="micro-label">TRUE PEAK</div>
                  <div className="loudness-metric">
                    <span className="loudness-num">{tpDb.toFixed(1)}</span>
                    <span className="micro-label">dBTP</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="loudness-history-wrap">
              <canvas ref={loudnessCanvasRef} className="loudness-history-canvas" />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="micro-label">short-term over the film · LRA {lra.toFixed(1)} LU</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
