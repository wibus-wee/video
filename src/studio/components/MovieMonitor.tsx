import { useEffect, useRef } from 'react';
import { getProjectManifest } from '../../../projects';
import {
  formatSmpte,
  StageRenderer,
  type ProjectDefinition,
  type StudioOverrides,
} from '../../engine';

interface MovieMonitorProps {
  project: ProjectDefinition;
  currentTime: number;
  overrides: StudioOverrides;
}

/**
 * Compact 16:9 synced Film Picture Monitor displayed on the right column
 * of both Sound views (`05 · Scored to picture` & `06 · The mix`).
 */
export function MovieMonitor({ project, currentTime, overrides }: MovieMonitorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<StageRenderer | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new StageRenderer(canvas, project, 320, 180, 1);
    rendererRef.current = renderer;
    void renderer.loadCapturedFrames(getProjectManifest(project.id)).then(() => {
      renderer.renderAt(currentTime, {
        viewportMode: 'film',
        inspectMode: 'final',
        overrides: { ...overrides, dofTaps: 24 },
      });
    });

    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
    // Rebuild only on project change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  useEffect(() => {
    rendererRef.current?.renderAt(currentTime, {
      viewportMode: 'film',
      inspectMode: 'final',
      overrides: { ...overrides, dofTaps: 24 },
    });
  }, [currentTime, overrides]);

  const totalFrames = Math.ceil(project.timeline.duration * project.timeline.fps);
  const frameIdx = Math.min(totalFrames, Math.floor(currentTime * project.timeline.fps));

  return (
    <div className="panel movie-monitor-panel">
      <div className="movie-monitor-head">
        <span className="micro-label">▣ MOVIE</span>
        <span>
          {project.id.toUpperCase()} · {project.film.outputHeight}P PROXY
        </span>
      </div>

      <div className="movie-monitor-screen">
        <canvas ref={canvasRef} width={320} height={180} />
      </div>

      <div className="movie-monitor-foot">
        <span style={{ color: 'var(--accent)' }}>
          {formatSmpte(currentTime, project.timeline.fps)}
        </span>
        <span>
          frame {frameIdx} of {totalFrames}
        </span>
      </div>
    </div>
  );
}
