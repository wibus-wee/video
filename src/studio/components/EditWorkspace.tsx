import { useEffect, useRef, useState } from 'react';
import { getProjectManifest } from '../../../projects';
import {
  clamp,
  focalLengthToFovDeg,
  formatBarBeat,
  formatSmpte,
  MotionOverlays,
  resolveSceneAt,
  StageRenderer,
  type AudioAnalysis,
  type AudioMode,
  type BackdropKind,
  type BackdropState,
  type CameraSpeedEnvelope,
  type LayerVisibility,
  type LoudnessReport,
  type ProjectDefinition,
  type ShotState,
  type StudioOverrides,
} from '../../engine';
import type { ExternalClipUiControls } from './SoundScoreView';

type InspectorTarget = 'backdrop' | 'window' | 'titles' | 'cursors' | 'audio';

interface EditWorkspaceProps {
  project: ProjectDefinition;
  currentTime: number;
  playing: boolean;
  onSeek: (t: number) => void;
  onTogglePlay: () => void;
  onStepFrame: (delta: number) => void;
  overrides: StudioOverrides;
  onChangeOverrides: (next: StudioOverrides) => void;
  backdropOverride: Partial<BackdropState> | null;
  onChangeBackdropOverride: (next: Partial<BackdropState> | null) => void;
  layerVisibility: LayerVisibility;
  onChangeLayerVisibility: (next: LayerVisibility) => void;
  audioAnalysis: AudioAnalysis | null;
  waveformPeaks: Float32Array | null;
  cameraSpeed: CameraSpeedEnvelope;
  loudness: LoudnessReport | null;
  audioMode: AudioMode;
  onChangeAudioMode: (m: AudioMode) => void;
  onImportAudioFile: (file: File) => void;
  importedTrackName: string | null;
  externalControls: ExternalClipUiControls;
  onChangeExternalControls: (next: ExternalClipUiControls) => void;
  loopRange: [number, number] | null;
  onChangeLoopRange: (range: [number, number] | null) => void;
}

/**
 * After Effects / DaVinci Resolve-grade primary Compositing & Editing Workspace (`01 Edit`).
 * Unifies:
 * - Left: Layer Stack Outliner (with live visibility toggles) & Scene List
 * - Center: True 16:9 Composition Monitor (WebGL HDR + Kinetic Overlays + Safe Margins) & NLE Transport
 * - Right: Context-sensitive Inspector adapting to selected layer + "Copy TS Config"
 * - Bottom: Full-width zoomable Multi-Track Timeline (Music Waveform + MIR Beat Snap + Scene/Title/Cursor Clips) & Graph Editor
 */
export function EditWorkspace({
  project,
  currentTime,
  playing,
  onSeek,
  onTogglePlay,
  onStepFrame,
  overrides,
  onChangeOverrides,
  backdropOverride,
  onChangeBackdropOverride,
  layerVisibility,
  onChangeLayerVisibility,
  audioAnalysis,
  waveformPeaks,
  cameraSpeed,
  loudness,
  audioMode,
  onChangeAudioMode,
  onImportAudioFile,
  importedTrackName,
  externalControls,
  onChangeExternalControls,
  loopRange,
  onChangeLoopRange,
}: EditWorkspaceProps) {
  const [selectedTarget, setSelectedTarget] = useState<InspectorTarget>('backdrop');
  const [showSafeGrid, setShowSafeGrid] = useState<boolean>(false);
  const [timelineMode, setTimelineMode] = useState<'tracks' | 'graph'>('tracks');
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [snapToBeats, setSnapToBeats] = useState<boolean>(true);
  const [copiedNotice, setCopiedNotice] = useState<boolean>(false);

  const compFrameRef = useRef<HTMLDivElement | null>(null);
  const compCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<StageRenderer | null>(null);
  const timelineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sceneState = resolveSceneAt(project.timeline, currentTime);
  const effectiveBackdrop: BackdropState = backdropOverride
    ? { ...sceneState.backdrop, ...backdropOverride }
    : sceneState.backdrop;
  const currentShot: ShotState = project.timeline.shotAt(currentTime, audioAnalysis);
  const totalFrames = Math.ceil(project.timeline.duration * project.timeline.fps);
  const frameNumber = Math.min(totalFrames, Math.floor(currentTime * project.timeline.fps));

  // Mount WebGL StageRenderer inside the 16:9 composition monitor
  useEffect(() => {
    const canvas = compCanvasRef.current;
    const frame = compFrameRef.current;
    if (!canvas || !frame) return;

    const rect = frame.getBoundingClientRect();
    const renderer = new StageRenderer(
      canvas,
      project,
      Math.max(1, rect.width),
      Math.max(1, rect.height)
    );
    rendererRef.current = renderer;

    void renderer.loadCapturedFrames(getProjectManifest(project.id)).then(() => {
      renderer.renderAt(currentTime, {
        viewportMode: 'film',
        inspectMode: 'final',
        overrides,
        audioAnalysis,
        layerVisibility,
        backdropOverride,
      });
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        renderer.resize(entry.contentRect.width, entry.contentRect.height);
        renderer.renderAt(currentTime, {
          viewportMode: 'film',
          inspectMode: 'final',
          overrides,
          audioAnalysis,
          layerVisibility,
          backdropOverride,
        });
      }
    });
    ro.observe(frame);

    return () => {
      ro.disconnect();
      renderer.dispose();
      rendererRef.current = null;
    };
    // Rebuild WebGL renderer only when project changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  // Render live frame whenever time, overrides, backdrop, or layer visibility changes
  useEffect(() => {
    rendererRef.current?.renderAt(currentTime, {
      viewportMode: 'film',
      inspectMode: 'final',
      overrides,
      audioAnalysis,
      layerVisibility,
      backdropOverride,
    });
  }, [currentTime, overrides, audioAnalysis, layerVisibility, backdropOverride]);

  // Draw bottom full-width Multi-Track Timeline OR Speed/Emotion Graph Editor
  useEffect(() => {
    const canvas = timelineCanvasRef.current;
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

    // Loop IN/OUT shaded range
    if (loopRange) {
      const lx0 = xOf(loopRange[0]);
      const lx1 = xOf(loopRange[1]);
      ctx.fillStyle = 'rgba(232, 93, 56, 0.08)';
      ctx.fillRect(lx0, 0, Math.max(2, lx1 - lx0), h);
      ctx.fillStyle = '#e85d38';
      ctx.fillRect(lx0, 0, Math.max(2, lx1 - lx0), 2.5 * dpr);
    }

    // Background vertical MIR beat / BPM grid lines
    const beatsToDraw =
      audioMode !== 'procedural' && audioAnalysis && audioAnalysis.beats.length > 0
        ? audioAnalysis.beats.map((b) => b.time)
        : Array.from(
            { length: Math.ceil(dur * (project.timeline.bpm / 60)) + 1 },
            (_, i) => i * (60 / Math.max(project.timeline.bpm, 1))
          );

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    for (const bt of beatsToDraw) {
      const bx = xOf(bt);
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, h);
      ctx.stroke();
    }

    ctx.font = `${9.5 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;

    if (timelineMode === 'graph') {
      // ── AE-style Graph Editor: Camera Speed + Emotional Arc + Kick Energy ──
      const padTop = 22 * dpr;
      const padBot = 14 * dpr;
      const plotH = Math.max(10, h - padTop - padBot);

      // Horizontal 25/50/75% guides
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      for (let g = 0; g <= 4; g++) {
        const gy = padTop + (plotH * g) / 4;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      const plotCurve = (arr: Float32Array, color: string, widthPx: number, fillAlpha = 0) => {
        if (arr.length < 2) return;
        ctx.beginPath();
        for (let i = 0; i < arr.length; i++) {
          const x = (i / (arr.length - 1)) * w;
          const y = padTop + (1 - clamp(arr[i], 0, 1)) * plotH;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = widthPx * dpr;
        ctx.stroke();

        if (fillAlpha > 0) {
          ctx.lineTo(w, padTop + plotH);
          ctx.lineTo(0, padTop + plotH);
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.globalAlpha = fillAlpha;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      };

      if (audioAnalysis) {
        plotCurve(audioAnalysis.lowEnergy, '#63b3ed', 1.1, 0.08);
        plotCurve(audioAnalysis.emotionalArc, '#c8944a', 1.7, 0.1);
      }
      plotCurve(cameraSpeed.smoothedNormalized, '#e85d38', 1.8, 0.08);

      // Legend in top-left of graph
      ctx.fillStyle = '#e85d38';
      ctx.fillText('● Camera Speed', 10 * dpr, 13 * dpr);
      ctx.fillStyle = '#c8944a';
      ctx.fillText('● Emotional Arc (MIR)', 118 * dpr, 13 * dpr);
      ctx.fillStyle = '#63b3ed';
      ctx.fillText('● Kick / Low Energy', 260 * dpr, 13 * dpr);
    } else {
      // ── 6-Row Multi-Track Clip Arrangement ──
      const rows = 6;
      const rowH = h / rows;

      // Horizontal dividers
      ctx.strokeStyle = 'rgba(255,255,255,0.055)';
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * rowH);
        ctx.lineTo(w, r * rowH);
        ctx.stroke();
      }

      // Row 0: Ruler & Section Markers
      const stepSec = timelineZoom >= 2.5 ? 1 : 2;
      ctx.fillStyle = '#666561';
      for (let t = 0; t <= dur; t += stepSec) {
        ctx.fillText(`${t}s`, xOf(t) + 3 * dpr, rowH * 0.48);
      }
      for (const m of project.timeline.markers) {
        const mx = xOf(m.time);
        ctx.fillStyle = 'rgba(234,233,229,0.8)';
        ctx.fillRect(mx, rowH * 0.58, 1.5 * dpr, rowH * 0.36);
        ctx.fillStyle = '#9a9995';
        ctx.fillText(m.label, mx + 5 * dpr, rowH * 0.86);
      }

      const drawClip = (
        rowIdx: number,
        startSec: number,
        endSec: number,
        color: string,
        label: string
      ) => {
        const x0 = xOf(startSec) + 1 * dpr;
        const x1 = xOf(endSec) - 1 * dpr;
        const y0 = rowIdx * rowH + 3 * dpr;
        const ch = rowH - 6 * dpr;
        const cw = Math.max(8 * dpr, x1 - x0);

        ctx.fillStyle = `${color}24`;
        ctx.strokeStyle = `${color}88`;
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath();
        ctx.roundRect(x0, y0, cw, ch, 4 * dpr);
        ctx.fill();
        ctx.stroke();

        // Colored left accent tab
        ctx.fillStyle = color;
        ctx.fillRect(x0, y0 + 2 * dpr, 2.5 * dpr, ch - 4 * dpr);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x0 + 5 * dpr, y0, Math.max(0, cw - 8 * dpr), ch);
        ctx.clip();
        ctx.fillStyle = '#eae9e5';
        ctx.fillText(label, x0 + 7 * dpr, y0 + ch * 0.68);
        ctx.restore();
      };

      // Row 1: Kinetic Titles
      for (const title of project.timeline.titles ?? []) {
        const label = title.afterBadgeText
          ? `${title.text} ${title.afterBadgeText}`
          : title.text;
        drawClip(1, title.startSec, title.endSec, '#c8944a', label);
      }

      // Row 2: Choreographed Pointers / Cursors
      for (const cur of project.timeline.cursors ?? []) {
        drawClip(2, cur.startSec, cur.endSec, '#63b3ed', cur.label ?? 'Pointer');
      }

      // Row 3: 3D UI Window / Camera Shot
      drawClip(
        3,
        0,
        dur,
        '#eae6df',
        project.windowShader.transparent
          ? `Glass UI · ${project.windowShader.sizePt.x}×${project.windowShader.sizePt.y}`
          : `3D Window · shotAt(t)`
      );

      // Row 4: Scenes / Backdrops (+ transition diamonds)
      const scenes = project.timeline.scenes ?? [
        {
          id: 'default-desk',
          label: 'Dark Desk Stage',
          startSec: 0,
          endSec: dur,
          color: '#8c92c4',
          backdrop: effectiveBackdrop,
        },
      ];
      for (const sc of scenes) {
        drawClip(4, sc.startSec, sc.endSec, sc.color, `${sc.label} (${sc.backdrop.kind})`);
        if (sc.transitionIn && sc.transitionIn !== 'cut' && sc.startSec > 0) {
          const tx = xOf(sc.startSec);
          const ty = 4 * rowH + rowH * 0.5;
          ctx.fillStyle = '#eae9e5';
          ctx.beginPath();
          ctx.moveTo(tx, ty - 4 * dpr);
          ctx.lineTo(tx + 4 * dpr, ty);
          ctx.lineTo(tx, ty + 4 * dpr);
          ctx.lineTo(tx - 4 * dpr, ty);
          ctx.closePath();
          ctx.fill();
        }
      }

      // Row 5: ♪ Music Track (waveform + MIR beat ticks + fade bevels)
      const mY0 = 5 * rowH + 3 * dpr;
      const mH = rowH - 6 * dpr;
      const mMid = mY0 + mH * 0.5;
      ctx.fillStyle = 'rgba(232, 93, 56, 0.1)';
      ctx.strokeStyle = 'rgba(232, 93, 56, 0.42)';
      ctx.beginPath();
      ctx.roundRect(1 * dpr, mY0, w - 2 * dpr, mH, 4 * dpr);
      ctx.fill();
      ctx.stroke();

      if (waveformPeaks) {
        ctx.fillStyle = 'rgba(232, 93, 56, 0.65)';
        const bw = w / waveformPeaks.length;
        for (let i = 0; i < waveformPeaks.length; i++) {
          const amp = Math.max(1 * dpr, waveformPeaks[i] * (mH * 0.42));
          ctx.fillRect(i * bw, mMid - amp, Math.max(1, bw - 0.6), amp * 2);
        }
      }

      // Fade-in / Fade-out bevel curves drawn on music clip when external/hybrid
      if (audioMode !== 'procedural') {
        const fiX = xOf(externalControls.fadeInSec);
        const foX = xOf(Math.max(0, dur - externalControls.fadeOutSec));
        ctx.strokeStyle = 'rgba(234, 233, 229, 0.65)';
        ctx.lineWidth = 1.2 * dpr;
        if (fiX > 4) {
          ctx.beginPath();
          ctx.moveTo(1 * dpr, mY0 + mH);
          ctx.quadraticCurveTo(fiX * 0.35, mY0, fiX, mY0);
          ctx.stroke();
        }
        if (foX < w - 4) {
          ctx.beginPath();
          ctx.moveTo(foX, mY0);
          ctx.quadraticCurveTo(foX + (w - foX) * 0.65, mY0, w - 1 * dpr, mY0 + mH);
          ctx.stroke();
        }
      }
    }

    // Glowing vermilion playhead across full timeline height
    const px = xOf(currentTime);
    ctx.strokeStyle = '#e85d38';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
    ctx.fillStyle = '#e85d38';
    ctx.beginPath();
    ctx.moveTo(px - 4.5 * dpr, 0);
    ctx.lineTo(px + 4.5 * dpr, 0);
    ctx.lineTo(px, 6.5 * dpr);
    ctx.closePath();
    ctx.fill();
  }, [
    project,
    currentTime,
    timelineMode,
    timelineZoom,
    waveformPeaks,
    audioAnalysis,
    audioMode,
    cameraSpeed,
    effectiveBackdrop,
    externalControls,
    loopRange,
  ]);

  const handleTimelineScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    let targetT = frac * project.timeline.duration;

    // Optional magnetic beat snap within 45 ms
    if (snapToBeats && audioAnalysis && audioAnalysis.beats.length > 0) {
      let nearest = targetT;
      let bestDist = 0.045;
      for (const b of audioAnalysis.beats) {
        const d = Math.abs(b.time - targetT);
        if (d < bestDist) {
          bestDist = d;
          nearest = b.time;
        }
      }
      targetT = nearest;
    }
    onSeek(targetT);
  };

  const handleCopySnippet = async () => {
    const snippet = JSON.stringify(
      {
        backdrop: effectiveBackdrop,
        film: {
          exposure: Number(overrides.exposure.toFixed(2)),
          bloom: Number(overrides.bloom.toFixed(2)),
          vignette: Number(overrides.vignette.toFixed(2)),
          grain: Number(overrides.grain.toFixed(2)),
        },
        subpixelEnabled: overrides.subpixelEnabled,
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 1600);
    } catch {
      // Clipboard unavailable in headless environments
    }
  };

  const toggleVis = (key: keyof LayerVisibility) => {
    onChangeLayerVisibility({ ...layerVisibility, [key]: !layerVisibility[key] });
  };

  const displayBpm =
    audioMode !== 'procedural' && audioAnalysis ? audioAnalysis.estimatedBpm : project.timeline.bpm;

  return (
    <main className="edit-shell">
      {/* Hidden audio file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportAudioFile(f);
          e.target.value = '';
        }}
      />

      {/* ── Top 3-Pane After Effects / DaVinci Compositing Deck ── */}
      <div className="edit-top-deck">
        {/* Left: Layer Stack Outliner & Scenes */}
        <aside className="panel outliner-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="micro-label">LAYERS</span>
            <span className="micro-label" style={{ color: 'var(--ink-faint)' }}>
              STACK
            </span>
          </div>

          <div className="layer-list">
            {(
              [
                ['titles', 'Kinetic Titles', `${project.timeline.titles?.length ?? 0}`],
                ['cursors', 'Pointers', `${project.timeline.cursors?.length ?? 0}`],
                ['window', '3D UI Window', project.windowShader.transparent ? 'Glass' : 'Retina'],
                ['backdrop', 'Backdrop', effectiveBackdrop.kind],
              ] as Array<[keyof LayerVisibility, string, string]>
            ).map(([key, label, badge]) => (
              <div
                key={key}
                className={`layer-row ${selectedTarget === key ? 'selected' : ''}`}
                onClick={() => setSelectedTarget(key)}
              >
                <button
                  type="button"
                  className={`layer-eye-btn ${layerVisibility[key] ? '' : 'hidden-layer'}`}
                  title={layerVisibility[key] ? 'Hide layer' : 'Show layer'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleVis(key);
                  }}
                >
                  {layerVisibility[key] ? '◉' : '○'}
                </button>
                <span className="layer-row-name">{label}</span>
                <span className="layer-row-tag">{badge}</span>
              </div>
            ))}

            <div
              className={`layer-row ${selectedTarget === 'audio' ? 'selected' : ''}`}
              onClick={() => setSelectedTarget('audio')}
            >
              <span className="layer-eye-btn" style={{ color: 'var(--accent)' }}>
                ♪
              </span>
              <span className="layer-row-name">
                {importedTrackName ? importedTrackName : 'Music Track'}
              </span>
              <span className="layer-row-tag">{audioMode}</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 6,
              paddingTop: 10,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <span className="micro-label">SCENES</span>
            <span className="micro-label" style={{ color: 'var(--ink-faint)' }}>
              {project.timeline.scenes?.length ?? 1}
            </span>
          </div>

          <div className="layer-list">
            {(project.timeline.scenes ?? []).length > 0 ? (
              project.timeline.scenes!.map((sc) => {
                const isActive = sceneState.active?.id === sc.id;
                return (
                  <div
                    key={sc.id}
                    className={`scene-list-item ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      onSeek(sc.startSec + 0.35);
                      setSelectedTarget('backdrop');
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span className="node-dot" style={{ background: sc.color }} />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {sc.label}
                      </span>
                    </span>
                    <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--ink-dim)' }}>
                      {sc.startSec}s
                    </span>
                  </div>
                );
              })
            ) : (
              project.timeline.markers.map((m) => (
                <div
                  key={m.id}
                  className="scene-list-item"
                  onClick={() => onSeek(m.time)}
                >
                  <span>{m.label}</span>
                  <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5, color: 'var(--ink-dim)' }}>
                    {m.time}s
                  </span>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Center: 16:9 Composition Monitor + NLE Transport */}
        <section className="panel comp-panel">
          <div className="comp-stage-well">
            <div className="comp-frame-16x9" ref={compFrameRef}>
              <canvas ref={compCanvasRef} />
              <MotionOverlays
                project={project}
                currentTime={currentTime}
                shot={currentShot}
                audioAnalysis={audioAnalysis}
                layerVisibility={layerVisibility}
              />

              {/* AE Action / Title Safe Margins + Rule of Thirds */}
              {showSafeGrid && (
                <svg
                  className="safe-margins-overlay"
                  viewBox="0 0 1600 900"
                  preserveAspectRatio="none"
                >
                  <rect
                    x="80"
                    y="45"
                    width="1440"
                    height="810"
                    fill="none"
                    stroke="rgba(255,255,255,0.22)"
                    strokeDasharray="6 6"
                    strokeWidth="1.2"
                  />
                  <rect
                    x="160"
                    y="90"
                    width="1280"
                    height="720"
                    fill="none"
                    stroke="rgba(232,93,56,0.35)"
                    strokeWidth="1.2"
                  />
                  <line x1="533" y1="0" x2="533" y2="900" stroke="rgba(255,255,255,0.1)" />
                  <line x1="1066" y1="0" x2="1066" y2="900" stroke="rgba(255,255,255,0.1)" />
                  <line x1="0" y1="300" x2="1600" y2="300" stroke="rgba(255,255,255,0.1)" />
                  <line x1="0" y1="600" x2="1600" y2="600" stroke="rgba(255,255,255,0.1)" />
                  <line x1="788" y1="450" x2="812" y2="450" stroke="rgba(255,255,255,0.4)" />
                  <line x1="800" y1="438" x2="800" y2="462" stroke="rgba(255,255,255,0.4)" />
                </svg>
              )}
            </div>
          </div>

          <div className="comp-transport-bar">
            <div className="transport-buttons">
              <button type="button" className="t-btn" title="Start" onClick={() => onSeek(0)}>
                ⏮
              </button>
              <button
                type="button"
                className="t-btn"
                title="Previous frame (←)"
                onClick={() => onStepFrame(-1)}
              >
                ◀
              </button>
              <button
                type="button"
                className={`t-btn ${playing ? 'play-active' : ''}`}
                title="Play / Pause (Space)"
                onClick={onTogglePlay}
              >
                {playing ? '❚❚' : '▶'}
              </button>
              <button
                type="button"
                className="t-btn"
                title="Next frame (→)"
                onClick={() => onStepFrame(1)}
              >
                ▶|
              </button>
              <button
                type="button"
                className={`micro-btn ${loopRange ? 'active' : ''}`}
                title="Toggle 4s Loop around playhead"
                onClick={() => {
                  if (loopRange) {
                    onChangeLoopRange(null);
                  } else {
                    const start = clamp(currentTime - 1, 0, project.timeline.duration - 2);
                    const end = clamp(start + 4, start + 1, project.timeline.duration);
                    onChangeLoopRange([start, end]);
                  }
                }}
              >
                {loopRange ? `Loop ${loopRange[0].toFixed(0)}–${loopRange[1].toFixed(0)}s` : 'Loop'}
              </button>
            </div>

            <div className="comp-transport-mid">
              <span style={{ color: 'var(--accent)' }}>
                {formatSmpte(currentTime, project.timeline.fps)}
              </span>
              <span>
                F{String(frameNumber).padStart(3, '0')} / {totalFrames}
              </span>
              <span>{formatBarBeat(currentTime, displayBpm)}</span>
              <span>{displayBpm} BPM</span>
            </div>

            <div className="transport-buttons">
              <button
                type="button"
                className={`micro-btn ${showSafeGrid ? 'active' : ''}`}
                onClick={() => setShowSafeGrid((v) => !v)}
              >
                Safe Grid
              </button>
              <button
                type="button"
                className={`micro-btn ${importedTrackName ? 'active' : ''}`}
                onClick={() => fileInputRef.current?.click()}
              >
                {importedTrackName ? '♪ Loaded' : '+ Music'}
              </button>
            </div>
          </div>
        </section>

        {/* Right: Context-Sensitive Inspector */}
        <aside className="panel inspector-panel">
          <div className="inspector-header">
            <span className="micro-label">INSPECTOR · {selectedTarget.toUpperCase()}</span>
            {backdropOverride && selectedTarget === 'backdrop' && (
              <button
                type="button"
                className="micro-btn"
                onClick={() => onChangeBackdropOverride(null)}
              >
                Reset
              </button>
            )}
          </div>

          {selectedTarget === 'backdrop' && (
            <div className="inspector-group">
              <div className="inspector-group-title">Procedural Backdrop Shader</div>
              <select
                className="project-picker"
                value={effectiveBackdrop.kind}
                onChange={(e) =>
                  onChangeBackdropOverride({
                    ...(backdropOverride ?? {}),
                    kind: e.target.value as BackdropKind,
                  })
                }
              >
                <option value="dark-desk">dark-desk (Rex Hardware)</option>
                <option value="aurora-cloud">aurora-cloud (Offloop Sky)</option>
                <option value="halftone-matrix">halftone-matrix (Dot Field)</option>
                <option value="cosmic-horizon">cosmic-horizon (Planetary Arc)</option>
                <option value="solid-light">solid-light (White Studio Cut)</option>
              </select>

              <div className="color-swatch-row">
                <span>Base</span>
                <label className="color-swatch-input">
                  <span>{effectiveBackdrop.baseColor}</span>
                  <input
                    type="color"
                    value={effectiveBackdrop.baseColor}
                    onChange={(e) =>
                      onChangeBackdropOverride({
                        ...(backdropOverride ?? {}),
                        baseColor: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <div className="color-swatch-row">
                <span>Primary</span>
                <label className="color-swatch-input">
                  <span>{effectiveBackdrop.primaryColor}</span>
                  <input
                    type="color"
                    value={effectiveBackdrop.primaryColor}
                    onChange={(e) =>
                      onChangeBackdropOverride({
                        ...(backdropOverride ?? {}),
                        primaryColor: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <div className="color-swatch-row">
                <span>Highlight</span>
                <label className="color-swatch-input">
                  <span>{effectiveBackdrop.secondaryColor}</span>
                  <input
                    type="color"
                    value={effectiveBackdrop.secondaryColor}
                    onChange={(e) =>
                      onChangeBackdropOverride({
                        ...(backdropOverride ?? {}),
                        secondaryColor: e.target.value,
                      })
                    }
                  />
                </label>
              </div>

              <div className="tune-row">
                <span>Intensity</span>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={effectiveBackdrop.intensity ?? 1}
                  onChange={(e) =>
                    onChangeBackdropOverride({
                      ...(backdropOverride ?? {}),
                      intensity: Number(e.target.value),
                    })
                  }
                />
                <span>{(effectiveBackdrop.intensity ?? 1).toFixed(2)}</span>
              </div>

              {effectiveBackdrop.kind === 'halftone-matrix' && (
                <div className="tune-row">
                  <span>Dots</span>
                  <input
                    type="range"
                    min={28}
                    max={120}
                    step={2}
                    value={effectiveBackdrop.halftoneDensity ?? 68}
                    onChange={(e) =>
                      onChangeBackdropOverride({
                        ...(backdropOverride ?? {}),
                        halftoneDensity: Number(e.target.value),
                      })
                    }
                  />
                  <span>{effectiveBackdrop.halftoneDensity ?? 68}</span>
                </div>
              )}

              {effectiveBackdrop.kind === 'cosmic-horizon' && (
                <div className="tune-row">
                  <span>Horizon</span>
                  <input
                    type="range"
                    min={-0.6}
                    max={0.6}
                    step={0.02}
                    value={effectiveBackdrop.horizonOffset ?? -0.15}
                    onChange={(e) =>
                      onChangeBackdropOverride({
                        ...(backdropOverride ?? {}),
                        horizonOffset: Number(e.target.value),
                      })
                    }
                  />
                  <span>{(effectiveBackdrop.horizonOffset ?? -0.15).toFixed(2)}</span>
                </div>
              )}
            </div>
          )}

          {selectedTarget === 'window' && (
            <>
              <div className="inspector-group">
                <div className="inspector-group-title">Camera &amp; Lens (Procedural)</div>
                <div className="spec-row">
                  <span className="spec-key">Focal / FOV</span>
                  <span className="spec-val">
                    <span className="f-glyph">f</span>
                    {currentShot.focalLengthMm.toFixed(1)}mm ·{' '}
                    {focalLengthToFovDeg(currentShot.focalLengthMm).toFixed(1)}°
                  </span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">Distance</span>
                  <span className="spec-val">
                    <span className="f-glyph">f</span>
                    {Math.round(currentShot.distance)} pt
                  </span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">Angles</span>
                  <span className="spec-val">
                    {currentShot.elevationDeg.toFixed(0)}° / {currentShot.azimuthDeg.toFixed(0)}° /{' '}
                    {currentShot.rollDeg.toFixed(1)}°
                  </span>
                </div>
              </div>

              <div className="inspector-group">
                <div className="inspector-group-title">Film Grade &amp; DoF</div>
                <div className="tune-row">
                  <span>Exposure</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.6}
                    step={0.05}
                    value={overrides.exposure}
                    onChange={(e) =>
                      onChangeOverrides({ ...overrides, exposure: Number(e.target.value) })
                    }
                  />
                  <span>{overrides.exposure.toFixed(2)}</span>
                </div>
                <div className="tune-row">
                  <span>Bloom</span>
                  <input
                    type="range"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={overrides.bloom}
                    onChange={(e) =>
                      onChangeOverrides({ ...overrides, bloom: Number(e.target.value) })
                    }
                  />
                  <span>{overrides.bloom.toFixed(2)}</span>
                </div>
                <div className="tune-row">
                  <span>DoF Mult</span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={overrides.dofBlurMultiplier}
                    onChange={(e) =>
                      onChangeOverrides({
                        ...overrides,
                        dofBlurMultiplier: Number(e.target.value),
                      })
                    }
                  />
                  <span>{overrides.dofBlurMultiplier.toFixed(2)}</span>
                </div>
                <div className="tune-row">
                  <span>Vignette</span>
                  <input
                    type="range"
                    min={0}
                    max={1.2}
                    step={0.05}
                    value={overrides.vignette}
                    onChange={(e) =>
                      onChangeOverrides({ ...overrides, vignette: Number(e.target.value) })
                    }
                  />
                  <span>{overrides.vignette.toFixed(2)}</span>
                </div>
                <div className="tune-row">
                  <span>Grain</span>
                  <input
                    type="range"
                    min={0}
                    max={0.18}
                    step={0.01}
                    value={overrides.grain}
                    onChange={(e) =>
                      onChangeOverrides({ ...overrides, grain: Number(e.target.value) })
                    }
                  />
                  <span>{overrides.grain.toFixed(2)}</span>
                </div>
              </div>
            </>
          )}

          {selectedTarget === 'titles' && (
            <div className="inspector-group">
              <div className="inspector-group-title">Kinetic Title Clips</div>
              {(project.timeline.titles ?? []).length === 0 ? (
                <div className="spec-key" style={{ fontSize: 11, lineHeight: 1.5 }}>
                  No `titles[]` defined in `timeline.ts`. Switch to `_template-motion` to preview
                  registration-mark kinetic typography.
                </div>
              ) : (
                project.timeline.titles!.map((tClip) => {
                  const active = currentTime >= tClip.startSec && currentTime <= tClip.endSec;
                  return (
                    <div
                      key={tClip.id}
                      className={`scene-list-item ${active ? 'active' : ''}`}
                      onClick={() => onSeek(tClip.startSec + 0.5)}
                    >
                      <span>
                        {tClip.text} {tClip.afterBadgeText ?? ''}
                      </span>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5 }}>
                        {tClip.startSec}–{tClip.endSec}s
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {selectedTarget === 'cursors' && (
            <div className="inspector-group">
              <div className="inspector-group-title">Choreographed Pointers</div>
              {(project.timeline.cursors ?? []).length === 0 ? (
                <div className="spec-key" style={{ fontSize: 11, lineHeight: 1.5 }}>
                  No `cursors[]` paths in `timeline.ts`. Switch to `_template-motion` to preview
                  macOS click &amp; Figma-style multiplayer cursors.
                </div>
              ) : (
                project.timeline.cursors!.map((c) => {
                  const active = currentTime >= c.startSec && currentTime <= c.endSec;
                  return (
                    <div
                      key={c.id}
                      className={`scene-list-item ${active ? 'active' : ''}`}
                      onClick={() => onSeek(c.startSec + 0.8)}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="node-dot" style={{ background: c.color }} />
                        <span>{c.label ?? 'macOS Pointer'}</span>
                      </span>
                      <span style={{ fontFamily: 'var(--mono)', fontSize: 9.5 }}>
                        {c.waypoints.length} pts
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {selectedTarget === 'audio' && (
            <div className="inspector-group">
              <div className="inspector-group-title">Music First · Track &amp; Fades</div>
              <button
                type="button"
                className="micro-btn active"
                onClick={() => fileInputRef.current?.click()}
              >
                {importedTrackName ? `Replace: ${importedTrackName}` : '+ Import Audio (.mp3/.wav)'}
              </button>
              <select
                className="project-picker"
                value={audioMode}
                onChange={(e) => onChangeAudioMode(e.target.value as AudioMode)}
              >
                <option value="external">Mode: External Music</option>
                <option value="hybrid">Mode: Hybrid (Music + SFX)</option>
                <option value="procedural">Mode: Procedural Synth</option>
              </select>
              <div className="tune-row">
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
              <div className="tune-row">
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
              <div className="spec-row">
                <span className="spec-key">Loudness</span>
                <span className="spec-val">
                  {loudness ? `${loudness.integratedLufs.toFixed(1)} LUFS` : `${project.audio.targetLufs} LUFS`}
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">MIR Beats</span>
                <span className="spec-val">
                  {audioAnalysis ? `${audioAnalysis.beats.length} hits · ${audioAnalysis.estimatedBpm} BPM` : '—'}
                </span>
              </div>
            </div>
          )}

          {/* Always-handy Copy TS Overrides footer */}
          <div className="inspector-footer" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button type="button" className="micro-btn" onClick={() => void handleCopySnippet()}>
              {copiedNotice ? '✓ Copied TS Config' : 'Copy TS Overrides'}
            </button>
            <div>
              Code in <code>projects/{project.id}/</code> stays the single source of truth.
            </div>
          </div>
        </aside>
      </div>

      {/* ── Bottom Full-Width Multi-Track Timeline + Graph Editor ── */}
      <section className="panel ae-timeline-panel">
        <div className="ae-timeline-toolbar">
          <div className="transport-buttons">
            <button
              type="button"
              className={`micro-btn ${timelineMode === 'tracks' ? 'active' : ''}`}
              onClick={() => setTimelineMode('tracks')}
            >
              Multi-Track
            </button>
            <button
              type="button"
              className={`micro-btn ${timelineMode === 'graph' ? 'active' : ''}`}
              onClick={() => setTimelineMode('graph')}
            >
              Graph Editor
            </button>
            <button
              type="button"
              className={`micro-btn ${snapToBeats ? 'active' : ''}`}
              onClick={() => setSnapToBeats((v) => !v)}
            >
              Snap ♪
            </button>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontFamily: 'var(--mono)',
              fontSize: 10,
              color: 'var(--ink-dim)',
            }}
          >
            <span>Zoom</span>
            <input
              type="range"
              min={1}
              max={4}
              step={0.25}
              value={timelineZoom}
              onChange={(e) => setTimelineZoom(Number(e.target.value))}
              style={{ width: 96, accentColor: 'var(--accent)' }}
            />
            <span>{timelineZoom.toFixed(1)}×</span>
          </div>
        </div>

        <div className="ae-timeline-body">
          <div className="ae-track-headers">
            {timelineMode === 'graph' ? (
              <>
                <div className="ae-track-header">SPEED / ARC</div>
                <div className="ae-track-header" style={{ color: 'var(--accent)' }}>
                  ● Camera Speed
                </div>
                <div className="ae-track-header" style={{ color: '#c8944a' }}>
                  ● Emotional Arc
                </div>
                <div className="ae-track-header" style={{ color: '#63b3ed' }}>
                  ● Kick Punch
                </div>
              </>
            ) : (
              <>
                <div className="ae-track-header">RULER · MARKERS</div>
                <div
                  className={`ae-track-header ${selectedTarget === 'titles' ? 'selected' : ''}`}
                  onClick={() => setSelectedTarget('titles')}
                >
                  <span>TITLES</span>
                  <span style={{ color: '#c8944a' }}>●</span>
                </div>
                <div
                  className={`ae-track-header ${selectedTarget === 'cursors' ? 'selected' : ''}`}
                  onClick={() => setSelectedTarget('cursors')}
                >
                  <span>CURSORS</span>
                  <span style={{ color: '#63b3ed' }}>●</span>
                </div>
                <div
                  className={`ae-track-header ${selectedTarget === 'window' ? 'selected' : ''}`}
                  onClick={() => setSelectedTarget('window')}
                >
                  <span>3D UI · CAM</span>
                  <span style={{ color: '#eae6df' }}>●</span>
                </div>
                <div
                  className={`ae-track-header ${selectedTarget === 'backdrop' ? 'selected' : ''}`}
                  onClick={() => setSelectedTarget('backdrop')}
                >
                  <span>BACKDROP</span>
                  <span style={{ color: '#8c92c4' }}>●</span>
                </div>
                <div
                  className={`ae-track-header ${selectedTarget === 'audio' ? 'selected' : ''}`}
                  onClick={() => setSelectedTarget('audio')}
                >
                  <span>♪ MUSIC</span>
                  <span style={{ color: 'var(--accent)' }}>●</span>
                </div>
              </>
            )}
          </div>

          <div className="ae-timeline-scroll">
            <div
              className="ae-timeline-canvas-inner"
              style={{ width: `${timelineZoom * 100}%` }}
              onMouseDown={handleTimelineScrub}
              onMouseMove={(e) => {
                if (e.buttons === 1) handleTimelineScrub(e);
              }}
            >
              <canvas ref={timelineCanvasRef} className="ae-timeline-canvas" />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
