# Creating a New Video Project

> Document type: **Tutorial & project contract**
> Scope: How to scaffold, author, capture, preview, and export an independent video project under [`projects/`](../projects/).

## 1. Scaffold a Project

Run the scaffold script with a URL-safe slug:

```bash
pnpm new:project my-product-launch
```

This copies [`projects/_template/`](../projects/_template/) into `projects/my-product-launch/` and updates the project ID and display title. Vite auto-discovers every `projects/*/project.ts` on the next reload—no manual registry edits are required.

## 2. Lock the Music & Emotional Arc First (Before Animating Any Frame)

> [!IMPORTANT]
> **Music First. Always.** Do not touch a single camera move or keyframe until your song, cuts, and emotional arc are locked. Music determines pacing, edit points, and the story's trajectory.

1. **Source or produce a deliberate track**: Choose a curated track from a music library or compose/produce one yourself—never settle for generic placeholder audio. Drop the `.mp3`, `.wav`, or `.ogg` file(s) into `projects/my-product-launch/audio/`.
2. **Shape the song's arc in `audio.ts`**: Set `mode: 'external'` (or `'hybrid'` to layer procedural clicks/risers/reverb on top) and configure `externalClips`:
   - `offsetSec` to jump directly into the right verse or drop,
   - `fadeIn` / `fadeOut` (`equal-power`, `s-curve`, `exponential`) for clean entries and exits,
   - `crossfadeOutSec` for seamless equal-power (`sin² + cos² = 1`) transitions between sections,
   - `filterAutomation` (e.g. low-pass sweep) to heighten intro tension into the drop.
3. **Inspect beats & emotional arc in Studio**: Run `pnpm dev`, open **`05 Score`** (or click **`+ Import Audio`** to audition candidate tracks live), and verify the detected BPM, beat markers, and amber emotional arc curve. Record the exact musical hit timestamps into `markers[]` in `timeline.ts`.

See [`docs/audio-engine.md`](./audio-engine.md) for the complete `externalClips` and MIR analysis reference.

## 3. Project Directory Contract

Every project folder under `projects/<slug>/` owns six files/directories:

```text
projects/my-product-launch/
├── project.ts        # Exports default `ProjectDefinition` (metadata, stage, shader, film, audio)
├── audio/            # Locked external .mp3 / .wav / .ogg music or SFX files
├── audio.ts          # AudioSpec: 'external' | 'hybrid' | 'procedural', clips, fades, crossfades
├── timeline.ts       # Pure functions: shotAt(t, audio?), cursorLevel(t, audio?), frameAt(t), markers
├── twin/
│   └── index.html    # Standalone HTML/CSS UI clone controlled by window.setDemoTime(t)
└── frames/           # Output of `pnpm capture -- my-product-launch` (PNGs + manifest.json)
```

### Contract Rules

1. **`project.ts` must default-export a `ProjectDefinition`** conforming to [`src/engine/types.ts`](../src/engine/types.ts).
2. **`timeline.ts` must be deterministic and side-effect free**: calling `shotAt(t, audio)` for any `t` in `[0, duration]` in any order (forward, backward, random seek) must always return the exact same `ShotState`. Use `audio.beatPulseAt(t)`, `audio.kickAt(t)`, and `audio.arcAt(t)` to lock visual accents to the track.
3. **`twin/index.html` must expose `window.setDemoTime(t: number)`**:
   - Disable unpredictable real-time CSS animations (`animation-play-state: paused` or drive all transforms/opacity/text from `t`).
   - Size the root viewport to the logical `windowSizePt` declared in `project.ts` (e.g. `1440 × 900`).
4. **Optional procedural fallback**: Implementing `renderFallbackCanvas(ctx, t, width, height)` in `project.ts` ensures the project renders cleanly in Studio even before `frames/` has been captured.

## 4. Build the UI Twin & Capture 4x Frames

Once the music and section timestamps are locked, build `twin/index.html` to hit those exact story beats, then capture high-DPI texture frames:

```bash
pnpm capture -- my-product-launch
```

What the script does:
- Serves `projects/my-product-launch/twin/` locally.
- Opens it in Playwright Chromium at `deviceScaleFactor: 4` (or project `captureScale`).
- Reads `captureSchedule` from your project config (key timestamps + optional animated ranges).
- Calls `window.setDemoTime(t)` for each timestamp, captures crisp PNGs into `projects/my-product-launch/frames/`, and writes `manifest.json`.

> [!TIP]
> You rarely need to capture every single video frame. Capture discrete key states for static or step-changing UI screens (e.g., 10–30 keyframes), and only capture dense 24fps sequences during continuous scrolling or typing segments.

## 5. Choreograph & Tune in Studio

Start the workbench:

```bash
pnpm dev
```

1. Select `my-product-launch` from the top-right project picker (or open `http://localhost:5173/?project=my-product-launch`).
2. Use **`01 Stage`** to inspect camera frustum, path spline, focus plane ring, and scrub the timeline (`Space` to play/pause, `←/→` to step frames, `1–6` to switch views).
3. Use **`02 Macro`**, **`03 Shader`**, and **`04 Passes`** to verify RGB subpixel density, anti-moiré transitions, Circle of Confusion focus plane, bokeh quality, and bloom spill.
4. Use **`05 Score`** and **`06 Mix`** to fine-tune stem balance, fades/crossfades, EBU R128 (`-16 LUFS`) loudness, and export a 24-bit WAV check.
5. Persist final parameter tweaks in `audio.ts`, `timeline.ts`, and `project.ts`.

## 6. Export Final 4K Video + Mastered Audio

Run the deterministic offline render pipeline:

```bash
# Default (1920x1080, 24fps, 256 DoF taps)
pnpm render -- my-product-launch

# Full 4K master
pnpm render -- my-product-launch --width 3840 --height 2160 --fps 24 --dof-taps 256
```

Outputs are written to `renders/my-product-launch/`:
- `output.mp4` — H.264 / AAC high-bitrate master video muxed with the rendered audio.
- `master.wav` — Uncompressed 48 kHz 24-bit stereo soundtrack.
- `frames/` — (Optional, kept when `--keep-frames` is passed).
