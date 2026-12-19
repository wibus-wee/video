import type { ProjectDefinition } from '../../src/engine/types';
import { templateAudio } from './audio';
import { templateTimeline } from './timeline';

/**
 * Neutral framework calibration slate drawn on a Canvas2D fallback when
 * `projects/_template/frames/*.png` has not been captured yet.
 * Lets you inspect subpixel RGB stripes, anti-moiré, cursor blink mask, DoF,
 * and bloom immediately without cloning any specific product UI.
 */
function renderCalibrationSlate(
  ctx: CanvasRenderingContext2D,
  t: number,
  w: number,
  h: number
): void {
  const s = w / 1440; // Scale factor from logical pt (1440x900) -> canvas px

  // Matte dark slate background
  ctx.fillStyle = '#0d0e11';
  ctx.fillRect(0, 0, w, h);

  // Subtle calibration grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 1 * s;
  const step = 60 * s;
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Minimal frame chrome bar
  ctx.fillStyle = '#14161b';
  ctx.fillRect(0, 0, w, 46 * s);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.beginPath();
  ctx.moveTo(0, 46 * s);
  ctx.lineTo(w, 46 * s);
  ctx.stroke();

  ctx.fillStyle = '#6f7482';
  ctx.font = `500 ${13 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText('FRAMEWORK CALIBRATION SLATE  ·  1440 × 900 PT  ·  2 PX/PT', 32 * s, 28 * s);
  ctx.fillStyle = '#ff5a36';
  ctx.fillText(`T = ${t.toFixed(2)}S`, w - 140 * s, 28 * s);

  // Focal macro zone around logical pt (380, 310) -> world (-340, 0, -140)
  const fx = 340 * s;
  const fy = 265 * s;

  ctx.strokeStyle = 'rgba(255, 90, 54, 0.35)';
  ctx.lineWidth = 1.5 * s;
  ctx.strokeRect(fx - 24 * s, fy - 24 * s, 520 * s, 140 * s);

  ctx.fillStyle = '#8b91a0';
  ctx.font = `500 ${14 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText('MACRO TARGET · SUBPIXEL & CURSOR MASK ZONE', fx, fy + 4 * s);

  ctx.fillStyle = '#f2f4f8';
  ctx.font = `600 ${40 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText('>_', fx, fy + 66 * s);

  // Lit vertical bar cursor at logical box [412, 294, 8, 46] — erased in GLSL by cursorLevel(t)
  ctx.fillStyle = '#ff5a36';
  ctx.fillRect(412 * s, 294 * s, 4 * s, 44 * s);

  // Secondary UI cards to demonstrate depth-of-field separation across the 3D plane
  const drawCard = (x: number, y: number, cw: number, ch: number, title: string, accent: string) => {
    ctx.fillStyle = '#13151b';
    ctx.fillRect(x * s, y * s, cw * s, ch * s);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5 * s;
    ctx.strokeRect(x * s, y * s, cw * s, ch * s);

    ctx.fillStyle = accent;
    ctx.fillRect(x * s, y * s, 4 * s, ch * s);

    ctx.fillStyle = '#e5e7ef';
    ctx.font = `600 ${18 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillText(title, (x + 24) * s, (y + 38) * s);

    ctx.fillStyle = '#7f8596';
    ctx.font = `400 ${13 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const activeLines = t >= 11 ? 5 : 2;
    for (let i = 0; i < activeLines; i++) {
      const widthBar = (140 + ((i * 73 + Math.floor(t * 24)) % 180)) * s;
      ctx.fillStyle = i === activeLines - 1 ? accent : 'rgba(255,255,255,0.14)';
      ctx.fillRect((x + 24) * s, (y + 64 + i * 24) * s, widthBar, 8 * s);
    }
  };

  drawCard(120, 490, 370, 250, '01 · TIMELINE', '#ff5a36');
  drawCard(535, 490, 370, 250, '02 · SHADER & DOF', '#6cb6ff');
  drawCard(950, 490, 370, 250, '03 · WEB AUDIO', '#a78bfa');

  // Optical color & grayscale ramp in top-right for exposure / shoulder / bloom verification
  const swatches = ['#ffffff', '#ff5a36', '#f59e0b', '#10b981', '#3b82f6', '#a855f7'];
  swatches.forEach((hex, idx) => {
    ctx.fillStyle = hex;
    ctx.fillRect((960 + idx * 60) * s, 140 * s, 46 * s, 46 * s);
  });
  ctx.fillStyle = '#8b91a0';
  ctx.font = `500 ${12 * s}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText('HDR BLOOM & FILMIC SHOULDER TEST SWATCHES', 960 * s, 212 * s);
}

const templateProject: ProjectDefinition = {
  id: '_template',
  name: 'Starter Template (Calibration)',
  description:
    'Framework optical calibration slate & starter project. Run `pnpm new:project <slug>` to create your own product video.',
  isTemplate: true,
  timeline: templateTimeline,
  windowShader: {
    sizePt: { x: 1440, y: 900 },
    densityPxPerPt: 2,
    subpixelEnabled: true,
    subpixelGap: 0.055,
    subpixelRows: [0.07, 0.93],
    subpixelGain: 3.4,
    glassGlow: 0.06,
    mipBias: -0.35,
    cursorBoxPt: [408, 290, 14, 52],
    lightCenterPt: { x: -260, y: 200 },
    lightSigmaPt: 620,
    lightRange: [0.85, 1.08],
    glassSheen: 0.012,
    rim: { widthPt: 1.6, intensity: 0.016 },
    cornerRadiusPt: 14,
  },
  film: {
    exposure: 1.55,
    bloom: 0.55,
    bloomThreshold: 0.52,
    shoulderKnee: 0.7,
    vignette: 0.58,
    grain: 0.05,
    focusTolerance: 0.012,
    maxBlurFraction: 0.045,
    outputWidth: 1920,
    outputHeight: 1080,
  },
  audio: templateAudio,
  captureSchedule: {
    scale: 4,
    keys: [
      { id: 'idle', time: 0 },
      { id: 'active-1', time: 11.5 },
      { id: 'active-2', time: 15.0 },
    ],
  },
  renderFallbackCanvas: renderCalibrationSlate,
};

export default templateProject;
