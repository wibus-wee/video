#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

const slug = args.find((a) => !a.startsWith('--'));
const nameFlagIdx = args.indexOf('--name');
const customName = nameFlagIdx >= 0 ? args[nameFlagIdx + 1] : null;
const tplFlagIdx = args.indexOf('--template');
const templateKind = tplFlagIdx >= 0 ? args[tplFlagIdx + 1] : 'macro';

if (!slug) {
  console.error(
    'Usage: pnpm new:project <slug> [--template macro|motion] [--name "Display Name"]'
  );
  process.exit(1);
}

if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
  console.error(
    `Invalid project slug "${slug}". Use lowercase letters, numbers, and hyphens (e.g. my-app-launch).`
  );
  process.exit(1);
}

const templateFolder = templateKind === 'motion' ? '_template-motion' : '_template';
const templateDir = path.join(rootDir, 'projects', templateFolder);
const targetDir = path.join(rootDir, 'projects', slug);

try {
  await fs.access(targetDir);
  console.error(`Project already exists at projects/${slug}`);
  process.exit(1);
} catch {
  // Expected: target does not exist yet
}

const displayName =
  customName ||
  slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

async function copyDir(src, dst) {
  await fs.mkdir(dst, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.endsWith('.png') || entry.name === 'manifest.json') continue;
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, dstPath);
    } else {
      await fs.copyFile(srcPath, dstPath);
    }
  }
}

await copyDir(templateDir, targetDir);

// Customize project.ts with the new project ID & title
const projectFile = path.join(targetDir, 'project.ts');
let projectSrc = await fs.readFile(projectFile, 'utf8');
projectSrc = projectSrc
  .replace(/id:\s*'_template(?:-motion)?'/, `id: '${slug}'`)
  .replace(/name:\s*'[^']*'/, `name: '${displayName.replace(/'/g, "\\'")}'`)
  .replace(/\s*isTemplate:\s*true,\n/, '\n')
  .replace(
    /description:[\s\S]*?timeline:/,
    `description: 'Video project for ${displayName.replace(/'/g, "\\'")}.',\n  timeline:`
  );
await fs.writeFile(projectFile, projectSrc, 'utf8');

console.log(`Created new project: projects/${slug}/`);
console.log('');
console.log('Next steps (Music First — do not animate a frame before the song & arc are locked):');
console.log(`  1. Drop your curated/composed track into projects/${slug}/audio/ and shape fades/crossfades in projects/${slug}/audio.ts.`);
console.log(`  2. Preview in Studio (05 Score) to lock beats & emotional arc:  pnpm dev  (?project=${slug}&view=score)`);
console.log(`  3. Build your UI twin in projects/${slug}/twin/index.html and choreograph projects/${slug}/timeline.ts to the music.`);
console.log(`  4. Capture 4x frames:  pnpm capture -- ${slug}`);
console.log(`  5. Render MP4 + WAV:   pnpm render -- ${slug}`);
