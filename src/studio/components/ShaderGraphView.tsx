import { useEffect, useRef } from 'react';
import { defaultCursorBlink, type ProjectDefinition } from '../../engine';

interface ShaderGraphViewProps {
  project: ProjectDefinition;
  currentTime: number;
  capturedCount: number;
}

interface CableDef {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

function bezierPath(c: CableDef): string {
  const dx = Math.max(42, Math.abs(c.x2 - c.x1) * 0.48);
  return `M ${c.x1} ${c.y1} C ${c.x1 + dx} ${c.y1}, ${c.x2 - dx} ${c.y2}, ${c.x2} ${c.y2}`;
}

/**
 * Interactive Blender-style Node Graph visualizing the active project's
 * live `WINDOW_FRAGMENT_SHADER` pipeline (`03 / 06 · The window's shader`).
 */
export function ShaderGraphView({
  project,
  currentTime,
  capturedCount,
}: ShaderGraphViewProps) {
  const twinThumbRef = useRef<HTMLCanvasElement | null>(null);
  const subpixelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lightPoolCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const outputThumbRef = useRef<HTMLCanvasElement | null>(null);

  const ws = project.windowShader;
  const dispW = Math.round(ws.sizePt.x * ws.densityPxPerPt);
  const dispH = Math.round(ws.sizePt.y * ws.densityPxPerPt);
  const cursorBox = ws.cursorBoxPt ?? [0, 0, 0, 0];

  // Draw live previews inside Twin frame, Subpixel mask, Light pool, and Output nodes
  useEffect(() => {
    // 1. Twin frame thumbnail
    const twinCanvas = twinThumbRef.current;
    if (twinCanvas) {
      const ctx = twinCanvas.getContext('2d');
      if (ctx) {
        if (project.renderFallbackCanvas) {
          project.renderFallbackCanvas(ctx, currentTime, twinCanvas.width, twinCanvas.height);
        } else {
          ctx.fillStyle = '#0d0e11';
          ctx.fillRect(0, 0, twinCanvas.width, twinCanvas.height);
        }
      }
    }

    // 2. Subpixel mask live close-up (synthesizes actual R·G·B stripes with project's gap & rows)
    const subCanvas = subpixelCanvasRef.current;
    if (subCanvas) {
      const ctx = subCanvas.getContext('2d');
      if (ctx) {
        const w = subCanvas.width;
        const h = subCanvas.height;
        ctx.fillStyle = '#070708';
        ctx.fillRect(0, 0, w, h);

        const cols = 28;
        const rows = 14;
        const cw = w / cols;
        const ch = h / rows;
        const cursorOn = project.timeline.cursorLevel
          ? project.timeline.cursorLevel(currentTime)
          : defaultCursorBlink(currentTime, project.timeline.bpm);

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            // Draw a synthetic chevron '>' on left and blinking cursor stripe on col 18
            const relR = r - rows / 2;
            const chevronX = 2 + (5 - Math.abs(relR));
            const isChevron = Math.abs(c - chevronX) < 1.3 && Math.abs(relR) <= 4.5;
            const isCursor = c === 18 && r >= 1 && r <= rows - 2;

            let cr = 26;
            let cg = 28;
            let cb = 33;
            if (isChevron) {
              cr = 232;
              cg = 228;
              cb = 236;
            } else if (isCursor && cursorOn > 0.05) {
              cr = Math.round(26 + (255 - 26) * cursorOn);
              cg = Math.round(28 + (95 - 28) * cursorOn);
              cb = Math.round(33 + (56 - 33) * cursorOn);
            }

            const y0 = r * ch + ch * ws.subpixelRows[0];
            const rh = ch * (ws.subpixelRows[1] - ws.subpixelRows[0]);
            const sw = (cw * (1 - ws.subpixelGap * 3)) / 3;
            const gx = cw * ws.subpixelGap;

            ctx.fillStyle = `rgb(${cr}, 0, 0)`;
            ctx.fillRect(c * cw + gx * 0.5, y0, sw, rh);
            ctx.fillStyle = `rgb(0, ${cg}, 0)`;
            ctx.fillRect(c * cw + cw / 3 + gx * 0.3, y0, sw, rh);
            ctx.fillStyle = `rgb(0, 0, ${cb})`;
            ctx.fillRect(c * cw + (2 * cw) / 3 + gx * 0.1, y0, sw, rh);
          }
        }
      }
    }

    // 3. Analytical Gaussian Light Pool heatmap preview
    const poolCanvas = lightPoolCanvasRef.current;
    if (poolCanvas) {
      const ctx = poolCanvas.getContext('2d');
      if (ctx) {
        const w = poolCanvas.width;
        const h = poolCanvas.height;
        ctx.fillStyle = '#0c0b09';
        ctx.fillRect(0, 0, w, h);

        const cx = ((ws.lightCenterPt.x / ws.sizePt.x) + 0.5) * w;
        const cy = (0.5 - ws.lightCenterPt.y / ws.sizePt.y) * h;
        const rad = (ws.lightSigmaPt / ws.sizePt.x) * w * 1.45;
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(20, rad));
        grad.addColorStop(0, 'rgba(218, 174, 108, 0.58)');
        grad.addColorStop(0.55, 'rgba(130, 98, 56, 0.24)');
        grad.addColorStop(1, 'rgba(18, 16, 14, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Dashed 1-sigma ring
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(235, 206, 144, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(12, rad * 0.6), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Output tilted mini preview
    const outCanvas = outputThumbRef.current;
    if (outCanvas && twinCanvas) {
      const ctx = outCanvas.getContext('2d');
      if (ctx) {
        const w = outCanvas.width;
        const h = outCanvas.height;
        ctx.fillStyle = '#080809';
        ctx.fillRect(0, 0, w, h);
        ctx.save();
        ctx.translate(w * 0.5, h * 0.52);
        ctx.rotate(-0.18);
        ctx.transform(1, 0.14, -0.34, 0.78, 0, 0);
        ctx.drawImage(twinCanvas, -w * 0.42, -h * 0.36, w * 0.84, h * 0.72);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(-w * 0.42, -h * 0.36, w * 0.84, h * 0.72);
        ctx.restore();
      }
    }
  }, [project, currentTime, ws]);

  // Exact node socket coordinates on the 1380x740 logical graph stage
  const cables: CableDef[] = [
    // Twin frame Color -> Paint out cursor Color
    { x1: 224, y1: 112, x2: 274, y2: 432, color: '#c4b878' },
    // Cursor blink Level -> Paint out cursor Blink
    { x1: 224, y1: 472, x2: 274, y2: 454, color: '#9c9b97' },
    // Display pixels Cell -> Subpixel mask Color
    { x1: 444, y1: 112, x2: 494, y2: 334, color: '#7b8cc4' },
    // Display pixels Fraction -> Subpixel mask Fraction
    { x1: 444, y1: 134, x2: 494, y2: 356, color: '#7b8cc4' },
    // Display pixels Footprint -> Detail Footprint
    { x1: 444, y1: 156, x2: 494, y2: 642, color: '#8a8985' },
    // Paint out cursor Color -> Subpixel mask Color
    { x1: 444, y1: 356, x2: 494, y2: 334, color: '#c4b878' },
    // Paint out cursor Color -> Mix Smooth
    { x1: 444, y1: 356, x2: 754, y2: 348, color: '#c4b878' },
    // Subpixel mask Lit -> Mix Mask
    { x1: 710, y1: 112, x2: 754, y2: 370, color: '#c4b878' },
    // Detail Fac -> Mix Factor
    { x1: 668, y1: 556, x2: 754, y2: 326, color: '#8a8985' },
    // Mix Result -> Glass Color
    { x1: 904, y1: 294, x2: 966, y2: 344, color: '#c4b878' },
    // Light pool Pool -> Glass Pool
    { x1: 938, y1: 484, x2: 966, y2: 366, color: '#a89f82' },
    // Fresnel Fac -> Glass Fresnel
    { x1: 1094, y1: 626, x2: 966, y2: 388, color: '#8a8985' },
    // Glass Emission -> Output Surface
    { x1: 1132, y1: 294, x2: 1184, y2: 294, color: '#7ba892' },
  ];

  const activeFrameKey = project.timeline.frameAt ? project.timeline.frameAt(currentTime) : 'idle';

  return (
    <div className="panel shader-graph-panel">
      <div className="shader-graph-stage">
        {/* Dashed Group Frame: PER DISPLAY PIXEL */}
        <div
          className="shader-group-frame"
          style={{ left: 256, top: 38, width: 472, height: 670 }}
        >
          <span className="shader-group-frame-label">PER DISPLAY PIXEL</span>
        </div>

        {/* Smooth Cubic Bézier Cables */}
        <svg className="shader-cables-svg" viewBox="0 0 1380 740" aria-hidden="true">
          {cables.map((c, idx) => (
            <path
              key={idx}
              d={bezierPath(c)}
              fill="none"
              stroke={c.color}
              strokeWidth="1.35"
              strokeOpacity="0.65"
            />
          ))}
        </svg>

        {/* 01 · Twin frame */}
        <div className="shader-node" style={{ left: 28, top: 58, width: 196 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#e85d38' }} />
            <span>Twin frame</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Color</span>
              <span className="port-socket out" style={{ borderColor: '#c4b878' }} />
            </div>
            <div className="node-port-row out">
              <span>Alpha</span>
              <span className="port-socket out" />
            </div>
            <div className="node-preview-box">
              <canvas ref={twinThumbRef} width={174} height={108} />
            </div>
            <div className="node-kv">
              <span>Image</span>
              <span>{activeFrameKey}@{project.captureSchedule.scale}x.png</span>
            </div>
            <div className="node-kv">
              <span>Source</span>
              <span>
                {capturedCount > 0
                  ? `Sequence · ${capturedCount} keys`
                  : `Fallback · ${project.captureSchedule.keys.length} keys`}
              </span>
            </div>
            <div className="node-kv">
              <span>Mip bias</span>
              <span>{ws.mipBias.toFixed(2)}</span>
            </div>
          </div>
        </div>

        {/* 02 · Cursor blink */}
        <div className="shader-node" style={{ left: 28, top: 416, width: 196 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#e85d38' }} />
            <span>Cursor blink</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Level</span>
              <span className="port-socket out" />
            </div>
            <svg width="172" height="64" viewBox="0 0 172 64" style={{ display: 'block' }}>
              <rect
                x="0"
                y="0"
                width="172"
                height="64"
                rx="4"
                fill="#0a0a0c"
                stroke="rgba(255,255,255,0.06)"
              />
              <path
                d="M 10 52 L 18 52 L 18 14 L 46 14 L 50 52 L 66 52 L 66 14 L 94 14 L 98 52 L 114 52 L 114 14 L 142 14 L 146 52 L 164 52"
                fill="none"
                stroke="#e85d38"
                strokeWidth="1.4"
              />
              <text x="20" y="11" fill="#666561" fontSize="8" fontFamily="monospace">
                tick
              </text>
              <text x="24" y="59" fill="#666561" fontSize="8" fontFamily="monospace">
                500 ms
              </text>
            </svg>
            <div className="node-note">
              On the beat, held 500 ms, then out with a 26 ms afterglow. Driven by{' '}
              <code>cursorLevel(t)</code>.
            </div>
          </div>
        </div>

        {/* 03 · Display pixels */}
        <div className="shader-node" style={{ left: 274, top: 58, width: 170 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#6a89cc' }} />
            <span>Display pixels</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Cell</span>
              <span className="port-socket out" style={{ borderColor: '#7b8cc4' }} />
            </div>
            <div className="node-port-row out">
              <span>Fraction</span>
              <span className="port-socket out" style={{ borderColor: '#7b8cc4' }} />
            </div>
            <div className="node-port-row out">
              <span>Footprint</span>
              <span className="port-socket out" />
            </div>
            <div className="node-kv">
              <span>Density</span>
              <span>{ws.densityPxPerPt} px / pt</span>
            </div>
            <div className="node-code">
              floor(uv · {dispW}×{dispH}) + 0.5
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>UV</span>
            </div>
          </div>
        </div>

        {/* 04 · Paint out cursor */}
        <div className="shader-node" style={{ left: 274, top: 304, width: 170 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#c8944a' }} />
            <span>Paint out cursor</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Color</span>
              <span className="port-socket out" style={{ borderColor: '#c4b878' }} />
            </div>
            <div className="node-kv">
              <span>Box</span>
              <span>
                {cursorBox[0]}, {cursorBox[1]} pt
              </span>
            </div>
            <div className="node-note">
              The twin draws the cursor lit in every frame; between blinks pixels 2.5 px right are
              painted back over it.
            </div>
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#c4b878' }} />
              <span>Color</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Blink</span>
            </div>
          </div>
        </div>

        {/* 05 · Subpixel mask */}
        <div className="shader-node" style={{ left: 494, top: 58, width: 216 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#c8944a' }} />
            <span>Subpixel mask</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Lit</span>
              <span className="port-socket out" style={{ borderColor: '#c4b878' }} />
            </div>
            <div className="node-preview-box">
              <canvas ref={subpixelCanvasRef} width={196} height={116} />
            </div>
            <div className="node-kv">
              <span>Stripes</span>
              <span>R · G · B</span>
            </div>
            <div className="node-kv">
              <span>Gap</span>
              <span>{ws.subpixelGap.toFixed(3)}</span>
            </div>
            <div className="node-kv">
              <span>Rows</span>
              <span>
                {ws.subpixelRows[0].toFixed(2)} – {ws.subpixelRows[1].toFixed(2)}
              </span>
            </div>
            <div className="node-kv">
              <span>Gain</span>
              <span>÷ fill ≈ {ws.subpixelGain.toFixed(1)}×</span>
            </div>
            <div className="node-kv">
              <span>Glass glow</span>
              <span>{ws.glassGlow.toFixed(2)}</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#c4b878' }} />
              <span>Color</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#7b8cc4' }} />
              <span>Fraction</span>
            </div>
          </div>
        </div>

        {/* 06 · Detail (fwidth anti-moiré) */}
        <div className="shader-node" style={{ left: 494, top: 504, width: 174 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#6a89cc' }} />
            <span>Detail</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Fac</span>
              <span className="port-socket out" />
            </div>
            <div className="node-code">1 - smoothstep(0.1, 0.3, fwidth(px))</div>
            <div className="node-note">
              Fades out the mask as a display pixel shrinks under a few screen pixels, so pull-backs
              never shimmer.
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Footprint</span>
            </div>
          </div>
        </div>

        {/* 07 · Mix */}
        <div className="shader-node" style={{ left: 754, top: 246, width: 150 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#c8944a' }} />
            <span>Mix</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Result</span>
              <span className="port-socket out" style={{ borderColor: '#c4b878' }} />
            </div>
            <div className="node-kv">
              <span>Blend</span>
              <span>Mix</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Factor</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#c4b878' }} />
              <span>Smooth</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#c4b878' }} />
              <span>Mask</span>
            </div>
          </div>
        </div>

        {/* 08 · Light pool */}
        <div className="shader-node" style={{ left: 754, top: 432, width: 184 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#e85d38' }} />
            <span>Light pool</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Pool</span>
              <span className="port-socket out" />
            </div>
            <div className="node-preview-box">
              <canvas ref={lightPoolCanvasRef} width={162} height={96} />
            </div>
            <div className="node-kv">
              <span>Centre</span>
              <span>
                {ws.lightCenterPt.x}, {ws.lightCenterPt.y} pt
              </span>
            </div>
            <div className="node-kv">
              <span>σ</span>
              <span>{ws.lightSigmaPt} pt</span>
            </div>
            <div className="node-kv">
              <span>Range</span>
              <span>
                {ws.lightRange[0].toFixed(2)} → {ws.lightRange[1].toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* 09 · Glass */}
        <div className="shader-node" style={{ left: 966, top: 246, width: 166 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#7ba892' }} />
            <span>Glass</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Emission</span>
              <span className="port-socket out" style={{ borderColor: '#7ba892' }} />
            </div>
            <div className="node-kv">
              <span>Sheen</span>
              <span>{ws.glassSheen.toFixed(3)}</span>
            </div>
            <div className="node-kv">
              <span>Rim</span>
              <span>
                {ws.rim.widthPt.toFixed(1)} pt · {ws.rim.intensity.toFixed(3)}
              </span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#c4b878' }} />
              <span>Color</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Pool</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Fresnel</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Rim</span>
            </div>
          </div>
        </div>

        {/* 10 · Fresnel */}
        <div className="shader-node" style={{ left: 954, top: 576, width: 146 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#e85d38' }} />
            <span>Fresnel</span>
          </div>
          <div className="node-body">
            <div className="node-port-row out">
              <span>Fac</span>
              <span className="port-socket out" />
            </div>
            <div className="node-code">pow(1 - N·V, 4)</div>
            <div className="node-note">The sheen as the glass turns edge-on.</div>
          </div>
        </div>

        {/* 11 · Output */}
        <div className="shader-node output-node" style={{ left: 1184, top: 246, width: 174 }}>
          <div className="node-head">
            <span className="node-dot" style={{ background: '#e85d38' }} />
            <span>Output</span>
          </div>
          <div className="node-body">
            <div className="node-port-row">
              <span className="port-socket in" style={{ borderColor: '#7ba892' }} />
              <span>Surface</span>
            </div>
            <div className="node-port-row">
              <span className="port-socket in" />
              <span>Depth → Alpha</span>
            </div>
            <div className="node-preview-box">
              <canvas ref={outputThumbRef} width={152} height={92} />
            </div>
            <div className="node-note">
              Linear light, half float. Each pixel&apos;s distance from the lens rides in alpha for
              depth of field.
            </div>
          </div>
        </div>
      </div>

      <div className="shader-footer-tag">
        MATERIAL · WINDOW_FRAGMENT · SRC/ENGINE/STAGE/WINDOWSHADER.TS
      </div>
    </div>
  );
}
