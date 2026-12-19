import type { ProjectDefinition } from '../../src/engine/types';
import { motionTemplateAudio } from './audio';
import { motionTemplateTimeline } from './timeline';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/**
 * Deterministic transparent Canvas2D fallback rendering floating frosted-glass UI
 * elements (Scene 2: zoomed input pill; Scene 3: floating collaborative glass cards).
 * Because `windowShader.transparent = true`, empty pixels let the Aurora / Halftone /
 * Cosmic Horizon GLSL backdrop shine through natively.
 */
function renderFloatingGlassFallback(
  ctx: CanvasRenderingContext2D,
  t: number,
  w: number,
  h: number
): void {
  const s = w / 1440;
  ctx.clearRect(0, 0, w, h);

  if (t < 11.5) {
    // ── Scene 2: Frosted Glass Input Pill Macro ──
    const px = 260 * s;
    const py = 365 * s;
    const pw = 920 * s;
    const ph = 156 * s;

    ctx.fillStyle = 'rgba(20, 28, 48, 0.84)';
    drawRoundedRect(ctx, px, py, pw, ph, 78 * s);
    ctx.fill();

    ctx.strokeStyle = 'rgba(210, 228, 255, 0.34)';
    ctx.lineWidth = 2.5 * s;
    ctx.stroke();

    // Prompt text typing progressively from t=6.0 -> 8.0
    const fullText = '@agent ship release checks for Friday...';
    const chars = Math.min(fullText.length, Math.max(0, Math.floor((t - 5.9) * 20)));
    ctx.fillStyle = '#edf3ff';
    ctx.font = `400 ${34 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText(fullText.slice(0, chars), px + 62 * s, py + 90 * s);

    // Circular Send Button (↑) reacting at click t = 8.1s
    const clicked = t >= 8.1 && t < 8.45;
    const bx = px + pw - 86 * s;
    const by = py + ph * 0.5;
    const br = (clicked ? 42 : 48) * s;

    ctx.fillStyle = clicked ? '#76aef8' : '#ffffff';
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0c1220';
    ctx.lineWidth = 5 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, by + 16 * s);
    ctx.lineTo(bx, by - 16 * s);
    ctx.moveTo(bx - 13 * s, by - 4 * s);
    ctx.lineTo(bx, by - 17 * s);
    ctx.lineTo(bx + 13 * s, by - 4 * s);
    ctx.stroke();
    return;
  }

  // ── Scene 3: Floating Glassmorphic Chat Bubbles over Cosmic Horizon ──
  const drawBubble = (
    x: number,
    y: number,
    bw: number,
    bh: number,
    author: string,
    lines: string[],
    badgeColor: string,
    revealAt: number
  ) => {
    if (t < revealAt) return;
    const p = Math.min(1, (t - revealAt) / 0.45);
    const ySlide = (1 - p) * 24 * s;
    ctx.save();
    ctx.globalAlpha = p;

    ctx.fillStyle = 'rgba(22, 32, 56, 0.86)';
    drawRoundedRect(ctx, x * s, y * s + ySlide, bw * s, bh * s, 26 * s);
    ctx.fill();

    ctx.strokeStyle = 'rgba(195, 218, 255, 0.28)';
    ctx.lineWidth = 2 * s;
    ctx.stroke();

    // Avatar badge
    ctx.fillStyle = badgeColor;
    ctx.beginPath();
    ctx.arc((x + 36) * s, (y + 38) * s + ySlide, 14 * s, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(205, 220, 250, 0.78)';
    ctx.font = `500 ${19 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText(author, (x + 62) * s, (y + 44) * s + ySlide);

    ctx.fillStyle = '#f3f6fc';
    ctx.font = `400 ${25 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    lines.forEach((line, idx) => {
      ctx.fillText(line, (x + 32) * s, (y + 92 + idx * 36) * s + ySlide);
    });

    ctx.restore();
  };

  drawBubble(
    540,
    180,
    660,
    154,
    'Product Lead',
    ['@BuildAgent Which checks are still pending', 'before Friday’s launch cut?'],
    '#63b3ed',
    11.8
  );

  drawBubble(
    220,
    390,
    720,
    178,
    'Local Agent · Connected',
    ['All 42 integration tests are green.', 'Rendering 4K launch assets synced to 120 BPM.'],
    '#e85d38',
    13.2
  );

  drawBubble(
    420,
    615,
    540,
    126,
    'Reviewer Agent',
    ['Patch verified · Ready to ship.'],
    '#a78bfa',
    15.0
  );
}

const motionTemplateProject: ProjectDefinition = {
  id: '_template-motion',
  name: 'Motion Template (Aurora & Glass)',
  description:
    'Multi-scene kinetic motion template featuring Aurora Cloud, Halftone Matrix, Cosmic Horizon backdrops, transparent floating glass UI, kinetic titles, and multiplayer cursors.',
  isTemplate: true,
  timeline: motionTemplateTimeline,
  windowShader: {
    sizePt: { x: 1440, y: 900 },
    densityPxPerPt: 2,
    subpixelEnabled: false,
    subpixelGap: 0.055,
    subpixelRows: [0.07, 0.93],
    subpixelGain: 3.4,
    glassGlow: 0.05,
    mipBias: -0.25,
    lightCenterPt: { x: 0, y: 120 },
    lightSigmaPt: 780,
    lightRange: [0.92, 1.06],
    glassSheen: 0.025,
    rim: { widthPt: 1.4, intensity: 0.02 },
    cornerRadiusPt: 24,
    transparent: true,
  },
  film: {
    exposure: 1.28,
    bloom: 0.42,
    bloomThreshold: 0.65,
    shoulderKnee: 0.74,
    vignette: 0.32,
    grain: 0.03,
    focusTolerance: 0.025,
    maxBlurFraction: 0.038,
    outputWidth: 1920,
    outputHeight: 1080,
  },
  audio: motionTemplateAudio,
  captureSchedule: {
    scale: 4,
    keys: [
      { id: 'input-pill', time: 8.1 },
      { id: 'chat-cards', time: 16.0 },
    ],
  },
  renderFallbackCanvas: renderFloatingGlassFallback,
};

export default motionTemplateProject;
