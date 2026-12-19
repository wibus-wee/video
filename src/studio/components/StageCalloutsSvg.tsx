import type { ProjectDefinition, ShotState, StageCalloutAnchors } from '../../engine';

interface StageCalloutsSvgProps {
  anchors: StageCalloutAnchors | null;
  shot: ShotState;
  project: ProjectDefinition;
}

interface CalloutDef {
  id: string;
  ax: number;
  ay: number;
  lx: number;
  ly: number;
  title: string;
  subtitle: string;
  accent?: boolean;
  align?: 'start' | 'end';
}

/**
 * Projects live 3D world landmarks into crisp hairline SVG leader-line callouts
 * and a subtle top-right XYZ orientation gizmo (matching the Stage reference).
 */
export function StageCalloutsSvg({ anchors, shot, project }: StageCalloutsSvgProps) {
  if (!anchors) return null;

  const pct = (n: number) => `${(n * 100).toFixed(2)}%`;
  const winW = project.windowShader.sizePt.x;
  const winH = project.windowShader.sizePt.y;
  const tick1Dist = Math.round(project.timeline.shotAt(0).distance);

  // Compute callout label endpoints offset cleanly from projected 3D anchors
  const callouts: CalloutDef[] = [];
  const pushIfVisible = (
    id: string,
    anchor: { x: number; y: number; visible: boolean },
    dx: number,
    dy: number,
    title: string,
    subtitle: string,
    accent = false,
    align: 'start' | 'end' = 'start'
  ) => {
    if (!anchor.visible) return;
    const ax = Math.max(0.05, Math.min(0.95, anchor.x));
    const ay = Math.max(0.06, Math.min(0.94, anchor.y));
    const minLx = align === 'end' ? 0.22 : 0.06;
    const maxLx = align === 'end' ? 0.94 : 0.78;
    const lx = Math.max(minLx, Math.min(maxLx, ax + dx));
    const ly = Math.max(0.08, Math.min(0.90, ay + dy));
    callouts.push({ id, ax, ay, lx, ly, title, subtitle, accent, align });
  };

  pushIfVisible(
    'cam',
    anchors.filmCamera,
    0.09,
    -0.05,
    'Film camera',
    `${shot.focalLengthMm.toFixed(1)} mm · ${Math.round(shot.distance).toLocaleString()} pt out`,
    true,
    'start'
  );
  pushIfVisible(
    'light',
    anchors.keyLight,
    0.09,
    -0.015,
    'Key light',
    'a Gaussian pool in the shader',
    false,
    'start'
  );
  pushIfVisible(
    'surface',
    anchors.surface,
    0.04,
    -0.09,
    'Surface',
    'shadow and falloff in-shader',
    false,
    'start'
  );
  pushIfVisible(
    'tick1',
    anchors.tick1,
    -0.08,
    -0.04,
    'Tick 1',
    `${tick1Dist} pt off the glass`,
    false,
    'end'
  );
  pushIfVisible(
    'focus',
    anchors.focus,
    -0.08,
    0.09,
    'Focus',
    'moves with the shot',
    false,
    'end'
  );
  pushIfVisible(
    'frame',
    anchors.frameEdge,
    0.07,
    -0.02,
    'Frame',
    'what the lens sees',
    false,
    'start'
  );
  pushIfVisible(
    'window',
    anchors.windowCorner,
    0.06,
    0.05,
    'Window',
    `${project.id} · ${winW} × ${winH} pt`,
    false,
    'start'
  );

  // Top-right 3D orientation gizmo (SVG viewBox 0..1000 x 0..600 normalized)
  const gx = 964;
  const gy = 38;
  const gLen = 18;

  return (
    <svg
      className="viewport-overlay-svg"
      viewBox="0 0 1000 600"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {/* Leader lines and dots rendered in normalized viewBox */}
      {callouts.map((c) => {
        const x1 = c.ax * 1000;
        const y1 = c.ay * 600;
        const x2 = c.lx * 1000;
        const y2 = c.ly * 600;
        const color = c.accent ? '#e85d38' : 'rgba(234, 233, 229, 0.72)';
        const lineColor = c.accent ? 'rgba(232, 93, 56, 0.55)' : 'rgba(255, 255, 255, 0.24)';

        return (
          <g key={c.id}>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={lineColor}
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            <circle cx={x1} cy={y1} r="2.6" fill={color} />
          </g>
        );
      })}

      {/* Subtle 3D XYZ Axis Gizmo in top-right */}
      <g opacity="0.82">
        <line
          x1={gx}
          y1={gy}
          x2={gx + anchors.axisX.x * gLen}
          y2={gy + anchors.axisX.y * gLen}
          stroke="#e85d38"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={gx}
          y1={gy}
          x2={gx + anchors.axisY.x * gLen}
          y2={gy + anchors.axisY.y * gLen}
          stroke="#7ba892"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
        <line
          x1={gx}
          y1={gy}
          x2={gx + anchors.axisZ.x * gLen}
          y2={gy + anchors.axisZ.y * gLen}
          stroke="#8c92c4"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
      </g>

      {/* Render text callouts with HTML-sharp foreignObject or separate absolute labels */}
      {callouts.map((c) => (
        <foreignObject
          key={`${c.id}-txt`}
          x={c.align === 'end' ? c.lx * 1000 - 210 : c.lx * 1000 + 6}
          y={c.ly * 600 - 16}
          width="206"
          height="38"
          style={{ overflow: 'visible' }}
        >
          <div
            style={{
              textAlign: c.align === 'end' ? 'right' : 'left',
              lineHeight: 1.3,
              textShadow: '0 1px 6px rgba(0, 0, 0, 0.9)',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 500,
                color: c.accent ? '#e85d38' : '#eae9e5',
              }}
            >
              {c.title}
            </div>
            <div
              style={{
                fontFamily: 'var(--mono)',
                fontSize: '9.5px',
                color: 'rgba(154, 153, 149, 0.85)',
              }}
            >
              {c.subtitle}
            </div>
          </div>
        </foreignObject>
      ))}

      {/* Tiny axis corner labels */}
      <foreignObject x="944" y="10" width="42" height="48" style={{ overflow: 'visible' }}>
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            fontFamily: 'var(--mono)',
            fontSize: '8px',
            color: 'rgba(154, 153, 149, 0.7)',
          }}
        >
          <span
            style={{
              position: 'absolute',
              left: pct(0.5 + anchors.axisX.x * 0.45),
              top: pct(0.55 + anchors.axisX.y * 0.45),
              color: '#e85d38',
            }}
          >
            x
          </span>
          <span
            style={{
              position: 'absolute',
              left: pct(0.5 + anchors.axisY.x * 0.45),
              top: pct(0.55 + anchors.axisY.y * 0.45),
              color: '#88a89a',
            }}
          >
            y
          </span>
          <span
            style={{
              position: 'absolute',
              left: pct(0.5 + anchors.axisZ.x * 0.45),
              top: pct(0.55 + anchors.axisZ.y * 0.45),
              color: '#8c92c4',
            }}
          >
            z
          </span>
        </div>
      </foreignObject>
    </svg>
  );
}
