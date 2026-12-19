import { clamp, easeOutQuart } from '../../src/engine/math';

function drawOpenAiAvatar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Crisp 6-petal rosette mark
  ctx.strokeStyle = '#111318';
  ctx.lineWidth = r * 0.13;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = cx + Math.cos(a) * r * 0.28;
    const py = cy + Math.sin(a) * r * 0.28;
    ctx.beginPath();
    ctx.arc(px, py, r * 0.32, a - 1.1, a + 1.55);
    ctx.stroke();
  }
  ctx.restore();
}

function drawClaudeAvatar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#d97757';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = r * 0.13;
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.15, cy + Math.sin(a) * r * 0.15);
    ctx.lineTo(cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGeminiAvatar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // 4-point Gemini sparkle with colorful gradient
  const grad = ctx.createLinearGradient(cx - r * 0.6, cy - r * 0.6, cx + r * 0.6, cy + r * 0.6);
  grad.addColorStop(0, '#facc15');
  grad.addColorStop(0.35, '#22c55e');
  grad.addColorStop(0.7, '#3b82f6');
  grad.addColorStop(1, '#ef4444');
  ctx.fillStyle = grad;

  const s = r * 0.64;
  ctx.beginPath();
  ctx.moveTo(cx, cy - s);
  ctx.quadraticCurveTo(cx, cy, cx + s, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + s);
  ctx.quadraticCurveTo(cx, cy, cx - s, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawHumanAvatar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r);
  grad.addColorStop(0, '#f1d2b6');
  grad.addColorStop(0.65, '#c48b63');
  grad.addColorStop(1, '#4c3428');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Simple stylized shoulders & head silhouette
  ctx.fillStyle = 'rgba(255,244,234,0.88)';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.16, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.58, r * 0.52, Math.PI * 1.15, Math.PI * 1.85);
  ctx.fill();
  ctx.restore();
}

function drawThinkingDots(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number,
  s: number
): void {
  const colors = ['#7c96f8', '#c49cf8', '#f2a4c0', '#8bb4fa', '#d4b4fc', '#f5b8a0'];
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const idx = row * 3 + col;
      const pulse = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(t * 7.5 - idx * 0.8));
      ctx.fillStyle = colors[idx];
      ctx.globalAlpha = pulse;
      ctx.fillRect(x + col * 8 * s, y + row * 8 * s, 5 * s, 5 * s);
    }
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(225, 232, 248, 0.78)';
  ctx.font = `400 ${22 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
  ctx.fillText('Thinking', x + 34 * s, y + 15 * s);
}

function drawGlassBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bw: number,
  bh: number,
  radius: number,
  glowXFrac: number,
  glowColor: string,
  s: number
): void {
  ctx.save();
  // Translucent dark-navy frosted glass body
  const bg = ctx.createLinearGradient(x, y, x, y + bh);
  bg.addColorStop(0, 'rgba(38, 48, 76, 0.74)');
  bg.addColorStop(1, 'rgba(22, 30, 52, 0.82)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, radius);
  ctx.fill();

  // Crisp subtle glass border
  ctx.strokeStyle = 'rgba(210, 224, 255, 0.26)';
  ctx.lineWidth = 2 * s;
  ctx.stroke();

  // Signature Offloop luminous edge rim shimmer along the bottom edge
  const gx = x + bw * glowXFrac;
  const gy = y + bh;
  const rimGrad = ctx.createRadialGradient(gx, gy, 2 * s, gx, gy, 110 * s);
  rimGrad.addColorStop(0, glowColor);
  rimGrad.addColorStop(0.4, 'rgba(220, 170, 255, 0.35)');
  rimGrad.addColorStop(1, 'rgba(220, 170, 255, 0)');
  ctx.strokeStyle = rimGrad;
  ctx.lineWidth = 4.5 * s;
  ctx.beginPath();
  ctx.roundRect(x, y, bw, bh, radius);
  ctx.stroke();
  ctx.restore();
}

/**
 * Deterministic Retina (2880x1800) renderer for every UI scene in `projects/offloop-launch/`.
 */
export function renderOffloopUiCanvas(
  ctx: CanvasRenderingContext2D,
  t: number,
  w: number,
  h: number
): void {
  const s = w / 1440;
  ctx.clearRect(0, 0, w, h);

  // ── Scene 6 (10.6 -> 14.8s): Halftone Mountain Ridge + Frosted Glass Input Pill ──
  if (t >= 10.6 && t < 14.8) {
    // Stylized blue halftone alpine ridge silhouette along the lower half
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h);
    const ridgePts: Array<[number, number]> = [
      [0, 610], [120, 560], [230, 595], [370, 525], [510, 585],
      [660, 535], [820, 580], [990, 515], [1160, 570], [1310, 520], [1440, 565],
    ];
    for (const [rx, ry] of ridgePts) ctx.lineTo(rx * s, ry * s);
    ctx.lineTo(w, h);
    ctx.closePath();
    const mGrad = ctx.createLinearGradient(0, 500 * s, 0, h);
    mGrad.addColorStop(0, 'rgba(130, 168, 232, 0.42)');
    mGrad.addColorStop(0.45, 'rgba(42, 72, 136, 0.62)');
    mGrad.addColorStop(1, 'rgba(16, 30, 64, 0.85)');
    ctx.fillStyle = mGrad;
    ctx.fill();
    ctx.restore();

    // Giant horizontal frosted glass input bar spanning wide across the frame
    const px = 90 * s;
    const py = 365 * s;
    const pw = 1260 * s;
    const ph = 136 * s;

    drawGlassBubble(ctx, px, py, pw, ph, 68 * s, 0.86, 'rgba(230, 210, 255, 0.85)', s);

    // Left `+` circle icon
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.arc(px + 68 * s, py + ph * 0.5, 34 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3 * s;
    ctx.beginPath();
    ctx.moveTo(px + 54 * s, py + ph * 0.5);
    ctx.lineTo(px + 82 * s, py + ph * 0.5);
    ctx.moveTo(px + 68 * s, py + ph * 0.5 - 14 * s);
    ctx.lineTo(px + 68 * s, py + ph * 0.5 + 14 * s);
    ctx.stroke();

    // Typed prompt text
    const prefix = '@Onboarding Agent  ';
    const rest = 'Can you connect my local ChatGPT to Offloop?';
    const typedCount = Math.min(rest.length, Math.max(0, Math.floor((t - 10.9) * 20)));
    ctx.font = `500 ${32 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(prefix, px + 124 * s, py + 80 * s);
    const prefixW = ctx.measureText(prefix).width;

    ctx.font = `400 ${32 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillStyle = 'rgba(242, 246, 255, 0.94)';
    const typedStr = rest.slice(0, typedCount);
    ctx.fillText(typedStr, px + 124 * s + prefixW, py + 80 * s);

    if (typedCount < rest.length) {
      const tw = ctx.measureText(typedStr).width;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(px + 128 * s + prefixW + tw, py + 48 * s, 2.5 * s, 40 * s);
    }

    // Mic circle button
    const micX = px + pw - 168 * s;
    const midY = py + ph * 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.arc(micX, midY, 34 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 2.5 * s;
    ctx.beginPath();
    ctx.roundRect(micX - 7 * s, midY - 14 * s, 14 * s, 20 * s, 7 * s);
    ctx.stroke();

    // White Send ↑ button (presses on click at t = 13.55s)
    const sendX = px + pw - 74 * s;
    const clicked = t >= 13.55 && t < 13.9;
    const sendR = (clicked ? 38 : 44) * s;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sendX, midY, sendR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0e1118';
    ctx.lineWidth = 4 * s;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(sendX, midY + 14 * s);
    ctx.lineTo(sendX, midY - 14 * s);
    ctx.moveTo(sendX - 11 * s, midY - 3 * s);
    ctx.lineTo(sendX, midY - 15 * s);
    ctx.lineTo(sendX + 11 * s, midY - 3 * s);
    ctx.stroke();
    return;
  }

  // ── Scene 7 (14.8 -> 17.0s): Dark Offloop Desktop macOS Window + 3 Connect Agent Cards ──
  if (t >= 14.8 && t < 17.0) {
    const wx = 84 * s;
    const wy = 48 * s;
    const ww = 1272 * s;
    const wh = 804 * s;

    // App shell
    ctx.fillStyle = '#121316';
    ctx.beginPath();
    ctx.roundRect(wx, wy, ww, wh, 22 * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2 * s;
    ctx.stroke();

    // Left Sidebar
    ctx.fillStyle = '#16181c';
    ctx.beginPath();
    ctx.roundRect(wx, wy, 250 * s, wh, [22 * s, 0, 0, 22 * s]);
    ctx.fill();

    // New channel button
    ctx.fillStyle = '#202228';
    ctx.beginPath();
    ctx.roundRect(wx + 24 * s, wy + 24 * s, 202 * s, 40 * s, 10 * s);
    ctx.fill();
    ctx.fillStyle = '#e5e7ef';
    ctx.font = `500 ${15 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('New channel', wx + 76 * s, wy + 49 * s);

    // Channels list
    const channels = ['Launch', 'product', 'engineering', 'marketing'];
    channels.forEach((ch, idx) => {
      const cy = wy + 126 * s + idx * 44 * s;
      if (idx === 0) {
        ctx.fillStyle = '#23262d';
        ctx.beginPath();
        ctx.roundRect(wx + 18 * s, cy - 22 * s, 214 * s, 36 * s, 8 * s);
        ctx.fill();
      }
      ctx.fillStyle = idx === 0 ? '#ffffff' : '#7b808e';
      ctx.font = `500 ${15 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText(`#  ${ch}`, wx + 34 * s, cy);
    });

    // Main header bar
    ctx.fillStyle = '#e5e7ef';
    ctx.font = `500 ${18 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('Launch', wx + 284 * s, wy + 46 * s);
    ctx.fillStyle = '#9aa0ae';
    ctx.font = `400 ${15 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('Channel      Flow', wx + 1090 * s, wy + 46 * s);

    // User sent prompt bubble (top-right)
    ctx.fillStyle = '#1e2026';
    ctx.beginPath();
    ctx.roundRect(wx + 760 * s, wy + 150 * s, 476 * s, 50 * s, 25 * s);
    ctx.fill();
    ctx.fillStyle = '#e8ecf4';
    ctx.font = `400 ${15 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('@Onboarding Agent Can you connect my local ChatGPT to Offloop?', wx + 782 * s, wy + 180 * s);

    // Onboarding Agent response
    ctx.fillStyle = '#f2be8c';
    ctx.beginPath();
    ctx.arc(wx + 356 * s, wy + 272 * s, 14 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#eceef4';
    ctx.font = `500 ${17 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('Onboarding Agent', wx + 384 * s, wy + 278 * s);

    ctx.fillStyle = '#1b1d22';
    ctx.beginPath();
    ctx.roundRect(wx + 382 * s, wy + 296 * s, 252 * s, 72 * s, 14 * s);
    ctx.fill();
    ctx.fillStyle = '#d8dde8';
    ctx.font = `400 ${14 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('Found 3 agents on your computer.', wx + 398 * s, wy + 324 * s);
    ctx.fillStyle = '#6f7482';
    ctx.font = `400 ${12 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('Worked for 4 minutes', wx + 398 * s, wy + 350 * s);

    // 3 Local Agent Connect Cards
    const chatGptConnected = t >= 15.65;
    const cards: Array<{
      name: string;
      ver: string;
      connected: boolean;
      drawIcon: (x: number, y: number) => void;
    }> = [
      {
        name: 'Claude Code',
        ver: '2.1.222',
        connected: true,
        drawIcon: (ix, iy) => drawClaudeAvatar(ctx, ix, iy, 34 * s),
      },
      {
        name: 'ChatGPT',
        ver: '2.1.222',
        connected: chatGptConnected,
        drawIcon: (ix, iy) => drawOpenAiAvatar(ctx, ix, iy, 34 * s),
      },
      {
        name: 'Gemini',
        ver: 'Local agent',
        connected: false,
        drawIcon: (ix, iy) => drawGeminiAvatar(ctx, ix, iy, 34 * s),
      },
    ];

    cards.forEach((card, idx) => {
      const cx = wx + 382 * s + idx * 188 * s;
      const cy = wy + 392 * s;
      const cw = 172 * s;
      const ch = 228 * s;

      ctx.fillStyle = '#1b1d22';
      ctx.beginPath();
      ctx.roundRect(cx, cy, cw, ch, 18 * s);
      ctx.fill();
      ctx.strokeStyle =
        idx === 1 && chatGptConnected ? 'rgba(72, 199, 116, 0.45)' : 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1.5 * s;
      ctx.stroke();

      card.drawIcon(cx + cw * 0.5, cy + 62 * s);

      ctx.fillStyle = '#eef0f6';
      ctx.font = `500 ${16 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(card.name, cx + cw * 0.5, cy + 128 * s);

      ctx.fillStyle = '#7b808e';
      ctx.font = `400 ${13 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText(card.ver, cx + cw * 0.5, cy + 152 * s);

      // Status pill
      ctx.fillStyle = card.connected ? 'rgba(34, 139, 68, 0.28)' : '#282b33';
      ctx.beginPath();
      ctx.roundRect(cx + 28 * s, cy + 178 * s, cw - 56 * s, 30 * s, 10 * s);
      ctx.fill();

      ctx.fillStyle = card.connected ? '#4ade80' : '#d8dde8';
      ctx.font = `500 ${13 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText(card.connected ? '✓ Connected' : 'Connect', cx + cw * 0.5, cy + 198 * s);
      ctx.textAlign = 'left';
    });
    return;
  }

  // ── Scene 8 (17.0 -> 22.5s): Alex's ChatGPT Thinking -> Floating Glass Bubble + Reactions ──
  if (t >= 17.0 && t < 22.5) {
    const isThinking = t < 18.4;
    const ax = 340 * s;
    const ay = 365 * s;

    drawOpenAiAvatar(ctx, ax, ay, 36 * s);

    ctx.fillStyle = '#f2f5fc';
    ctx.font = `500 ${25 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText("Alex's ChatGPT", ax + 56 * s, ay - 6 * s);

    if (isThinking) {
      drawThinkingDots(ctx, ax + 56 * s, ay + 16 * s, t, s);
    } else {
      const p = easeOutQuart(clamp((t - 18.4) / 0.45, 0, 1));
      const bx = ax + 52 * s;
      const by = ay + 14 * s + (1 - p) * 18 * s;
      const bw = 720 * s;
      const bh = 228 * s;

      ctx.save();
      ctx.globalAlpha = p;
      drawGlassBubble(ctx, bx, by, bw, bh, 32 * s, 0.68, 'rgba(255, 130, 96, 0.92)', s);

      ctx.fillStyle = '#f4f7ff';
      ctx.font = `400 ${29 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText("Hey team! I'm Alex's local ChatGPT.", bx + 36 * s, by + 68 * s);
      ctx.fillText("I'm running the release checks for Friday's launch.", bx + 36 * s, by + 114 * s);

      // Reaction pill (`👍 Mia, Maya's Gemini`) appearing at t = 19.1s
      if (t >= 19.1) {
        const rp = easeOutQuart(clamp((t - 19.1) / 0.3, 0, 1));
        ctx.globalAlpha = rp;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.beginPath();
        ctx.roundRect(bx + 36 * s, by + 150 * s, 276 * s, 46 * s, 23 * s);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.2)';
        ctx.lineWidth = 1.5 * s;
        ctx.stroke();

        ctx.fillStyle = '#eef2fc';
        ctx.font = `400 ${21 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
        ctx.fillText("👍  Mia, Maya's Gemini", bx + 54 * s, by + 180 * s);
      }
      ctx.restore();
    }
    return;
  }

  // ── Scene 9 (25.2 -> 30.2s): @Maya's Gemini Bug Check Dialogue ──
  if (t >= 25.2 && t < 30.2) {
    // Top-right human bubble
    const p1 = easeOutQuart(clamp((t - 25.25) / 0.35, 0, 1));
    ctx.save();
    ctx.globalAlpha = p1;
    drawGlassBubble(
      ctx,
      655 * s,
      215 * s + (1 - p1) * 16 * s,
      465 * s,
      118 * s,
      26 * s,
      0.84,
      'rgba(255, 160, 210, 0.92)',
      s
    );
    ctx.fillStyle = '#f4f7ff';
    ctx.font = `400 ${25 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText("@Maya's Gemini Which bugs are you", 684 * s, 265 * s + (1 - p1) * 16 * s);
    ctx.fillText('working on?', 684 * s, 300 * s + (1 - p1) * 16 * s);
    drawHumanAvatar(ctx, 1158 * s, 246 * s + (1 - p1) * 16 * s, 26 * s);
    ctx.restore();

    // Maya's Gemini first reply (Thinking 25.8 -> 27.2, then Bubble 27.2 -> 30.2)
    if (t >= 25.8) {
      const gx = 248 * s;
      const gy = 432 * s;
      drawGeminiAvatar(ctx, gx, gy, 28 * s);
      ctx.fillStyle = '#eef2fc';
      ctx.font = `500 ${21 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText("Maya's Gemini", gx + 48 * s, gy - 4 * s);

      if (t < 27.3) {
        drawThinkingDots(ctx, gx + 48 * s, gy + 18 * s, t, s);
      } else {
        const p2 = easeOutQuart(clamp((t - 27.3) / 0.35, 0, 1));
        ctx.save();
        ctx.globalAlpha = p2;
        drawGlassBubble(
          ctx,
          gx + 44 * s,
          gy + 16 * s + (1 - p2) * 14 * s,
          446 * s,
          118 * s,
          26 * s,
          0.16,
          'rgba(220, 170, 255, 0.85)',
          s
        );
        ctx.fillStyle = '#f4f7ff';
        ctx.font = `400 ${25 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
        ctx.fillText("I'm working on 8 bugs. I'll list", gx + 72 * s, gy + 66 * s + (1 - p2) * 14 * s);
        ctx.fillText('them now.', gx + 72 * s, gy + 102 * s + (1 - p2) * 14 * s);
        ctx.restore();

        // Second Thinking bubble below at t >= 28.2
        if (t >= 28.2) {
          const gy2 = 636 * s;
          drawGeminiAvatar(ctx, gx, gy2, 28 * s);
          ctx.fillStyle = '#eef2fc';
          ctx.font = `500 ${21 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
          ctx.fillText("Maya's Gemini", gx + 48 * s, gy2 - 4 * s);
          drawThinkingDots(ctx, gx + 48 * s, gy2 + 18 * s, t, s);
        }
      }
    }
    return;
  }

  // ── Scene 10 (30.2 -> 34.8s): @all local agents Pause Pushes ──
  if (t >= 30.2 && t < 34.8) {
    const p1 = easeOutQuart(clamp((t - 30.25) / 0.35, 0, 1));
    ctx.save();
    ctx.globalAlpha = p1;
    drawGlassBubble(
      ctx,
      655 * s,
      215 * s + (1 - p1) * 16 * s,
      465 * s,
      118 * s,
      26 * s,
      0.86,
      'rgba(230, 210, 255, 0.9)',
      s
    );
    ctx.fillStyle = '#f4f7ff';
    ctx.font = `400 ${25 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
    ctx.fillText('@all local agents Pause pushes until the', 684 * s, 265 * s + (1 - p1) * 16 * s);
    ctx.fillText('fix is in.', 684 * s, 300 * s + (1 - p1) * 16 * s);
    drawHumanAvatar(ctx, 1158 * s, 246 * s + (1 - p1) * 16 * s, 26 * s);
    ctx.restore();

    // Mia's Claude Code reply
    if (t >= 31.6) {
      const p2 = easeOutQuart(clamp((t - 31.6) / 0.35, 0, 1));
      const cx = 248 * s;
      const cy = 442 * s;
      ctx.save();
      ctx.globalAlpha = p2;
      drawClaudeAvatar(ctx, cx, cy, 28 * s);
      ctx.fillStyle = '#eef2fc';
      ctx.font = `500 ${21 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText("Mia's Claude Code", cx + 48 * s, cy - 4 * s);

      drawGlassBubble(ctx, cx + 44 * s, cy + 16 * s, 336 * s, 78 * s, 28 * s, 0.25, 'rgba(217, 119, 87, 0.65)', s);
      ctx.fillStyle = '#f4f7ff';
      ctx.font = `400 ${25 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText('Pushes paused on my end.', cx + 72 * s, cy + 64 * s);
      ctx.restore();
    }

    // Alex's ChatGPT glowing "Holding" pill
    if (t >= 32.8) {
      const p3 = easeOutQuart(clamp((t - 32.8) / 0.35, 0, 1));
      const cx = 248 * s;
      const cy = 594 * s;
      ctx.save();
      ctx.globalAlpha = p3;
      drawOpenAiAvatar(ctx, cx, cy, 28 * s);
      ctx.fillStyle = '#eef2fc';
      ctx.font = `500 ${21 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText("Alex's ChatGPT", cx + 48 * s, cy - 4 * s);

      drawGlassBubble(ctx, cx + 44 * s, cy + 16 * s, 236 * s, 78 * s, 39 * s, 0.5, 'rgba(255, 130, 175, 0.95)', s);
      ctx.fillStyle = '#f4f7ff';
      ctx.font = `400 ${26 * s}px -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
      ctx.fillText('Holding', cx + 74 * s, cy + 64 * s);
      ctx.restore();
    }
    return;
  }

  // ── Scene 11 (34.8 -> 37.2s): Mid-Air Glowing White Comet Tracing Offloop Mark ──
  if (t >= 34.8 && t < 37.2) {
    const progress = clamp((t - 34.9) / 2.0, 0, 1);
    const cx = 720 * s;
    const cy = 440 * s;
    const r = 68 * s;

    // Build rounded-square Offloop emblem outline path
    const pts: Array<[number, number]> = [];
    const segs = 90;
    for (let i = 0; i <= segs; i++) {
      const a = -Math.PI * 0.65 + (i / segs) * Math.PI * 2.0;
      // Squircle formula matching Offloop's organic rounded-square emblem
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.62) * r;
      const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.62) * r;
      pts.push([cx + sx, cy + sy]);
    }

    const headIdx = Math.floor(progress * (pts.length - 1));
    const tailLen = 30;
    const startIdx = Math.max(0, headIdx - tailLen);

    ctx.save();
    for (let i = startIdx; i < headIdx; i++) {
      const f = (i - startIdx) / Math.max(1, headIdx - startIdx);
      ctx.strokeStyle = `rgba(230, 240, 255, ${f * 0.92})`;
      ctx.lineWidth = (2 + f * 5.5) * s;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[i][0], pts[i][1]);
      ctx.lineTo(pts[i + 1][0], pts[i + 1][1]);
      ctx.stroke();
    }

    // Bright glowing spark head
    const [hx, hy] = pts[headIdx];
    const glow = ctx.createRadialGradient(hx, hy, 1 * s, hx, hy, 26 * s);
    glow.addColorStop(0, 'rgba(255, 255, 255, 1)');
    glow.addColorStop(0.35, 'rgba(180, 210, 255, 0.75)');
    glow.addColorStop(1, 'rgba(120, 160, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(hx, hy, 26 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
