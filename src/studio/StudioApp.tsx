import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { getProjectManifest } from '../../projects';
import {
  bounceProjectAudio,
  CinemaAudioEngine,
  clamp,
  createDefaultAudioOverrides,
  defaultCursorBlink,
  deriveCameraSpeedCurve,
  focalLengthToFovDeg,
  MotionOverlays,
  StageRenderer,
  type AudioAnalysis,
  type AudioClipSpec,
  type AudioControlOverrides,
  type AudioMode,
  type BackdropState,
  type ExternalAudioRuntime,
  type LayerVisibility,
  type LoudnessReport,
  type ProjectDefinition,
  type ShotState,
  type StageCalloutAnchors,
  type StageOrbitState,
  type StemMeterLevels,
  type StudioOverrides,
} from '../engine';
import { EditWorkspace } from './components/EditWorkspace';
import { ShaderGraphView } from './components/ShaderGraphView';
import { SoundMixView } from './components/SoundMixView';
import { SoundScoreView, type ExternalClipUiControls } from './components/SoundScoreView';
import { StageCalloutsSvg } from './components/StageCalloutsSvg';

type StudioView = 'edit' | 'stage' | 'macro' | 'shader' | 'passes' | 'score' | 'mix';

const VIEW_META: Array<{ id: StudioView; num: string; short: string; title: string }> = [
  { id: 'edit', num: '01', short: 'Edit', title: 'Composition & Timeline' },
  { id: 'stage', num: '02', short: 'Stage', title: 'The stage' },
  { id: 'macro', num: '03', short: 'Macro', title: 'The cursor, in macro' },
  { id: 'shader', num: '04', short: 'Shader', title: "The window's shader" },
  { id: 'passes', num: '05', short: 'Passes', title: 'The passes' },
  { id: 'score', num: '06', short: 'Score', title: 'Sound · Scored to picture' },
  { id: 'mix', num: '07', short: 'Mix', title: 'Sound · The mix' },
];

const PASS_CARDS = [
  { tag: 'PASS 1', title: 'Scene', sub: 'linear light · depth in alpha' },
  { tag: 'ALPHA', title: 'Depth', sub: 'distance from the lens, around the focus' },
  { tag: 'FROM DEPTH', title: 'Circle of confusion', sub: "how wide each pixel's blur disc is" },
  { tag: 'PASS 2', title: 'Depth of field', sub: 'a disc gathered on a golden-angle spiral' },
  { tag: 'PASS 3–9', title: 'Bloom', sub: 'per channel, ¼ size, blurred three times' },
  { tag: 'PASS 10', title: 'Final', sub: 'exposure, shoulder, vignette, sRGB, grain' },
];

function createDefaultOverrides(project: ProjectDefinition): StudioOverrides {
  return {
    exposure: project.film.exposure,
    bloom: project.film.bloom,
    dofBlurMultiplier: 1.0,
    subpixelEnabled: project.windowShader.subpixelEnabled,
    vignette: project.film.vignette,
    grain: project.film.grain,
    dofTaps: 48,
    macroSplitPosition: 0.5,
  };
}

interface StudioAppProps {
  projects: ProjectDefinition[];
  initialProjectId?: string | null;
}

export function StudioApp({ projects, initialProjectId }: StudioAppProps) {
  const [projectId, setProjectId] = useState<string>(() => {
    const match = projects.find((p) => p.id === initialProjectId);
    return match ? match.id : projects[0].id;
  });

  const project = useMemo(
    () => projects.find((p) => p.id === projectId) ?? projects[0],
    [projects, projectId]
  );

  const [view, setView] = useState<StudioView>(() => {
    const v = new URLSearchParams(window.location.search).get('view') as StudioView | null;
    if (v && VIEW_META.some((m) => m.id === v)) return v;
    return 'edit';
  });

  const [stageCameraMode, setStageCameraMode] = useState<'stage' | 'film'>('stage');
  const [showTuneControls, setShowTuneControls] = useState<boolean>(false);
  const [backdropOverride, setBackdropOverride] = useState<Partial<BackdropState> | null>(null);
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>({
    backdrop: true,
    window: true,
    titles: true,
    cursors: true,
  });
  const [loopRange, setLoopRange] = useState<[number, number] | null>(null);
  const [currentTime, setCurrentTime] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    const tParam = params.get('t');
    if (tParam !== null && !Number.isNaN(Number(tParam))) {
      return clamp(Number(tParam), 0, project.timeline.duration);
    }
    if (params.get('view') === 'macro') return 1.1;
    return Math.min(10.25, project.timeline.duration * 0.42);
  });
  const [playing, setPlaying] = useState<boolean>(false);
  const [overrides, setOverrides] = useState<StudioOverrides>(() =>
    createDefaultOverrides(project)
  );
  const [audioOverrides, setAudioOverrides] = useState<AudioControlOverrides>(() =>
    createDefaultAudioOverrides(project)
  );
  const [capturedCount, setCapturedCount] = useState<number>(0);
  const [waveformPeaks, setWaveformPeaks] = useState<Float32Array | null>(null);
  const [loudness, setLoudness] = useState<LoudnessReport | null>(null);
  const [audioAnalysis, setAudioAnalysis] = useState<AudioAnalysis | null>(null);
  const [audioMode, setAudioMode] = useState<AudioMode>(() => project.audio.mode ?? 'procedural');
  const [importedTrackName, setImportedTrackName] = useState<string | null>(null);
  const [importedBuffer, setImportedBuffer] = useState<AudioBuffer | null>(null);
  const [externalControls, setExternalControls] = useState<ExternalClipUiControls>({
    fadeInSec: 1.5,
    fadeOutSec: 2.5,
    fadeCurve: 'equal-power',
    offsetSec: 0,
  });
  const [bouncing, setBouncing] = useState<boolean>(false);
  const [calloutAnchors, setCalloutAnchors] = useState<StageCalloutAnchors | null>(null);
  const [meters, setMeters] = useState<StemMeterLevels>({
    ticks: -60,
    pull: -60,
    swell: -60,
    roomTone: -60,
    reverb: -60,
    master: -60,
  });
  const [spectrumBins, setSpectrumBins] = useState<Uint8Array>(() => new Uint8Array(512));

  const externalRuntime: ExternalAudioRuntime | undefined = useMemo(() => {
    if (importedBuffer && importedTrackName) {
      const clipId = 'studio-imported';
      const srcKey = `imported://${importedTrackName}`;
      const clip: AudioClipSpec = {
        id: clipId,
        label: importedTrackName,
        src: srcKey,
        startSec: 0,
        offsetSec: externalControls.offsetSec,
        durationSec: project.timeline.duration,
        fadeIn: { durationSec: externalControls.fadeInSec, curve: externalControls.fadeCurve },
        fadeOut: { durationSec: externalControls.fadeOutSec, curve: externalControls.fadeCurve },
      };
      return {
        mode: audioMode,
        clips: [clip],
        decodedBuffers: new Map([[srcKey, importedBuffer]]),
      };
    }
    if (audioMode !== (project.audio.mode ?? 'procedural')) {
      return { mode: audioMode };
    }
    return undefined;
  }, [importedBuffer, importedTrackName, externalControls, audioMode, project]);

  const cameraSpeed = useMemo(() => deriveCameraSpeedCurve(project.timeline, 60), [project]);
  const currentShot: ShotState = useMemo(
    () => project.timeline.shotAt(currentTime, audioAnalysis),
    [project, currentTime, audioAnalysis]
  );

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRendererRef = useRef<StageRenderer | null>(null);
  const audioEngineRef = useRef<CinemaAudioEngine | null>(null);
  const orbitRef = useRef<StageOrbitState>({
    azimuthDeg: -34,
    elevationDeg: 33,
    distance: 2300,
    target: new THREE.Vector3(0, 80, 0),
  });
  const dragRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const timeRef = useRef<number>(currentTime);
  timeRef.current = currentTime;

  const isWebGlView = view === 'stage' || view === 'macro' || view === 'passes';

  // Sync URL query params cleanly
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set('project', project.id);
    url.searchParams.set('view', view);
    window.history.replaceState({}, '', url.toString());
  }, [project.id, view]);

  // Reset overrides when switching projects
  useEffect(() => {
    setPlaying(false);
    const nextOverrides = createDefaultOverrides(project);
    const nextAudio = createDefaultAudioOverrides(project);
    setOverrides(nextOverrides);
    setAudioOverrides(nextAudio);
    setAudioMode(project.audio.mode ?? 'procedural');
    setImportedTrackName(null);
    setImportedBuffer(null);
    setBackdropOverride(null);
    setLoopRange(null);
    setLayerVisibility({ backdrop: true, window: true, titles: true, cursors: true });

    if (audioEngineRef.current) {
      audioEngineRef.current.setProject(project, nextAudio);
    } else {
      audioEngineRef.current = new CinemaAudioEngine(project, nextAudio);
    }
  }, [project]);

  // Re-analyze waveform, MIR beats/emotional arc, and EBU R128 loudness when project or external audio changes
  useEffect(() => {
    audioEngineRef.current?.setExternalRuntime(externalRuntime);
    let cancelled = false;
    void bounceProjectAudio(project, audioOverrides, 24000, externalRuntime).then((res) => {
      if (cancelled) return;
      setWaveformPeaks(res.waveformPeaks);
      setLoudness(res.loudness);
      setAudioAnalysis(res.analysis);
    });
    return () => {
      cancelled = true;
    };
    // Intentionally re-bounce on project / externalRuntime changes (not every fine fader drag)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, externalRuntime]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
    };
  }, []);

  useEffect(() => {
    audioEngineRef.current?.updateOverrides(audioOverrides);
  }, [audioOverrides]);

  // Mount Three.js StageRenderer for WebGL views (Stage, Macro, Passes)
  useEffect(() => {
    if (!isWebGlView) return;
    const canvas = canvasRef.current;
    const container = viewportRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const renderer = new StageRenderer(
      canvas,
      project,
      Math.max(1, rect.width),
      Math.max(1, rect.height)
    );
    stageRendererRef.current = renderer;

    let cancelled = false;
    void renderer.loadCapturedFrames(getProjectManifest(project.id)).then((count) => {
      if (!cancelled) setCapturedCount(count);
    });

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        renderer.resize(entry.contentRect.width, entry.contentRect.height);
        // Re-render immediately on resize
        const activeTime = timeRef.current;
        if (view === 'stage' && stageCameraMode === 'stage') {
          renderer.renderAt(activeTime, {
            viewportMode: 'stage',
            overrides,
            stageOrbit: orbitRef.current,
          });
          setCalloutAnchors(renderer.getStageCalloutAnchors(activeTime));
        } else if (view === 'passes') {
          renderer.renderAt(activeTime, {
            viewportMode: 'passes-grid',
            overrides,
            passesGapPx: 8,
          });
        } else {
          renderer.renderAt(activeTime, {
            viewportMode: 'film',
            inspectMode: view === 'macro' ? 'macro-split' : 'final',
            overrides,
          });
        }
      }
    });
    ro.observe(container);

    return () => {
      cancelled = true;
      ro.disconnect();
      renderer.dispose();
      stageRendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, isWebGlView, view]);

  const renderSceneNow = useCallback(
    (t: number) => {
      const renderer = stageRendererRef.current;
      if (!renderer) return;

      if (view === 'passes') {
        renderer.renderAt(t, {
          viewportMode: 'passes-grid',
          overrides,
          passesGapPx: 8,
          audioAnalysis,
        });
        return;
      }

      if (view === 'macro') {
        renderer.renderAt(t, {
          viewportMode: 'film',
          inspectMode: 'macro-split',
          overrides: { ...overrides, subpixelEnabled: true },
          audioAnalysis,
        });
        return;
      }

      if (view === 'stage') {
        renderer.renderAt(t, {
          viewportMode: stageCameraMode,
          inspectMode: 'final',
          overrides,
          stageOrbit: orbitRef.current,
          audioAnalysis,
        });
        if (stageCameraMode === 'stage') {
          setCalloutAnchors(renderer.getStageCalloutAnchors(t));
        }
      }
    },
    [view, stageCameraMode, overrides, audioAnalysis]
  );

  useEffect(() => {
    renderSceneNow(currentTime);
  }, [currentTime, renderSceneNow, capturedCount]);

  // Playback loop synced to Web Audio (respects optional IN/OUT loopRange)
  useEffect(() => {
    if (!playing) {
      audioEngineRef.current?.stop();
      return;
    }

    const startWall = performance.now();
    const minT = loopRange ? loopRange[0] : 0;
    const maxT = loopRange ? loopRange[1] : project.timeline.duration;
    let startT =
      timeRef.current < minT || timeRef.current >= maxT - 0.04 ? minT : timeRef.current;
    void audioEngineRef.current?.start(startT);

    let loopWallStart = startWall;
    let rafId = 0;
    const tick = (now: number) => {
      const elapsed = (now - loopWallStart) / 1000;
      const nextT = startT + elapsed;
      if (nextT >= maxT) {
        if (loopRange) {
          startT = minT;
          loopWallStart = now;
          setCurrentTime(minT);
          void audioEngineRef.current?.start(minT);
        } else {
          setCurrentTime(project.timeline.duration);
          setPlaying(false);
          return;
        }
      } else {
        setCurrentTime(nextT);
      }
      if (audioEngineRef.current) {
        setMeters(audioEngineRef.current.getMeterLevelsDb());
        setSpectrumBins(new Uint8Array(audioEngineRef.current.getSpectrumBins()));
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      audioEngineRef.current?.stop();
    };
  }, [playing, project, loopRange]);

  // Keyboard shortcuts: Space play/pause, Left/Right step frame, 1..7 switch view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setPlaying(false);
        setCurrentTime((t) => clamp(t + 1 / project.timeline.fps, 0, project.timeline.duration));
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setPlaying(false);
        setCurrentTime((t) => clamp(t - 1 / project.timeline.fps, 0, project.timeline.duration));
      } else if (e.key >= '1' && e.key <= '7') {
        const idx = Number(e.key) - 1;
        if (VIEW_META[idx]) setView(VIEW_META[idx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project]);

  // Draw the Stage multi-track timeline (matching 2947c980 bottom timeline)
  useEffect(() => {
    if (view !== 'stage') return;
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

    // Time ruler labels (0s, 4s, 8s...)
    ctx.font = `${9.5 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#5c5b58';
    const stepSec = dur <= 16 ? 2 : 4;
    for (let t = 0; t <= dur; t += stepSec) {
      const tx = xOf(t);
      const label = `${t}s`;
      const xDraw = t === dur ? tx - 22 * dpr : tx;
      ctx.fillText(label, xDraw, 10 * dpr);
    }

    // Section marker vertical hairlines + bottom labels
    for (const m of project.timeline.markers) {
      const mx = xOf(m.time);
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, 16 * dpr);
      ctx.lineTo(mx, h - 14 * dpr);
      ctx.stroke();

      ctx.fillStyle = '#73726e';
      ctx.fillText(m.label, mx + 4 * dpr, h - 2 * dpr);
    }

    // Track 1: TICKS dots (ivory during active ticks window, vermilion on marker hits)
    const beatPeriod = 60 / Math.max(project.timeline.bpm, 1);
    const [tickStart, tickEnd] = project.audio.ticksWindow;
    const tickY = h * 0.25;
    for (let t = tickStart; t <= tickEnd + 1e-4; t += beatPeriod) {
      ctx.fillStyle = '#eae6df';
      ctx.beginPath();
      ctx.arc(xOf(t), tickY, 2.0 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const m of project.timeline.markers) {
      if (m.time > tickEnd) {
        ctx.fillStyle = '#e85d38';
        ctx.beginPath();
        ctx.arc(xOf(m.time), tickY, 2.3 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Track 2: CURSOR vermilion bars
    const curY = h * 0.37;
    const curH = 7.5 * dpr;
    ctx.fillStyle = '#e85d38';
    for (let t = tickStart; t <= tickEnd - 0.1; t += beatPeriod) {
      const x0 = xOf(t);
      const x1 = xOf(Math.min(tickEnd, t + 0.5));
      ctx.fillRect(x0, curY, Math.max(2 * dpr, x1 - x0), curH);
    }

    // Track 3: DOLLY smooth camera speed line
    const dollyBase = h * 0.57;
    ctx.beginPath();
    const env = cameraSpeed.smoothedNormalized;
    for (let i = 0; i < env.length; i++) {
      const x = (i / (env.length - 1)) * w;
      const y = dollyBase - env[i] * (h * 0.11);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(234, 233, 229, 0.55)';
    ctx.lineWidth = 1.2 * dpr;
    ctx.stroke();

    // Track 4: SCORE mirrored waveform
    const waveMid = h * 0.76;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, waveMid);
    ctx.lineTo(w, waveMid);
    ctx.stroke();

    if (waveformPeaks) {
      ctx.fillStyle = 'rgba(182, 180, 174, 0.58)';
      const binW = w / waveformPeaks.length;
      for (let i = 0; i < waveformPeaks.length; i++) {
        const amp = Math.max(0.8 * dpr, waveformPeaks[i] * (h * 0.13));
        ctx.fillRect(i * binW, waveMid - amp, Math.max(1, binW - 0.7), amp * 2);
      }
    }

    // Glowing vermilion playhead + timestamp readout
    const px = xOf(currentTime);
    ctx.strokeStyle = '#e85d38';
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(px, 14 * dpr);
    ctx.lineTo(px, h - 12 * dpr);
    ctx.stroke();

    ctx.fillStyle = '#e85d38';
    ctx.beginPath();
    ctx.arc(px, 15 * dpr, 2.5 * dpr, 0, Math.PI * 2);
    ctx.fill();

    const tsText = `${currentTime.toFixed(2)}s`;
    const tsX = clamp(px - 14 * dpr, 0, w - 42 * dpr);
    ctx.fillStyle = '#e85d38';
    ctx.fillText(tsText, tsX, 10 * dpr);
  }, [view, project, currentTime, cameraSpeed, waveformPeaks]);

  const handleStageTimelineScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    setPlaying(false);
    setCurrentTime(frac * project.timeline.duration);
  };

  const handleOrbitDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (view !== 'stage' || stageCameraMode !== 'stage') return;
    dragRef.current = { active: true, x: e.clientX, y: e.clientY };
  };

  const handleOrbitMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active || view !== 'stage' || stageCameraMode !== 'stage') return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
    orbitRef.current.azimuthDeg -= dx * 0.32;
    orbitRef.current.elevationDeg = clamp(orbitRef.current.elevationDeg + dy * 0.24, 8, 84);
    renderSceneNow(timeRef.current);
  };

  const handleOrbitUp = () => {
    dragRef.current.active = false;
  };

  const handleOrbitWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (view !== 'stage' || stageCameraMode !== 'stage') return;
    orbitRef.current.distance = clamp(orbitRef.current.distance + e.deltaY * 1.3, 520, 4800);
    renderSceneNow(timeRef.current);
  };

  const handleMacroDividerDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    const parent = viewportRef.current;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0.05, 0.95);
    setOverrides((o) => ({ ...o, macroSplitPosition: frac }));
  };

  const handleImportAudioFile = async (file: File) => {
    setPlaying(false);
    if (!audioEngineRef.current) {
      audioEngineRef.current = new CinemaAudioEngine(project, audioOverrides);
    }
    const decoded = await audioEngineRef.current.decodeAudioFile(file);
    setImportedBuffer(decoded);
    setImportedTrackName(file.name);
    setAudioMode('hybrid');
  };

  const handleBounceWav = async () => {
    setBouncing(true);
    try {
      const bounced = await bounceProjectAudio(
        project,
        audioOverrides,
        project.audio.sampleRate,
        externalRuntime
      );
      setLoudness(bounced.loudness);
      setWaveformPeaks(bounced.waveformPeaks);
      setAudioAnalysis(bounced.analysis);
      const blob = new Blob([bounced.wavBuffer], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.id}-master-48k-24bit.wav`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBouncing(false);
    }
  };

  const activeMeta = VIEW_META.find((m) => m.id === view) ?? VIEW_META[0];
  const frameNumber = Math.floor(currentTime * project.timeline.fps);
  const fovDeg = focalLengthToFovDeg(currentShot.focalLengthMm);
  const totalFrames = Math.ceil(project.timeline.duration * project.timeline.fps);
  const isSoundView = view === 'score' || view === 'mix';

  // Ensure cursor blink helper is referenced for macro subtitle accuracy
  const cursorLv = project.timeline.cursorLevel
    ? project.timeline.cursorLevel(currentTime)
    : defaultCursorBlink(currentTime, project.timeline.bpm);

  return (
    <div className="studio-shell">
      {/* Minimal Industrial Header */}
      <header className="studio-header">
        <div className="header-left">
          <span className="header-brand">cinema</span>
          <span className="header-index">
            {activeMeta.num} / 07
          </span>
          <span className="header-sep">·</span>
          <span className="header-view-title">{activeMeta.title}</span>

          <nav className="header-nav" aria-label="Studio Views">
            {VIEW_META.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-pill ${view === item.id ? 'active' : ''}`}
                onClick={() => {
                  setView(item.id);
                  // When switching into Macro, snap into the macro opening if currently far out
                  if (item.id === 'macro' && currentShot.distance > 180) {
                    setPlaying(false);
                    setCurrentTime(1.1);
                  }
                }}
              >
                {item.num} {item.short}
              </button>
            ))}
          </nav>
        </div>

        <div className="header-right">
          {(view === 'passes' || view === 'macro') && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontFamily: 'var(--mono)',
                fontSize: 10.5,
                color: 'var(--ink-secondary)',
              }}
            >
              <span>F{String(frameNumber).padStart(3, '0')}</span>
              <input
                type="range"
                min={0}
                max={project.timeline.duration}
                step={1 / project.timeline.fps}
                value={currentTime}
                onChange={(e) => {
                  setPlaying(false);
                  setCurrentTime(Number(e.target.value));
                }}
                style={{ width: 110, accentColor: 'var(--accent)' }}
              />
              <span>{currentTime.toFixed(2)}s</span>
            </div>
          )}

          <select
            className="project-picker"
            aria-label="Project Selector"
            value={project.id}
            onChange={(e) => setProjectId(e.target.value)}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                projects/{p.id}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`micro-btn ${playing ? 'active' : ''}`}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? '❚❚ Pause' : '▶ Play'}
          </button>

          <span className="header-spec">
            {isSoundView
              ? `Web Audio, ${Math.round(project.audio.sampleRate / 1000)} kHz, ${project.audio.targetLufs} LUFS`
              : `three.js, ${project.film.outputWidth} × ${project.film.outputHeight}, ${project.timeline.fps} fps`}
          </span>
        </div>
      </header>

      {/* ── 01 · EDIT (AE / DAVINCI PRIMARY COMPOSITOR WORKSPACE) ── */}
      {view === 'edit' && (
        <EditWorkspace
          project={project}
          currentTime={currentTime}
          playing={playing}
          onSeek={(t) => {
            setPlaying(false);
            setCurrentTime(clamp(t, 0, project.timeline.duration));
          }}
          onTogglePlay={() => setPlaying((p) => !p)}
          onStepFrame={(delta) => {
            setPlaying(false);
            setCurrentTime((t) =>
              clamp(t + delta / project.timeline.fps, 0, project.timeline.duration)
            );
          }}
          overrides={overrides}
          onChangeOverrides={setOverrides}
          backdropOverride={backdropOverride}
          onChangeBackdropOverride={setBackdropOverride}
          layerVisibility={layerVisibility}
          onChangeLayerVisibility={setLayerVisibility}
          audioAnalysis={audioAnalysis}
          waveformPeaks={waveformPeaks}
          cameraSpeed={cameraSpeed}
          loudness={loudness}
          audioMode={audioMode}
          onChangeAudioMode={(m) => {
            setPlaying(false);
            setAudioMode(m);
          }}
          onImportAudioFile={(file) => void handleImportAudioFile(file)}
          importedTrackName={importedTrackName}
          externalControls={externalControls}
          onChangeExternalControls={setExternalControls}
          loopRange={loopRange}
          onChangeLoopRange={setLoopRange}
        />
      )}

      {/* ── 02 · THE STAGE ── */}
      {view === 'stage' && (
        <main className="stage-grid">
          <div className="stage-left-col">
            <section className="panel stage-viewport-panel" ref={viewportRef}>
              <canvas
                ref={canvasRef}
                className="viewport-canvas"
                onMouseDown={handleOrbitDown}
                onMouseMove={handleOrbitMove}
                onMouseUp={handleOrbitUp}
                onMouseLeave={handleOrbitUp}
                onWheel={handleOrbitWheel}
              />

              <div className="viewport-corner-tl">
                <span className="micro-label">
                  {stageCameraMode === 'stage' ? 'SCENE' : 'FILM CAMERA'} · FRAME {frameNumber}
                </span>
              </div>

              {stageCameraMode === 'stage' && (
                <StageCalloutsSvg
                  anchors={calloutAnchors}
                  shot={currentShot}
                  project={project}
                />
              )}

              {stageCameraMode === 'film' && (
                <MotionOverlays
                  project={project}
                  currentTime={currentTime}
                  shot={currentShot}
                  audioAnalysis={audioAnalysis}
                  layerVisibility={layerVisibility}
                />
              )}

              <div className="viewport-corner-bl">
                <button
                  type="button"
                  className={`micro-btn ${stageCameraMode === 'stage' ? 'active' : ''}`}
                  onClick={() => setStageCameraMode('stage')}
                >
                  3D Stage
                </button>
                <button
                  type="button"
                  className={`micro-btn ${stageCameraMode === 'film' ? 'active' : ''}`}
                  onClick={() => setStageCameraMode('film')}
                >
                  Through Lens
                </button>
              </div>
            </section>

            {/* Bottom Framed Multi-Track Timeline */}
            <section className="panel stage-timeline-panel">
              <div className="timeline-lane-labels">
                <span>TIMELINE</span>
                <span>TICKS</span>
                <span>CURSOR</span>
                <span>DOLLY</span>
                <span>SCORE</span>
              </div>
              <div
                className="timeline-canvas-wrap"
                onMouseDown={handleStageTimelineScrub}
                onMouseMove={(e) => {
                  if (e.buttons === 1) handleStageTimelineScrub(e);
                }}
              >
                <canvas ref={timelineCanvasRef} className="timeline-canvas" />
              </div>
            </section>
          </div>

          {/* Right Framed Inspector (FILM CAMERA) */}
          <aside className="panel inspector-panel">
            <div className="inspector-header">
              <span className="micro-label">FILM CAMERA · FRAME {frameNumber}</span>
              <button
                type="button"
                className={`micro-btn ${showTuneControls ? 'active' : ''}`}
                onClick={() => setShowTuneControls((v) => !v)}
              >
                {showTuneControls ? 'Specs' : 'Tune'}
              </button>
            </div>

            <div className="inspector-group">
              <div className="inspector-group-title">Lens</div>
              <div className="spec-row">
                <span className="spec-key">Focal length</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {currentShot.focalLengthMm.toFixed(1)} mm
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Field of view</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {fovDeg.toFixed(1)}°
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Distance</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {Math.round(currentShot.distance).toLocaleString()} pt
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Elevation</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {currentShot.elevationDeg.toFixed(1)}°
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Azimuth</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {currentShot.azimuthDeg.toFixed(1)}°
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Roll</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {currentShot.rollDeg.toFixed(1)}°
                </span>
              </div>
            </div>

            <div className="inspector-group">
              <div className="inspector-group-title">Depth of field</div>
              <div className="spec-row">
                <span className="spec-key">Focus distance</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {Math.round(currentShot.focusDistance ?? currentShot.distance).toLocaleString()}{' '}
                  pt
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Blur</span>
                <span className="spec-val">
                  <span className="f-glyph">f</span>
                  {(currentShot.dofBlur * overrides.dofBlurMultiplier).toFixed(3)}
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">In focus</span>
                <span className="spec-val">
                  ± {(project.film.focusTolerance * 100).toFixed(1)}%
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Max blur</span>
                <span className="spec-val">
                  {(project.film.maxBlurFraction * 100).toFixed(1)}% of frame
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Samples</span>
                <span className="spec-val">{overrides.dofTaps} · golden-angle spiral</span>
              </div>
            </div>

            <div className="inspector-group">
              <div className="inspector-group-title">Film</div>
              <div className="spec-row">
                <span className="spec-key">Exposure</span>
                <span className="spec-val">{overrides.exposure.toFixed(2)}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Bloom</span>
                <span className="spec-val">{overrides.bloom.toFixed(2)}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Shoulder</span>
                <span className="spec-val">knee {project.film.shoulderKnee.toFixed(2)}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Vignette</span>
                <span className="spec-val">{overrides.vignette.toFixed(2)}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Grain</span>
                <span className="spec-val">{overrides.grain.toFixed(2)}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Output</span>
                <span className="spec-val">
                  {project.film.outputWidth} × {project.film.outputHeight} · {project.timeline.fps}{' '}
                  fps
                </span>
              </div>
            </div>

            <div className="inspector-group">
              <div className="inspector-group-title">Scene</div>
              <div className="spec-row">
                <span className="spec-key">Window</span>
                <span className="spec-val">
                  {project.windowShader.sizePt.x} × {project.windowShader.sizePt.y} pt
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Frames</span>
                <span className="spec-val">
                  {capturedCount > 0
                    ? `${capturedCount} captured · ${totalFrames} total`
                    : `${project.captureSchedule.keys.length} keys · fallback`}
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Score</span>
                <span className="spec-val">
                  synthesised ·{' '}
                  {loudness
                    ? `${loudness.integratedLufs.toFixed(0)} LUFS`
                    : `${project.audio.targetLufs} LUFS`}
                </span>
              </div>
            </div>

            {showTuneControls && (
              <div className="tune-drawer">
                <div className="tune-row">
                  <span>Exposure</span>
                  <input
                    type="range"
                    min={0.5}
                    max={2.8}
                    step={0.05}
                    value={overrides.exposure}
                    onChange={(e) =>
                      setOverrides((o) => ({ ...o, exposure: Number(e.target.value) }))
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
                      setOverrides((o) => ({ ...o, bloom: Number(e.target.value) }))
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
                      setOverrides((o) => ({ ...o, dofBlurMultiplier: Number(e.target.value) }))
                    }
                  />
                  <span>{overrides.dofBlurMultiplier.toFixed(2)}</span>
                </div>
                <div className="tune-row">
                  <span>DoF Taps</span>
                  <input
                    type="range"
                    min={16}
                    max={256}
                    step={16}
                    value={overrides.dofTaps}
                    onChange={(e) =>
                      setOverrides((o) => ({ ...o, dofTaps: Number(e.target.value) }))
                    }
                  />
                  <span>{overrides.dofTaps}</span>
                </div>
              </div>
            )}

            <div className="inspector-footer">
              <div>
                <span className="f-glyph">f</span>driven by <code>shotAt(t)</code> in{' '}
                <code>timeline.ts</code>.
              </div>
              <div>No keyframes anywhere in the film.</div>
            </div>
          </aside>
        </main>
      )}

      {/* ── 02 · THE CURSOR, IN MACRO (SPLIT VIEW) ── */}
      {view === 'macro' && (
        <main className="panel macro-panel" ref={viewportRef}>
          <canvas ref={canvasRef} className="viewport-canvas" style={{ cursor: 'default' }} />

          <div className="viewport-corner-tl">
            <span className="micro-label">
              WINDOW · FRAME {frameNumber} · SPLIT VIEW
            </span>
          </div>

          {/* Crisp Floating Callout Annotations */}
          <div
            style={{
              position: 'absolute',
              left: '16%',
              top: '16%',
              pointerEvents: 'none',
              textShadow: '0 2px 8px rgba(0,0,0,0.9)',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--ink)' }}>
              Display pixels
            </div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-secondary)' }}>
              {project.windowShader.densityPxPerPt} per point · the twin&apos;s frame, unlit
            </div>
          </div>

          <div
            style={{
              position: 'absolute',
              right: '14%',
              top: '20%',
              pointerEvents: 'none',
              textShadow: '0 2px 8px rgba(0,0,0,0.9)',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--accent)' }}>Cursor</div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-secondary)' }}>
              500 ms on, 500 ms off · level {(cursorLv * 100).toFixed(0)}%
            </div>
          </div>

          <div
            style={{
              position: 'absolute',
              right: '12%',
              bottom: '16%',
              pointerEvents: 'none',
              textShadow: '0 2px 8px rgba(0,0,0,0.9)',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--accent)' }}>
              Subpixel mask
            </div>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 10, color: 'var(--ink-secondary)' }}>
              R · G · B stripes in the fragment shader
            </div>
          </div>

          <div className="macro-divider-handle"
            style={{ left: `${overrides.macroSplitPosition * 100}%` }}
            onMouseDown={handleMacroDividerDrag}
            onMouseMove={(e) => {
              if (e.buttons === 1) handleMacroDividerDrag(e);
            }}
          >
            <div className="macro-divider-line" />
            <div className="macro-divider-knob">↔</div>
          </div>
        </main>
      )}

      {/* ── 03 · THE WINDOW'S SHADER (NODE GRAPH) ── */}
      {view === 'shader' && (
        <ShaderGraphView
          project={project}
          currentTime={currentTime}
          capturedCount={capturedCount}
        />
      )}

      {/* ── 04 · THE PASSES (REAL-TIME 3×2 SIX-PASS GRID) ── */}
      {view === 'passes' && (
        <main className="passes-panel" ref={viewportRef}>
          <canvas ref={canvasRef} className="passes-canvas" />
          <div className="passes-overlay-grid">
            {PASS_CARDS.map((card) => (
              <div key={card.tag} className="pass-cell-frame">
                <div className="pass-cell-meta">
                  <span className="pass-cell-tag">{card.tag}</span>
                  <span className="pass-cell-title">{card.title}</span>
                  <span className="pass-cell-sub">
                    {card.tag === 'PASS 2'
                      ? `${card.sub}, ${overrides.dofTaps} taps`
                      : card.sub}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </main>
      )}

      {/* ── 05 · SOUND · SCORED TO PICTURE ── */}
      {view === 'score' && (
        <SoundScoreView
          project={project}
          currentTime={currentTime}
          playing={playing}
          onSeek={(t) => {
            setPlaying(false);
            setCurrentTime(t);
          }}
          onTogglePlay={() => setPlaying((p) => !p)}
          onStop={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          overrides={overrides}
          audioOverrides={audioOverrides}
          onChangeAudioOverrides={setAudioOverrides}
          meters={meters}
          spectrumBins={spectrumBins}
          cameraSpeed={cameraSpeed}
          loudness={loudness}
          audioAnalysis={audioAnalysis}
          audioMode={audioMode}
          onChangeAudioMode={(m) => {
            setPlaying(false);
            setAudioMode(m);
          }}
          onImportAudioFile={(file) => void handleImportAudioFile(file)}
          importedTrackName={importedTrackName}
          externalControls={externalControls}
          onChangeExternalControls={setExternalControls}
          bouncing={bouncing}
          onBounceWav={() => void handleBounceWav()}
        />
      )}

      {/* ── 06 · SOUND · THE MIX ── */}
      {view === 'mix' && (
        <SoundMixView
          project={project}
          currentTime={currentTime}
          playing={playing}
          onSeek={(t) => {
            setPlaying(false);
            setCurrentTime(t);
          }}
          onTogglePlay={() => setPlaying((p) => !p)}
          onStop={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          overrides={overrides}
          audioOverrides={audioOverrides}
          onChangeAudioOverrides={setAudioOverrides}
          meters={meters}
          cameraSpeed={cameraSpeed}
          loudness={loudness}
          audioAnalysis={audioAnalysis}
          audioMode={audioMode}
          onChangeAudioMode={(m) => {
            setPlaying(false);
            setAudioMode(m);
          }}
          onImportAudioFile={(file) => void handleImportAudioFile(file)}
          importedTrackName={importedTrackName}
          bouncing={bouncing}
          onBounceWav={() => void handleBounceWav()}
        />
      )}
    </div>
  );
}
