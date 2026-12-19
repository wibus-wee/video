#!/usr/bin/env node
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rawArgs = process.argv.slice(2).filter((a) => a !== '--');

const slug = rawArgs.find((a) => !a.startsWith('--'));
if (!slug) {
  console.error('Usage: pnpm capture -- <project-slug> [--scale 4]');
  process.exit(1);
}

function getFlag(name, fallback) {
  const idx = rawArgs.indexOf(`--${name}`);
  if (idx >= 0 && rawArgs[idx + 1]) return rawArgs[idx + 1];
  return fallback;
}

const projectDir = path.join(rootDir, 'projects', slug);
const twinDir = path.join(projectDir, 'twin');
const framesDir = path.join(projectDir, 'frames');

try {
  await fs.access(path.join(twinDir, 'index.html'));
} catch {
  console.error(`Missing UI twin at projects/${slug}/twin/index.html`);
  process.exit(1);
}

// Load TypeScript project definition directly via Vite SSR module loader
const vite = await createViteServer({
  root: rootDir,
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});

let project;
try {
  const mod = await vite.ssrLoadModule(`/projects/${slug}/project.ts`);
  project = mod.default;
} finally {
  await vite.close();
}

const scale = Number(getFlag('scale', String(project.captureSchedule.scale ?? 4)));
const width = Math.round(project.windowShader.sizePt.x);
const height = Math.round(project.windowShader.sizePt.y);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

// Lightweight static HTTP server serving projects/<slug>/twin/
const staticServer = http.createServer(async (req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const filePath = path.resolve(twinDir, rel);
  if (!filePath.startsWith(twinDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

await new Promise((resolve) => staticServer.listen(0, '127.0.0.1', resolve));
const { port } = staticServer.address();
const twinUrl = `http://127.0.0.1:${port}/`;

let playwright;
try {
  playwright = await import('playwright');
} catch {
  staticServer.close();
  console.error('Playwright is not installed. Run `pnpm install` then `pnpm exec playwright install chromium`.');
  process.exit(1);
}

await fs.mkdir(framesDir, { recursive: true });

async function launchBrowser(pw) {
  try {
    return await pw.chromium.launch({ headless: true });
  } catch {
    return await pw.chromium.launch({ channel: 'chrome', headless: true });
  }
}

const browser = await launchBrowser(playwright);
try {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
  });
  const page = await context.newPage();
  await page.goto(twinUrl, { waitUntil: 'networkidle' });

  const tasks = [];
  for (const key of project.captureSchedule.keys || []) {
    tasks.push({ id: key.id, time: key.time });
  }
  for (const range of project.captureSchedule.ranges || []) {
    const count = Math.ceil((range.endTime - range.startTime) * range.fps);
    for (let i = 0; i <= count; i++) {
      const t = range.startTime + i / range.fps;
      tasks.push({
        id: `${range.prefix}-${String(i).padStart(4, '0')}`,
        time: t,
      });
    }
  }

  const manifestFrames = {};
  console.log(`Capturing ${tasks.length} frame(s) for "${slug}" at ${width}x${height} @${scale}x...`);

  for (const task of tasks) {
    await page.evaluate(async (t) => {
      if (typeof window.setDemoTime === 'function') {
        await window.setDemoTime(t);
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, task.time);

    const filename = `${task.id}@${scale}x.png`;
    await page.screenshot({
      path: path.join(framesDir, filename),
      type: 'png',
      omitBackground: Boolean(project.windowShader?.transparent),
    });
    manifestFrames[task.id] = filename;
    console.log(`  ✓ ${filename} (t=${task.time.toFixed(3)}s)`);
  }

  const manifest = {
    projectId: slug,
    scale,
    width: width * scale,
    height: height * scale,
    frames: manifestFrames,
  };
  await fs.writeFile(
    path.join(framesDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );
  console.log(`Saved manifest to projects/${slug}/frames/manifest.json`);
} finally {
  await browser.close();
  staticServer.close();
}
