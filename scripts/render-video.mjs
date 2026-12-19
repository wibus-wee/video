#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawArgs = process.argv.slice(2).filter((a) => a !== '--');

const slug = rawArgs.find((a) => !a.startsWith('--'));
if (!slug) {
  console.error(
    'Usage: pnpm render -- <project-slug> [--width 1920] [--height 1080] [--fps 24] [--dof-taps 256] [--keep-frames]'
  );
  process.exit(1);
}

function getFlag(name, fallback) {
  const idx = rawArgs.indexOf(`--${name}`);
  if (idx >= 0 && rawArgs[idx + 1]) return rawArgs[idx + 1];
  return fallback;
}

const keepFrames = rawArgs.includes('--keep-frames');

// Verify ffmpeg is available upfront before rendering frames
const ffmpegCheck = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
if (ffmpegCheck.status !== 0) {
  console.error('ffmpeg not found on PATH. Install it first (e.g. `brew install ffmpeg`).');
  process.exit(1);
}

const outDir = path.join(rootDir, 'renders', slug);
const framesDir = path.join(outDir, 'frames');
await fs.mkdir(framesDir, { recursive: true });

// Boot Vite dev server on an ephemeral port
const vite = await createViteServer({
  root: rootDir,
  server: { port: 0, host: '127.0.0.1' },
  logLevel: 'error',
});
await vite.listen();
const address = vite.httpServer.address();
const port = typeof address === 'object' && address ? address.port : 5173;

let playwright;
try {
  playwright = await import('playwright');
} catch {
  await vite.close();
  console.error('Playwright is not installed. Run `pnpm install` then `pnpm exec playwright install chromium`.');
  process.exit(1);
}

const width = Number(getFlag('width', '1920'));
const height = Number(getFlag('height', '1080'));
const dofTaps = Number(getFlag('dof-taps', '256'));

const renderUrl = `http://127.0.0.1:${port}/?project=${encodeURIComponent(
  slug
)}&render=1&width=${width}&height=${height}&dofTaps=${dofTaps}`;

const launchArgs = ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'];
let browser;
try {
  browser = await playwright.chromium.launch({ headless: true, args: launchArgs });
} catch {
  browser = await playwright.chromium.launch({
    channel: 'chrome',
    headless: true,
    args: launchArgs,
  });
}

let fps = Number(getFlag('fps', '0'));

try {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.goto(renderUrl, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean(window.__CINEMA__), { timeout: 30000 });

  const meta = await page.evaluate(() => ({
    duration: window.__CINEMA__.duration,
    fps: window.__CINEMA__.fps,
    totalFrames: window.__CINEMA__.totalFrames,
  }));
  fps = fps > 0 ? fps : meta.fps;
  const totalFrames = Math.ceil(meta.duration * fps);

  console.log(`Rendering "${slug}": ${width}x${height} @ ${fps} fps (${totalFrames} frames, DoF ${dofTaps} taps)`);

  // 1. Offline deterministic Web Audio WAV bounce
  console.log('Bouncing 48 kHz 24-bit WAV soundtrack via OfflineAudioContext...');
  const audioResult = await page.evaluate(() => window.__CINEMA__.renderAudioWavBase64());
  const wavPath = path.join(outDir, 'master.wav');
  await fs.writeFile(wavPath, Buffer.from(audioResult.wavBase64, 'base64'));
  console.log(
    `  ✓ master.wav (${audioResult.loudness.integratedLufs.toFixed(1)} LUFS, ${audioResult.loudness.truePeakDbtp.toFixed(1)} dBTP)`
  );

  // 2. Deterministic frame-by-frame video capture
  for (let i = 0; i < totalFrames; i++) {
    const t = i / fps;
    await page.evaluate((time) => window.__CINEMA__.renderAtTime(time), t);
    const framePath = path.join(framesDir, `frame_${String(i).padStart(5, '0')}.png`);
    await page.screenshot({ path: framePath, type: 'png' });
    if ((i + 1) % 24 === 0 || i === totalFrames - 1) {
      const pct = (((i + 1) / totalFrames) * 100).toFixed(1);
      process.stdout.write(`\r  Frames: ${i + 1}/${totalFrames} (${pct}%)`);
    }
  }
  console.log('\nMuxing MP4 with FFmpeg...');

  // 3. Mux PNG sequence + WAV into high-bitrate H.264 MP4
  const mp4Path = path.join(outDir, 'output.mp4');
  await new Promise((resolve, reject) => {
    const ff = spawn(
      'ffmpeg',
      [
        '-y',
        '-framerate',
        String(fps),
        '-i',
        path.join(framesDir, 'frame_%05d.png'),
        '-i',
        wavPath,
        '-c:v',
        'libx264',
        '-crf',
        '14',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '320k',
        '-movflags',
        '+faststart',
        '-shortest',
        mp4Path,
      ],
      { stdio: 'inherit' }
    );
    ff.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with status ${code}`));
    });
  });

  if (!keepFrames) {
    await fs.rm(framesDir, { recursive: true, force: true });
  }

  console.log(`Done! Outputs saved to:`);
  console.log(`  - ${path.relative(rootDir, mp4Path)}`);
  console.log(`  - ${path.relative(rootDir, wavPath)}`);
} finally {
  await browser.close();
  await vite.close();
}
