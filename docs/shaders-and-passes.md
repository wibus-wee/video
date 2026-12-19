# Window Shader & 10-Pass Film Pipeline

> Document type: **Technical reference**
> Scope: Exact shading math, anti-moiré subpixel synthesis, and multi-pass linear HDR post-processing implemented in [`src/engine/stage/windowShader.ts`](../src/engine/stage/windowShader.ts) and [`src/engine/stage/postProcess.ts`](../src/engine/stage/postProcess.ts).

## 1. Window Fragment Shader (`WINDOW_FRAGMENT`)

The UI window is a single flat `PlaneGeometry` lying on the `Y = 0` plane (or tilted per project), scaled in logical points (e.g. `1440 × 900 pt`). Visual photorealism comes entirely from the fragment shader pipeline below:

```mermaid
flowchart LR
  TEX["Twin Frame Texture<br/>4x PNG · Mip bias -0.35"] --> PAINT["Paint Out Cursor<br/>Box + 2.5px neighbor sample"]
  BLINK["cursorLevel(t)<br/>500ms hold + 26ms afterglow"] --> PAINT
  UV["Display Pixels<br/>floor(uv · 2880×1800) + 0.5"] --> SUB["Subpixel Mask<br/>R·G·B stripes · ~3.4x gain"]
  UV --> DETAIL["Detail Factor<br/>1 - smoothstep(0.1, 0.3, fwidth(px))"]
  PAINT --> SUB
  PAINT --> MIX["Mix<br/>Smooth vs Subpixel"]
  SUB --> MIX
  DETAIL --> MIX
  MIX --> GLASS["Glass Composite<br/>Light Pool + Fresnel + Rim"]
  POOL["Gaussian Light Pool"] --> GLASS
  FRES["Fresnel pow(1-N·V, 4)"] --> GLASS
  GLASS --> OUT["Linear HalfFloat Output<br/>RGB = HDR · Alpha = Camera Distance"]
```

### 1.1 Display Pixel Quantization

Logical window coordinates `(widthPt, heightPt)` are scaled by physical Retina pixel density (default `2 px / pt`, e.g., `2880 × 1800` physical display pixels):

```glsl
vec2 pxCoord = vUv * uDisplayPixels;          // e.g. uDisplayPixels = vec2(2880.0, 1800.0)
vec2 cell    = floor(pxCoord);
vec2 cellUv  = (cell + 0.5) / uDisplayPixels; // quantized pixel center
vec2 frac    = fract(pxCoord);                // [0, 1) position inside a single display pixel
vec2 footprint = fwidth(pxCoord);             // screen-space derivative (display px per output px)
```

### 1.2 Shader-Driven Cursor Paint-Out (`Paint out cursor`)

To avoid capturing duplicate UI screenshots for cursor-on and cursor-off states while still achieving continuous sub-frame phosphor decay:

- The UI twin renders its cursor **lit in every captured frame** (when cursor masking is enabled).
- A normalized or point-space bounding box (`uCursorBox = vec4(x, y, w, h)`) identifies the cursor region.
- When `uCursorLevel < 1.0`, pixels inside the box sample background pixels shifted `2.5 display px` to the right and blend smoothly by `uCursorLevel`.
- Projects without a blinking cursor simply set `cursorBox.z <= 0.0` to bypass the branch.

### 1.3 Physical RGB Subpixel Stripe Mask

Within each display pixel's `frac` coordinates, three vertical phosphor/LCD subpixel stripes (`R`, `G`, `B`) are carved with inter-stripe gap `uSubpixelGap` (default `0.055`) and vertical active row bounds `[0.07, 0.93]`:

```glsl
// Vertical row active window
float rowMask = smoothstep(0.05, 0.09, frac.y) * (1.0 - smoothstep(0.91, 0.95, frac.y));

// Horizontal R / G / B thirds with gap
float third = 1.0 / 3.0;
float halfGap = uSubpixelGap * 0.5;
float rMask = band(frac.x, 0.0 + halfGap,     third - halfGap);
float gMask = band(frac.x, third + halfGap,   2.0 * third - halfGap);
float bMask = band(frac.x, 2.0 * third + halfGap, 1.0 - halfGap);

vec3 stripeMask = vec3(rMask, gMask, bMask) * rowMask;
```

**Energy conservation**: Because the black matrix gaps absorb ~70% of the pixel area, the masked color is boosted by `uSubpixelGain` (`≈ 1 / fillFactor ≈ 3.4x`), plus a subtle `uGlassGlow` (`0.06`) bleed representing internal light scatter inside the cover glass:

```glsl
vec3 subpixelLit = linearCellColor * (stripeMask * uSubpixelGain + uGlassGlow);
```

### 1.4 Anti-Moiré Adaptive Blending (`Detail`)

Rendering high-frequency subpixel stripes when a display pixel shrinks smaller than ~3 screen pixels causes severe aliasing and shimmer during camera pull-backs. The `Detail` node measures screen-space pixel footprint with `fwidth`:

```glsl
float pxFootprint = max(footprint.x, footprint.y);
float detailFac = 1.0 - smoothstep(0.10, 0.30, pxFootprint);
vec3 surfaceColor = mix(linearSmoothColor, subpixelLit, detailFac * uSubpixelEnabled);
```

- **Macro close-up** (`pxFootprint < 0.10`): `detailFac = 1.0`, exposing crisp physical R/G/B subpixels.
- **Mid / Wide shot** (`pxFootprint > 0.30`): `detailFac = 0.0`, smoothly crossfading into mip-biased (`-0.35`) filtered texture sampling with zero shimmer.

### 1.5 Analytical Lighting, Fresnel Glass, and Depth-in-Alpha

No shadow maps or heavy multi-light PBR passes are required:

- **Gaussian Light Pool**: A 2D analytical Gaussian centered at `uLightCenter` (e.g. `(-260, 200) pt`) with spread `uLightSigma` (`620 pt`) modulates luminance across the window (`mix(0.85, 1.08, exp(-d2 / (2 * sigma^2)))`), giving natural overhead studio falloff.
- **Fresnel Sheen**: `pow(1.0 - max(dot(N, V), 0.0), 4.0) * uGlassSheen` adds physical glass glancing reflections as the camera lowers toward grazing angles.
- **Window Rim**: Distance to the quad edge in logical points adds a crisp `1.6 pt` anodized bezel highlight (`uRimStrength`).
- **Linear HDR + Depth Output**:
  ```glsl
  float camDist = length(uCameraPos - vWorldPos);
  gl_FragColor = vec4(emissionLinear, camDist);
  ```
  Packing `camDist` into `.a` of a `HalfFloatType` (16-bit float) render target gives the Depth of Field pass exact Euclidean lens distance with zero depth-buffer precision quantization or extra G-buffer passes.

## 2. Analytical Stage Surface Shader (`surfaceShader.ts`)

The dark studio floor (`Surface`) surrounding the window computes:
1. Soft rectangular contact shadow directly under the window footprint using a signed box distance falloff.
2. Matching overhead Gaussian key-light pool falloff so the window and floor share one unified virtual light source.
3. Euclidean lens distance packed into `.a` so the floor participates seamlessly in the same Depth of Field pass.

## 3. 10-Pass Film Post-Processing Pipeline (`postProcess.ts`)

All post-processing operates in **linear light** on `THREE.HalfFloatType` RGBA render targets until the final sRGB conversion in Pass 10.

| Pass | Name | Resolution | Operation |
| --- | --- | --- | --- |
| **Pass 1** | **Scene** | Full | Render Window + Surface into linear HDR `sceneRT` (`RGB = linear radiance`, `A = lens distance`). |
| **Pass 2** | **Depth of Field** | Full | Compute Circle of Confusion from `A` relative to `uFocusDistance` and `uFocusTolerance` (`±1.2%`), clamped to `uMaxBlur` (`4.5%` of frame height). Gather weighted samples on a **golden-angle Vogel disk spiral** (`angle = i * 2.39996323`, `radius = sqrt((i + 0.5) / N)`). `N = 48..64` interactively, `N = 256` offline. |
| **Pass 3** | **Bloom Extract** | 1/4 | Downsample DoF result and soft-threshold highlights per channel (preserving saturated hues on glowing UI accents). |
| **Pass 4–9** | **Bloom Blur (3× H+V)** | 1/4 | Three rounds of separable horizontal + vertical 9-tap Gaussian blur (`6 passes`, Passes 4–9) for wide, smooth optical halation without banding. |
| **Pass 10** | **Final Film Grade** | Full | Combine DoF + `uBloomIntensity * bloom`, apply `uExposure`, soft filmic highlight shoulder (`knee = 0.70`), radial optical `uVignette`, linear-to-sRGB encoding, and subtle temporal/spatial `uGrain`. |

### Filmic Shoulder Curve

Instead of hard clipping HDR values `> 1.0`, each channel passes through a smooth soft-knee compression above `knee` (`0.70`):

```glsl
vec3 filmicShoulder(vec3 x, float knee) {
  vec3 over = max(x - knee, 0.0);
  vec3 compressed = knee + (1.0 - knee) * (over / (over + (1.0 - knee)));
  return mix(x, compressed, step(knee, x));
}
```

This keeps dark UI backgrounds rich and contrasty while letting bright cursors, prompts, and specular glass edges roll off gracefully like motion-picture stock.

### Diagnostic Pass Inspection

`PostProcessPipeline` exposes `inspectMode` (`'final' | 'scene' | 'depth' | 'coc' | 'dof' | 'bloom' | 'macro-split'`) so the Studio workbench can render live 6-pass grids and macro pixel/subpixel split comparisons from the exact same GPU targets.
