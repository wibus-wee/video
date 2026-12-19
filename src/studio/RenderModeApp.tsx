import { useEffect, useRef, useState } from 'react';
import { getProjectManifest } from '../../projects';
import {
  arrayBufferToBase64,
  bounceProjectAudio,
  MotionOverlays,
  StageRenderer,
  type AudioAnalysis,
  type CinemaBridge,
  type OfflineBounceResult,
  type ProjectDefinition,
  type ShotState,
} from '../engine';

declare global {
  interface Window {
    __CINEMA__?: CinemaBridge;
  }
}

interface RenderModeAppProps {
  project: ProjectDefinition;
  initialWidth: number;
  initialHeight: number;
  initialDofTaps: number;
}

/**
 * Full-bleed deterministic offline render host (`?render=1`).
 * Exposes `window.__CINEMA__` for Playwright frame-by-frame capture and WAV bounce.
 */
export function RenderModeApp({
  project,
  initialWidth,
  initialHeight,
  initialDofTaps,
}: RenderModeAppProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderState, setRenderState] = useState<{
    t: number;
    shot: ShotState;
    audioAnalysis: AudioAnalysis | null;
  }>(() => ({
    t: 0,
    shot: project.timeline.shotAt(0),
    audioAnalysis: null,
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let dofTaps = initialDofTaps;
    const renderer = new StageRenderer(canvas, project, initialWidth, initialHeight, 1);
    let disposed = false;

    const init = async () => {
      await renderer.loadCapturedFrames(getProjectManifest(project.id));
      if (disposed) return;

      // Pre-bounce & run MIR analysis once so beat-reactive external/hybrid timelines stay locked
      let cachedBounce: OfflineBounceResult | null = null;
      let audioAnalysis: AudioAnalysis | null = null;
      if (project.audio.mode === 'external' || project.audio.mode === 'hybrid') {
        cachedBounce = await bounceProjectAudio(project);
        audioAnalysis = cachedBounce.analysis;
      }

      const renderAtTime = async (t: number) => {
        const shot = renderer.renderAt(t, {
          viewportMode: 'film',
          inspectMode: 'final',
          overrides: { dofTaps },
          audioAnalysis,
        });
        setRenderState({ t, shot, audioAnalysis });
        // Wait one animation frame so React kinetic overlays + WebGL swap settle cleanly
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      };

      await renderAtTime(0);

      window.__CINEMA__ = {
        projectId: project.id,
        duration: project.timeline.duration,
        fps: project.timeline.fps,
        totalFrames: Math.ceil(project.timeline.duration * project.timeline.fps),
        setSize(w: number, h: number) {
          renderer.resize(w, h, 1);
        },
        setDofTaps(taps: number) {
          dofTaps = Math.max(1, Math.min(256, Math.round(taps)));
        },
        async renderFrame(frameIndex: number) {
          const t = frameIndex / project.timeline.fps;
          await renderAtTime(t);
        },
        renderAtTime,
        async renderAudioWavBase64() {
          const bounced = cachedBounce ?? (await bounceProjectAudio(project));
          return {
            wavBase64: arrayBufferToBase64(bounced.wavBuffer),
            loudness: bounced.loudness,
          };
        },
      };
    };

    void init();

    return () => {
      disposed = true;
      delete window.__CINEMA__;
      renderer.dispose();
    };
  }, [project, initialWidth, initialHeight, initialDofTaps]);

  return (
    <div className="render-stage">
      <canvas ref={canvasRef} />
      <MotionOverlays
        project={project}
        currentTime={renderState.t}
        shot={renderState.shot}
        audioAnalysis={renderState.audioAnalysis}
      />
    </div>
  );
}
