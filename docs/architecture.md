# System Architecture

> Document type: **Architecture document**
> Scope: Repository-wide design of the Code-as-Film video framework, component boundaries, state ownership, and execution modes.

## 1. Purpose and Design Goals

Producing cinema-grade UI product videos with traditional workflows breaks down across four boundaries:

1. **Resolution loss on macro shots**: OS screen recordings blur as soon as a camera zooms within millimeters of text or a cursor.
2. **Shader and optical limitations of DOM/CSS 3D**: WebGL cannot directly run custom physical display shaders, depth-of-field bokeh, or linear HDR bloom over live HTML DOM elements.
3. **Slow iteration in offline 3D suites**: Exporting UI video into Blender or After Effects, re-rendering frames on every timing tweak, and re-syncing audio in a separate DAW creates a high-latency loop.
4. **Audio-visual drift**: Manually placing keyframes and sound hits makes camera motion and sound design fall out of sync whenever pacing changes.

This framework solves all four by unifying **Music-First editorial structure**, UI twins, 3D cinematography, film post-processing, and Web Audio mastering inside a single TypeScript + WebGL2 + Web Audio codebase.

### Creative Law: Music First

The soundtrack is the structural spine of every project—never an afterthought:

1. **Lock the track before animating**: Curate a real track from a music library or produce one in a DAW; do not settle for generic placeholder audio.
2. **Sculpt the musical arc first**: Arrange trims, fade-ins/fade-outs, equal-power crossfades, and intro/drop filter sweeps in `audio.ts` until the audio tells the complete emotional story on its own with the screen black.
3. **Derive visual timing from the music**: Extract exact beat onsets, sub-band kick energy, brightness, and macro emotional progression via `musicAnalyzer.ts`, then lock `timeline.ts` section markers, camera cuts, and motion curves to those real musical moments.

### Non-Goals

- General-purpose 3D character/mesh modeling or raytraced global illumination (scenes use minimal geometry plus analytical shaders).
- Keyframe curve editors stored in opaque binary project files (animation is code-first and version-controllable).
- Shipping a specific product's UI inside the core engine (all product-specific UIs belong exclusively under [`projects/`](../projects/)).

## 2. System Context and Data Flow

```mermaid
flowchart LR
  subgraph Project["projects/<slug>/"]
    Twin["twin/index.html<br/>HTML/CSS UI Clone"]
    TL["timeline.ts<br/>shotAt(t) · markers"]
    AUD["audio.ts<br/>stems · modulation"]
    CFG["project.ts<br/>ProjectDefinition"]
  end

  subgraph Capture["Offline Twin Capture"]
    PW1["scripts/capture-twin.mjs<br/>Playwright 4x DPR"]
    PNG["frames/*.png<br/>+ manifest.json"]
  end

  subgraph Engine["src/engine/"]
    STAGE["StageRenderer<br/>Three.js + Window/Surface GLSL"]
    POST["PostProcessPipeline<br/>10-Pass Linear HDR"]
    SYNTH["CinemaAudioEngine<br/>Web Audio / OfflineAudioContext"]
  end

  subgraph Outputs["Execution Modes"]
    STUDIO["src/studio/<br/>Interactive Workbench"]
    RENDER["scripts/render-video.mjs<br/>Virtual Clock → FFmpeg"]
    MP4["renders/<slug>/output.mp4<br/>+ master.wav"]
  end

  Twin --> PW1 --> PNG --> STAGE
  CFG --> STAGE
  TL --> STAGE
  TL --> SYNTH
  AUD --> SYNTH
  STAGE --> POST
  POST --> STUDIO
  SYNTH --> STUDIO
  POST --> RENDER
  SYNTH --> RENDER
  RENDER --> MP4
```

### Dependency Direction Rules

- `src/engine/` **must never** import from `projects/` or `src/studio/`. It defines interfaces and pure rendering/audio machinery.
- `projects/<slug>/` **may** import types and math helpers from `src/engine/`, and **must** remain self-contained so projects can be added, deleted, or copied independently.
- `src/studio/` imports `src/engine/` and the auto-discovery registry [`projects/index.ts`](../projects/index.ts).
- `scripts/` operate externally over the filesystem, Playwright, and FFmpeg, communicating with the browser runtime strictly through the `window.__CINEMA__` deterministic render bridge.

## 3. Single Source of Truth (`timeline.ts`)

Every visual and sonic event is a pure function of time `t` (in seconds, `0 <= t <= duration`):

| Derived Signal | Formula / Owner | Consumers |
| --- | --- | --- |
| Camera pose & lens | `shotAt(t)` → `{ distance, elevation, azimuth, roll, focalLength, focusDistance, dofBlur, target }` | `StageRenderer` (3D camera & focus plane), Studio Inspector |
| Camera linear speed | Central finite difference `d(cameraPos)/dt` in [`src/engine/math.ts`](../src/engine/math.ts) | `CinemaAudioEngine` (drives `Pull` filter cutoff & air sweeps), Studio Timeline Dolly lane |
| Cursor / accent state | `cursorLevel(t)` → `[0, 1]` with hold + phosphor afterglow | `WindowShader` (paints out cursor box without re-capturing textures), Timeline cursor track |
| UI texture index | `frameAt(t)` → keyframe ID or sequence index | `StageRenderer` texture switcher, `capture-twin.mjs` capture schedule |
| Section markers & beats | `markers[]` + `bpm` (`60 BPM` = 1 beat/sec) | Studio timeline, `Ticks` percussion stem scheduler |

Because there are **no manual keyframes**, changing a shot's pull-back timing or easing curve in `timeline.ts` simultaneously updates:
- the 3D camera trajectory,
- the depth-of-field focus plane,
- the audio filter sweep envelope, and
- the exported 4K video and 48kHz audio stems.

## 4. Dual Execution Modes

The exact same engine runs in two modes controlled by URL query parameters (`?project=<slug>&render=1`):

| Dimension | Interactive Studio Mode (default) | Deterministic Offline Render Mode (`?render=1`) |
| --- | --- | --- |
| Clock source | `requestAnimationFrame` delta or user playhead scrub | Explicit `window.__CINEMA__.renderFrame(frameIndex)` (`t = frameIndex / fps`) |
| Viewport | Responsive split workbench with Stage / Film / Macro / Passes / Sound views | Full-bleed lockstep canvas at target output size (e.g. `1920×1080` or `3840×2160`) |
| DoF quality | Interactive tap count (default `48` or `64` Vogel disk taps) | Cinema tap count (`256` golden-angle spiral taps) |
| Audio engine | Live `AudioContext` with real-time `AnalyserNode` and LUFS metering | `OfflineAudioContext(2, sampleRate * duration, sampleRate)` bouncing 32-bit float / 24-bit WAV |
| Fallback textures | Procedural Canvas2D calibration/preview surface if `frames/` is empty | Uses captured 4x PNG sequences when present, or deterministic procedural fallback |

## 5. State Ownership and Lifecycle

- **`ProjectDefinition` (immutable config)**: Owned by each `projects/<slug>/project.ts`. Studio parameter tweaks write into a separate runtime `StudioOverrides` object rather than mutating project definitions in place.
- **WebGL resources (`WebGLRenderTarget`, textures, materials)**: Owned exclusively by `StageRenderer` and `PostProcessPipeline`. Switching projects disposes previous project textures and rebuilds only project-specific resources; `dispose()` frees all GPU memory cleanly.
- **Audio graph (`AudioContext`, scheduled nodes, reverb buffer)**: Owned by `CinemaAudioEngine`. Transport start/seek reconstructs scheduled `AudioBufferSourceNode`/`OscillatorNode` sources from the active offset while keeping persistent bus `GainNode`, `ConvolverNode`, and `AnalyserNode` instances alive.

## 6. Failure Modes and Boundaries

| Failure Source | Behavior | Recovery |
| --- | --- | --- |
| Missing `frames/*.png` capture | Engine falls back to the project's deterministic procedural Canvas2D texture (`renderFallbackCanvas`) so Studio and render pipelines never crash on a fresh clone. | Run `pnpm capture -- <slug>` to populate 4x PNG frames. |
| WebGL2 / `EXT_color_buffer_float` unavailable | Post-process pipeline detects half-float render target support and degrades cleanly to `UnsignedByteType` with a console warning. | Use Chromium / modern WebGL2 GPU driver for full linear HDR half-float fidelity. |
| Audio autoplay blocked before user gesture | Live `AudioContext` stays suspended until play is clicked; `OfflineAudioContext` WAV bounce works without gesture constraints. | Click Play in Studio transport or use offline bounce. |
| Playwright / FFmpeg missing during CLI export | CLI scripts check binaries upfront and exit with an explicit installation command before rendering starts. | Install via `pnpm exec playwright install chromium` or `brew install ffmpeg`. |

## 7. Navigation

- Window GLSL shader & 10-pass post-processing math: [`docs/shaders-and-passes.md`](./shaders-and-passes.md)
- Procedural Web Audio DSP & EBU R128 metering: [`docs/audio-engine.md`](./docs/audio-engine.md)
- Authoring a new project under `projects/`: [`docs/creating-a-project.md`](./docs/creating-a-project.md)
- Engine type contracts: [`src/engine/types.ts`](../src/engine/types.ts)
- Stage renderer entry point: [`src/engine/stage/StageRenderer.ts`](../src/engine/stage/StageRenderer.ts)
- Audio engine entry point: [`src/engine/audio/synthEngine.ts`](../src/engine/audio/synthEngine.ts)
