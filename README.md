# Code-as-Film Video Framework

A Web-native, code-driven cinema engine for producing high-craft 3D UI launch trailers and product videos. A single TypeScript timeline (`timeline.ts`) drives the HTML/CSS UI twin, procedural Three.js camera, physical display shaders, 10-pass HDR post-processing, and Web Audio procedural soundtrack — previewable in real time and exportable frame-accurately at up to 4K 24fps with mastered 48kHz audio.

## Repository Map

| Area | Location | Responsibility | Key Relationships |
| --- | --- | --- | --- |
| Documentation | [`docs/`](./docs/) | System architecture, GLSL shader & pass specs, Web Audio DSP topology, and project creation guide. | Authoritative design reference linked by engine and project templates. |
| Core Engine | [`src/engine/`](./src/engine/) | Reusable Three.js stage, window/surface GLSL shaders, 10-pass HDR post-processing, Web Audio synth/mastering engine, and project contracts. | Consumed by both [`src/studio/`](./src/studio/) and headless render scripts; depends on no specific project. |
| Studio Workbench | [`src/studio/`](./src/studio/) | DaVinci Resolve / After Effects-inspired 7-page studio (`01 Edit` multi-track compositor + Graph Editor, `02 Stage`, `03 Macro`, `04 Shader`, `05 Passes`, `06 Score`, `07 Mix`). | Loads projects from [`projects/index.ts`](./projects/index.ts) and drives [`src/engine/`](./src/engine/). |
| Projects | [`projects/`](./projects/) | Self-contained video projects (`projects/<slug>/`) plus two starter templates: [`_template/`](./projects/_template/) (hardware macro) and [`_template-motion/`](./projects/_template-motion/) (multi-scene Aurora/Halftone/Cosmic Horizon + glass + cursors). | Auto-discovered via Vite glob; each project supplies its own music, UI twin, timeline, and shader config. |
| CLI Scripts | [`scripts/`](./scripts/) | Project scaffolding, Playwright 4x UI twin frame capture, and deterministic 4K video + WAV FFmpeg rendering. | Automates [`projects/`](./projects/) against the running engine build. |

## Core Paradigm: Music First, Always

> **Do not animate a single frame before the song and its emotional arc are locked.**
> Music dictates pacing, cuts, camera velocity, and the emotional trajectory of the entire film. Never settle for placeholder or generic AI-picked tracks—source a deliberate track from a music library or compose one first, shape its edits/fades/crossfades, and let its real beats and energy arc drive the visuals.

Every video in this repository is built as deterministic code in five stages:

1. **Music & Emotional Arc First (`audio.ts` + `audio/`)**: Drop a curated or self-produced `.mp3`/`.wav` into `projects/<slug>/audio/` (or layer it in `'hybrid'` mode with procedural Web Audio SFX). Shape the song with trims (`offsetSec`), musical fade-in/out curves, equal-power crossfades, and dynamic EQ sweeps. The built-in MIR engine extracts real beat hits, BPM, sub-band energy, and the macro emotional arc (`Intro → Build → Drop → Release`).
2. **HTML/CSS UI Twin (`twin/index.html`)**: Recreate or mount the target UI as an infinitely scalable web page driven by a virtual clock `window.setDemoTime(t)`.
3. **4x Texture Capture (`frames/`)**: Capture discrete key states or animated frame sequences at high DPR so macro camera shots stay razor-sharp.
4. **Procedural 3D Stage & Physical Display Shader (`timeline.ts` + GLSL)**: Choreograph camera poses, cuts, and lens moves in `shotAt(t, audio)` directly against the locked song's markers, beats (`audio.beatPulseAt(t)`), and arc (`audio.arcAt(t)`), rendered through a physical display shader (RGB subpixels, `fwidth()` anti-moiré, Gaussian overhead lighting, Fresnel glass, linear HDR depth-in-alpha).
5. **10-Pass Film Post-Processing & EBU R128 Delivery**: Run linear half-float golden-angle spiral Depth of Field (with IGN jitter + explicit mip pre-filtering, up to 256 taps offline), 3× separable Bloom, filmic shoulder tonemapping, and EBU R128 (`-16 LUFS` / `-1.3 dBTP`) mastering.

For full technical details, start with [`docs/architecture.md`](./docs/architecture.md).

## Quick Start

### Prerequisites

- **Node.js** 20+ and **pnpm**
- **FFmpeg** on `PATH` (for MP4 muxing)
- **Playwright Chromium** (optional, required only for twin frame capture and headless video export: `pnpm exec playwright install chromium`)

### Install and Launch Studio

```bash
pnpm install
pnpm dev
```

Open the local Vite URL to inspect the active project in the Studio workbench. Switch between projects in the top bar or via `?project=<slug>`.

### Common Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Launch the interactive Studio workbench with HMR. |
| `pnpm build` | Type-check and build the production bundle (`dist/`). |
| `pnpm test` | Run unit tests covering timeline math, velocity derivation, audio WAV encoding, and EBU R128 metering. |
| `pnpm new:project <slug> [--template macro\|motion]` | Scaffold a new project under `projects/<slug>/` from `_template` (hardware macro) or `_template-motion` (multi-scene Aurora & Glass). |
| `pnpm capture -- <slug>` | Capture 4x PNG texture frames from `projects/<slug>/twin/index.html` using Playwright. |
| `pnpm render -- <slug>` | Deterministically render all video frames + offline 48kHz WAV and mux to `renders/<slug>/output.mp4`. |

## Multi-Project Workflow

All video projects live inside [`projects/`](./projects/). Every folder containing a `project.ts` (except folders starting with `_` unless explicitly selected) is automatically discovered by [`projects/index.ts`](./projects/index.ts):

```text
projects/
├── index.ts                 # Auto-discovery registry (Vite import.meta.glob)
├── _template/               # Canonical starter project & calibration demo
│   ├── project.ts           # Project metadata, shader/film config, frame manifest binding
│   ├── timeline.ts          # Procedural shotAt(t), cursorLevel(t), section markers
│   ├── audio.ts             # Stem synth config & camera-velocity modulation curves
│   ├── twin/index.html      # Standalone HTML/CSS UI twin controlled by setDemoTime(t)
│   └── frames/              # Captured 4x PNG sequences (gitignored by default)
└── <your-project>/          # Created via `pnpm new:project <your-project>`
```

See [`docs/creating-a-project.md`](./docs/creating-a-project.md) for the complete authoring workflow.

## Deeper Documentation

- [System Architecture](./docs/architecture.md) — data flow, single source of truth, virtual clock, and failure boundaries.
- [Window Shader & 10-Pass Pipeline](./docs/shaders-and-passes.md) — exact GLSL formulas, anti-moiré math, CoC, Vogel disk DoF, and filmic color grading.
- [Web Audio Synthesis & Mastering](./docs/audio-engine.md) — procedural stem recipes, camera-velocity coupling, convolution reverb, and EBU R128 metering.
- [Creating a New Project](./docs/creating-a-project.md) — end-to-end guide from scaffolding to 4K export.
