import * as THREE from 'three';
import { defaultCursorBlink, focalLengthToFovDeg, sphericalCameraPosition } from '../math';
import type {
  AudioAnalysis,
  BackdropState,
  FrameManifest,
  InspectPassMode,
  LayerVisibility,
  ProjectDefinition,
  ShotState,
  StudioOverrides,
} from '../types';
import {
  BACKDROP_FRAGMENT_SHADER,
  BACKDROP_KIND_INT,
  BACKDROP_VERTEX_SHADER,
  resolveSceneAt,
} from './backdropShader';
import { PostProcessPipeline } from './postProcess';
import { SURFACE_FRAGMENT_SHADER, SURFACE_VERTEX_SHADER } from './surfaceShader';
import { WINDOW_FRAGMENT_SHADER, WINDOW_VERTEX_SHADER } from './windowShader';

export type StageViewportMode = 'film' | 'stage' | 'passes-grid';

export interface StageOrbitState {
  azimuthDeg: number;
  elevationDeg: number;
  distance: number;
  target: THREE.Vector3;
}

export interface ScreenAnchor {
  /** Normalized [0..1] X from left edge of viewport. */
  x: number;
  /** Normalized [0..1] Y from top edge of viewport. */
  y: number;
  visible: boolean;
}

export interface StageCalloutAnchors {
  filmCamera: ScreenAnchor;
  keyLight: ScreenAnchor;
  surface: ScreenAnchor;
  tick1: ScreenAnchor;
  focus: ScreenAnchor;
  frameEdge: ScreenAnchor;
  windowCorner: ScreenAnchor;
  axisOrigin: ScreenAnchor;
  axisX: ScreenAnchor;
  axisY: ScreenAnchor;
  axisZ: ScreenAnchor;
}

export interface RenderFrameOptions {
  viewportMode?: StageViewportMode;
  inspectMode?: InspectPassMode;
  overrides?: Partial<StudioOverrides>;
  stageOrbit?: StageOrbitState;
  passesGapPx?: number;
  audioAnalysis?: AudioAnalysis | null;
  layerVisibility?: Partial<LayerVisibility>;
  backdropOverride?: Partial<BackdropState> | null;
}

/**
 * Core Three.js + GLSL Cinema Stage Renderer.
 * Owns the window quad, analytical floor, film camera, optional Blender-style
 * stage helpers (frustum, camera path spline, focus ring, key-light pool),
 * captured texture sequence cache, and 10-pass HDR post-processing pipeline.
 */
export class StageRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly filmCamera: THREE.PerspectiveCamera;
  private readonly stageCamera: THREE.PerspectiveCamera;
  private readonly postProcess: PostProcessPipeline;

  private project: ProjectDefinition;
  private windowMesh: THREE.Mesh;
  private windowMaterial: THREE.ShaderMaterial;
  private surfaceMesh: THREE.Mesh;
  private surfaceMaterial: THREE.ShaderMaterial;

  // Procedural full-screen atmospheric backdrop (Aurora / Halftone / Cosmic Horizon)
  private readonly backdropScene = new THREE.Scene();
  private readonly backdropCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly backdropGeometry = new THREE.PlaneGeometry(2, 2);
  private readonly backdropMaterial: THREE.ShaderMaterial;
  private readonly backdropMesh: THREE.Mesh;

  // Stage-overview visual helpers (hidden automatically in film / offline render mode)
  private readonly helperGroup = new THREE.Group();
  private frustumLine: THREE.LineSegments;
  private pathLine: THREE.Line;
  private focusRing: THREE.LineLoop;
  private focusCross: THREE.LineSegments;
  private keyLightRing: THREE.LineLoop;
  private keyLightDropLine: THREE.Line;
  private cameraAnchorDot: THREE.Mesh;

  // Texture sources: captured PNG frames or deterministic procedural Canvas2D fallback
  private readonly fallbackCanvas: HTMLCanvasElement;
  private readonly fallbackCtx: CanvasRenderingContext2D;
  private readonly fallbackTexture: THREE.CanvasTexture;
  private readonly loadedTextures = new Map<string, THREE.Texture>();
  private manifest: FrameManifest | null = null;
  private lastFallbackTime = -999;

  private width: number;
  private height: number;
  private pixelRatio: number;

  constructor(
    canvas: HTMLCanvasElement,
    project: ProjectDefinition,
    width: number,
    height: number,
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
  ) {
    this.project = project;
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.pixelRatio = pixelRatio;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.setClearColor(0x0b0b0c, 1);

    this.filmCamera = new THREE.PerspectiveCamera(34, this.width / this.height, 2, 12000);
    this.stageCamera = new THREE.PerspectiveCamera(36, this.width / this.height, 5, 16000);

    this.postProcess = new PostProcessPipeline(
      this.renderer,
      this.width * this.pixelRatio,
      this.height * this.pixelRatio
    );

    // High-resolution procedural Canvas2D fallback (2x logical size)
    this.fallbackCanvas = document.createElement('canvas');
    this.fallbackCanvas.width = Math.round(project.windowShader.sizePt.x * 2);
    this.fallbackCanvas.height = Math.round(project.windowShader.sizePt.y * 2);
    const ctx = this.fallbackCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context for fallback window texture.');
    }
    this.fallbackCtx = ctx;
    this.fallbackTexture = new THREE.CanvasTexture(this.fallbackCanvas);
    this.fallbackTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.fallbackTexture.magFilter = THREE.LinearFilter;
    this.fallbackTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.fallbackTexture.generateMipmaps = true;

    // Window quad lying flat on Y = 0
    this.windowMaterial = this.createWindowMaterial(project);
    const winGeo = new THREE.PlaneGeometry(
      project.windowShader.sizePt.x,
      project.windowShader.sizePt.y
    );
    winGeo.rotateX(-Math.PI / 2);
    this.windowMesh = new THREE.Mesh(winGeo, this.windowMaterial);
    this.scene.add(this.windowMesh);

    // Analytical studio floor slightly below window
    this.surfaceMaterial = this.createSurfaceMaterial(project);
    const floorGeo = new THREE.PlaneGeometry(9000, 9000);
    floorGeo.rotateX(-Math.PI / 2);
    this.surfaceMesh = new THREE.Mesh(floorGeo, this.surfaceMaterial);
    this.surfaceMesh.position.y = -1.5;
    this.scene.add(this.surfaceMesh);

    // Procedural atmospheric backdrop shader (Aurora / Halftone / Cosmic Horizon)
    this.backdropMaterial = new THREE.ShaderMaterial({
      vertexShader: BACKDROP_VERTEX_SHADER,
      fragmentShader: BACKDROP_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uKind: { value: 0 },
        uBaseColor: { value: new THREE.Color('#080809') },
        uPrimaryColor: { value: new THREE.Color('#4c8df6') },
        uSecondaryColor: { value: new THREE.Color('#e6f0ff') },
        uTime: { value: 0 },
        uSpeed: { value: 1 },
        uIntensity: { value: 1 },
        uHalftoneDensity: { value: 72 },
        uHorizonOffset: { value: -0.15 },
        uAspect: { value: this.width / this.height },
        uEnergy: { value: 0 },
        uBeatPulse: { value: 0 },
        uArc: { value: 0 },
        uFarDepth: { value: 3600 },
        uTransitionFlash: { value: 0 },
        uTransitionDim: { value: 1 },
      },
    });
    this.backdropMesh = new THREE.Mesh(this.backdropGeometry, this.backdropMaterial);
    this.backdropScene.add(this.backdropMesh);

    // Build Blender-style Stage Overview helpers
    this.frustumLine = this.createFrustumHelper();
    this.pathLine = this.createCameraPathHelper(project);
    this.focusRing = this.createCircleHelper(1, 96, 0xeae6df, 0.72, true);
    this.focusCross = this.createCrossHelper(36, 0xeae6df);
    this.keyLightRing = this.createCircleHelper(75, 48, 0xf2d091, 0.85, false);
    this.keyLightDropLine = this.createKeyLightDropHelper(project);
    this.cameraAnchorDot = new THREE.Mesh(
      new THREE.SphereGeometry(14, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xff5a36 })
    );

    this.helperGroup.add(
      this.frustumLine,
      this.pathLine,
      this.focusRing,
      this.focusCross,
      this.keyLightRing,
      this.keyLightDropLine,
      this.cameraAnchorDot
    );
    this.positionKeyLightHelpers(project);
    this.scene.add(this.helperGroup);
  }

  private createWindowMaterial(project: ProjectDefinition): THREE.ShaderMaterial {
    const cfg = project.windowShader;
    const displayW = cfg.sizePt.x * cfg.densityPxPerPt;
    const displayH = cfg.sizePt.y * cfg.densityPxPerPt;
    const box = cfg.cursorBoxPt ?? [0, 0, 0, 0];

    return new THREE.ShaderMaterial({
      vertexShader: WINDOW_VERTEX_SHADER,
      fragmentShader: WINDOW_FRAGMENT_SHADER,
      uniforms: {
        uMap: { value: this.fallbackTexture },
        uWindowSizePt: { value: new THREE.Vector2(cfg.sizePt.x, cfg.sizePt.y) },
        uDisplayPixels: { value: new THREE.Vector2(displayW, displayH) },
        uMipBias: { value: cfg.mipBias },
        uSubpixelEnabled: { value: cfg.subpixelEnabled ? 1.0 : 0.0 },
        uSubpixelGap: { value: cfg.subpixelGap },
        uSubpixelRows: { value: new THREE.Vector2(cfg.subpixelRows[0], cfg.subpixelRows[1]) },
        uSubpixelGain: { value: cfg.subpixelGain },
        uGlassGlow: { value: cfg.glassGlow },
        uCursorBoxPt: { value: new THREE.Vector4(box[0], box[1], box[2], box[3]) },
        uCursorLevel: { value: 1.0 },
        uLightCenterPt: { value: new THREE.Vector2(cfg.lightCenterPt.x, cfg.lightCenterPt.y) },
        uLightSigmaPt: { value: cfg.lightSigmaPt },
        uLightRange: { value: new THREE.Vector2(cfg.lightRange[0], cfg.lightRange[1]) },
        uGlassSheen: { value: cfg.glassSheen },
        uRimWidthPt: { value: cfg.rim.widthPt },
        uRimIntensity: { value: cfg.rim.intensity },
        uCornerRadiusPt: { value: cfg.cornerRadiusPt },
        uOpacity: { value: 1.0 },
        uTransparentMode: { value: cfg.transparent ? 1.0 : 0.0 },
        uMacroSplitMode: { value: 0.0 },
        uMacroSplitPos: { value: 0.5 },
        uViewportSize: {
          value: new THREE.Vector2(this.width * this.pixelRatio, this.height * this.pixelRatio),
        },
      },
    });
  }

  private createSurfaceMaterial(project: ProjectDefinition): THREE.ShaderMaterial {
    const cfg = project.windowShader;
    return new THREE.ShaderMaterial({
      vertexShader: SURFACE_VERTEX_SHADER,
      fragmentShader: SURFACE_FRAGMENT_SHADER,
      uniforms: {
        uWindowSizePt: { value: new THREE.Vector2(cfg.sizePt.x, cfg.sizePt.y) },
        uCornerRadiusPt: { value: cfg.cornerRadiusPt },
        uLightCenterPt: { value: new THREE.Vector2(cfg.lightCenterPt.x, cfg.lightCenterPt.y) },
        uLightSigmaPt: { value: cfg.lightSigmaPt },
        uGridOpacity: { value: 0.0 },
        uOpacity: { value: 1.0 },
      },
    });
  }

  private createFrustumHelper(): THREE.LineSegments {
    const geometry = new THREE.BufferGeometry();
    // 16 segments (32 vertices): 4 near->far edges, 4 near loop, 4 far loop, 4 origin->near rays
    const positions = new Float32Array(32 * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: 0xff5a36,
      transparent: true,
      opacity: 0.85,
    });
    return new THREE.LineSegments(geometry, material);
  }

  private createCameraPathHelper(project: ProjectDefinition): THREE.Line {
    const samples = 140;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= samples; i++) {
      const t = (i / samples) * project.timeline.duration;
      const p = sphericalCameraPosition(project.timeline.shotAt(t));
      pts.push(new THREE.Vector3(p.x, p.y, p.z));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
    });
    return new THREE.Line(geo, mat);
  }

  private createCircleHelper(
    radius: number,
    segments: number,
    color: number,
    opacity: number,
    dashed = false
  ): THREE.LineLoop {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = dashed
      ? new THREE.LineDashedMaterial({
          color,
          transparent: true,
          opacity,
          dashSize: 0.14,
          gapSize: 0.1,
        })
      : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    const loop = new THREE.LineLoop(geo, mat);
    if (dashed) loop.computeLineDistances();
    return loop;
  }

  private createCrossHelper(size: number, color: number): THREE.LineSegments {
    const half = size * 0.5;
    const pts = [
      new THREE.Vector3(-half, 2, 0),
      new THREE.Vector3(half, 2, 0),
      new THREE.Vector3(0, 2, -half),
      new THREE.Vector3(0, 2, half),
    ];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color });
    return new THREE.LineSegments(geo, mat);
  }

  private createKeyLightDropHelper(project: ProjectDefinition): THREE.Line {
    const c = project.windowShader.lightCenterPt;
    const pts = [new THREE.Vector3(c.x, 950, -c.y), new THREE.Vector3(c.x, 2, -c.y)];
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineDashedMaterial({
      color: 0xf2d091,
      dashSize: 18,
      gapSize: 14,
      transparent: true,
      opacity: 0.65,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    return line;
  }

  private positionKeyLightHelpers(project: ProjectDefinition): void {
    const c = project.windowShader.lightCenterPt;
    this.keyLightRing.position.set(c.x, 950, -c.y);
  }

  /**
   * Attempts to load captured 4x PNG frames from `projects/<id>/frames/manifest.json`.
   * Silently falls back to deterministic Canvas2D rendering if not yet captured.
   */
  public async loadCapturedFrames(manifest?: FrameManifest | null): Promise<number> {
    this.clearLoadedTextures();
    this.manifest = null;

    if (!manifest || !manifest.frames) return 0;
    this.manifest = manifest;

    try {

      const loader = new THREE.TextureLoader();
      const entries = Object.entries(manifest.frames);
      await Promise.all(
        entries.map(async ([key, filename]) => {
          const url = `/projects/${this.project.id}/frames/${filename}`;
          try {
            const tex = await loader.loadAsync(url);
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
            tex.generateMipmaps = true;
            tex.needsUpdate = true;
            this.loadedTextures.set(key, tex);
          } catch {
            // Skip missing individual frame file
          }
        })
      );

      return this.loadedTextures.size;
    } catch {
      return 0;
    }
  }

  public getCapturedFrameCount(): number {
    return this.loadedTextures.size;
  }

  public setProject(project: ProjectDefinition): void {
    this.project = project;
    this.clearLoadedTextures();
    this.manifest = null;
    this.lastFallbackTime = -999;

    // Rebuild window geometry & material
    this.windowMesh.geometry.dispose();
    const winGeo = new THREE.PlaneGeometry(
      project.windowShader.sizePt.x,
      project.windowShader.sizePt.y
    );
    winGeo.rotateX(-Math.PI / 2);
    this.windowMesh.geometry = winGeo;

    this.windowMaterial.dispose();
    this.windowMaterial = this.createWindowMaterial(project);
    this.windowMesh.material = this.windowMaterial;

    this.surfaceMaterial.dispose();
    this.surfaceMaterial = this.createSurfaceMaterial(project);
    this.surfaceMesh.material = this.surfaceMaterial;

    // Resize fallback canvas
    this.fallbackCanvas.width = Math.round(project.windowShader.sizePt.x * 2);
    this.fallbackCanvas.height = Math.round(project.windowShader.sizePt.y * 2);

    // Rebuild camera path & key light drop line
    this.helperGroup.remove(this.pathLine, this.keyLightDropLine);
    this.pathLine.geometry.dispose();
    this.keyLightDropLine.geometry.dispose();
    this.pathLine = this.createCameraPathHelper(project);
    this.keyLightDropLine = this.createKeyLightDropHelper(project);
    this.helperGroup.add(this.pathLine, this.keyLightDropLine);
    this.positionKeyLightHelpers(project);
  }

  public resize(width: number, height: number, pixelRatio = this.pixelRatio): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (w === this.width && h === this.height && pixelRatio === this.pixelRatio) return;

    this.width = w;
    this.height = h;
    this.pixelRatio = pixelRatio;

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);

    const aspect = w / h;
    this.filmCamera.aspect = aspect;
    this.filmCamera.updateProjectionMatrix();
    this.stageCamera.aspect = aspect;
    this.stageCamera.updateProjectionMatrix();

    const rtW = Math.max(1, Math.floor(w * pixelRatio));
    const rtH = Math.max(1, Math.floor(h * pixelRatio));
    this.postProcess.resize(rtW, rtH);
    this.windowMaterial.uniforms.uViewportSize.value.set(rtW, rtH);
    this.backdropMaterial.uniforms.uAspect.value = aspect;
  }

  private applyFilmCamera(shot: ShotState): void {
    const pos = sphericalCameraPosition(shot);
    this.filmCamera.fov = focalLengthToFovDeg(shot.focalLengthMm);
    this.filmCamera.near = Math.max(2, Math.min(shot.distance * 0.05, 40));
    this.filmCamera.far = Math.max(6000, shot.distance * 6);
    this.filmCamera.updateProjectionMatrix();

    this.filmCamera.position.set(pos.x, pos.y, pos.z);
    this.filmCamera.up.set(0, 1, 0);
    this.filmCamera.lookAt(shot.target.x, shot.target.y, shot.target.z);

    if (Math.abs(shot.rollDeg) > 1e-4) {
      this.filmCamera.rotateZ((shot.rollDeg * Math.PI) / 180);
    }
    this.filmCamera.updateMatrixWorld(true);
  }

  private updateStageHelpers(shot: ShotState): void {
    const cam = this.filmCamera;
    const origin = cam.position.clone();
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);

    const fovRad = (cam.fov * Math.PI) / 180;
    const nearD = Math.min(Math.max(shot.distance * 0.14, 30), 210);
    const farD = Math.max(shot.distance * 1.15, nearD + 80);

    const nearH = Math.tan(fovRad / 2) * nearD;
    const nearW = nearH * cam.aspect;
    const farH = Math.tan(fovRad / 2) * farD;
    const farW = farH * cam.aspect;

    const corner = (d: number, w: number, h: number) =>
      origin
        .clone()
        .addScaledVector(forward, d)
        .addScaledVector(right, w)
        .addScaledVector(up, h);

    const nTL = corner(nearD, -nearW, nearH);
    const nTR = corner(nearD, nearW, nearH);
    const nBR = corner(nearD, nearW, -nearH);
    const nBL = corner(nearD, -nearW, -nearH);

    const fTL = corner(farD, -farW, farH);
    const fTR = corner(farD, farW, farH);
    const fBR = corner(farD, farW, -farH);
    const fBL = corner(farD, -farW, -farH);

    const segs = [
      // Origin -> Near box (camera body pyramid)
      origin, nTL, origin, nTR, origin, nBR, origin, nBL,
      // Near rectangle
      nTL, nTR, nTR, nBR, nBR, nBL, nBL, nTL,
      // Near -> Far view cone
      nTL, fTL, nTR, fTR, nBR, fBR, nBL, fBL,
      // Far rectangle
      fTL, fTR, fTR, fBR, fBR, fBL, fBL, fTL,
    ];

    const attr = this.frustumLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < segs.length; i++) {
      attr.setXYZ(i, segs[i].x, segs[i].y, segs[i].z);
    }
    attr.needsUpdate = true;

    this.cameraAnchorDot.position.copy(origin);

    const ringRadius = Math.max(45, Math.min(shot.distance * 0.42, 520));
    this.focusRing.position.set(shot.target.x, shot.target.y + 3, shot.target.z);
    this.focusRing.scale.set(ringRadius, 1, ringRadius);
    this.focusCross.position.set(shot.target.x, shot.target.y + 3, shot.target.z);
  }

  private resolveTextureAt(t: number, audioAnalysis?: AudioAnalysis | null): THREE.Texture {
    if (this.manifest && this.loadedTextures.size > 0 && this.project.timeline.frameAt) {
      const key = this.project.timeline.frameAt(t, audioAnalysis);
      const exact = this.loadedTextures.get(key);
      if (exact) return exact;
      const first = this.loadedTextures.values().next().value;
      if (first) return first;
    }

    // Deterministic procedural fallback canvas
    if (Math.abs(t - this.lastFallbackTime) > 1e-4) {
      this.lastFallbackTime = t;
      if (this.project.renderFallbackCanvas) {
        this.project.renderFallbackCanvas(
          this.fallbackCtx,
          t,
          this.fallbackCanvas.width,
          this.fallbackCanvas.height
        );
      } else {
        this.drawGenericCalibrationCard(
          this.fallbackCtx,
          t,
          this.fallbackCanvas.width,
          this.fallbackCanvas.height
        );
      }
      this.fallbackTexture.needsUpdate = true;
    }

    return this.fallbackTexture;
  }

  private drawGenericCalibrationCard(
    ctx: CanvasRenderingContext2D,
    t: number,
    w: number,
    h: number
  ): void {
    ctx.fillStyle = '#0d0e12';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    const step = 120;
    for (let x = 0; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    ctx.fillStyle = '#f4f4f6';
    ctx.font = '600 96px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(this.project.name, 140, 260);
    ctx.fillStyle = '#ff5a36';
    ctx.font = '500 54px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`t = ${t.toFixed(3)}s`, 140, 350);
  }

  public renderAt(t: number, options: RenderFrameOptions = {}): ShotState {
    const viewportMode = options.viewportMode ?? 'film';
    const inspectMode = options.inspectMode ?? 'final';
    const overrides = options.overrides ?? {};
    const audioAnalysis = options.audioAnalysis ?? null;
    const vis = options.layerVisibility ?? {};
    const showBackdrop = vis.backdrop !== false;
    const showWindow = vis.window !== false;

    const sceneState = resolveSceneAt(this.project.timeline, t);
    const activeBackdrop: BackdropState = options.backdropOverride
      ? { ...sceneState.backdrop, ...options.backdropOverride }
      : sceneState.backdrop;
    const isAtmosphericBackdrop = activeBackdrop.kind !== 'dark-desk';

    const shot = this.project.timeline.shotAt(t, audioAnalysis);
    const cursorLevel = this.project.timeline.cursorLevel
      ? this.project.timeline.cursorLevel(t, audioAnalysis)
      : defaultCursorBlink(t, this.project.timeline.bpm);

    const activeTexture = this.resolveTextureAt(t, audioAnalysis);
    const opacity = (shot.sceneOpacity ?? 1) * sceneState.transitionDim;

    this.windowMesh.visible = showWindow && opacity > 0.002;
    this.windowMaterial.uniforms.uMap.value = activeTexture;
    this.windowMaterial.uniforms.uCursorLevel.value = cursorLevel;
    this.windowMaterial.uniforms.uOpacity.value = opacity;
    this.windowMaterial.uniforms.uSubpixelEnabled.value =
      (overrides.subpixelEnabled ?? this.project.windowShader.subpixelEnabled) ? 1.0 : 0.0;
    this.windowMaterial.uniforms.uMacroSplitMode.value = inspectMode === 'macro-split' ? 1.0 : 0.0;
    this.windowMaterial.uniforms.uMacroSplitPos.value = overrides.macroSplitPosition ?? 0.5;

    this.surfaceMesh.visible = showBackdrop && (!isAtmosphericBackdrop || viewportMode === 'stage');
    this.surfaceMaterial.uniforms.uOpacity.value = opacity;
    this.surfaceMaterial.uniforms.uGridOpacity.value = viewportMode === 'stage' ? 0.45 : 0.0;

    this.applyFilmCamera(shot);

    if (viewportMode === 'stage') {
      this.helperGroup.visible = true;
      this.updateStageHelpers(shot);

      const orbit = options.stageOrbit ?? {
        azimuthDeg: -36,
        elevationDeg: 34,
        distance: 2350,
        target: new THREE.Vector3(0, 60, 0),
      };
      const elev = (orbit.elevationDeg * Math.PI) / 180;
      const azim = (orbit.azimuthDeg * Math.PI) / 180;
      const horiz = orbit.distance * Math.cos(elev);
      this.stageCamera.position.set(
        orbit.target.x + horiz * Math.sin(azim),
        orbit.target.y + orbit.distance * Math.sin(elev),
        orbit.target.z + horiz * Math.cos(azim)
      );
      this.stageCamera.lookAt(orbit.target);
      this.stageCamera.updateMatrixWorld(true);

      // Render crisp stage overview directly (no DoF blur on the 3D workbench view)
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.stageCamera);
      return shot;
    }

    // Film / Offline / Pass Inspection mode: full 10-pass linear HDR pipeline
    this.helperGroup.visible = false;

    // Pass 1: Render linear HDR backdrop (when atmospheric) + 3D scene + lens distance in Alpha
    this.renderer.setRenderTarget(this.postProcess.sceneRT);
    this.renderer.clear();

    if (showBackdrop && isAtmosphericBackdrop) {
      const bm = this.backdropMaterial.uniforms;
      bm.uKind.value = BACKDROP_KIND_INT[activeBackdrop.kind];
      bm.uBaseColor.value.set(activeBackdrop.baseColor);
      bm.uPrimaryColor.value.set(activeBackdrop.primaryColor);
      bm.uSecondaryColor.value.set(activeBackdrop.secondaryColor);
      bm.uTime.value = t;
      bm.uSpeed.value = activeBackdrop.speed ?? 1.0;
      bm.uIntensity.value = activeBackdrop.intensity ?? 1.0;
      bm.uHalftoneDensity.value = activeBackdrop.halftoneDensity ?? 72;
      bm.uHorizonOffset.value = activeBackdrop.horizonOffset ?? -0.15;
      bm.uEnergy.value = audioAnalysis ? audioAnalysis.energyAt(t) : 0.35;
      bm.uBeatPulse.value = audioAnalysis ? audioAnalysis.beatPulseAt(t, 0.16) : 0.0;
      bm.uArc.value = audioAnalysis ? audioAnalysis.arcAt(t) : 0.45;
      bm.uFarDepth.value = Math.max(2400, shot.distance * 2.8);
      bm.uTransitionFlash.value = sceneState.transitionFlash;
      bm.uTransitionDim.value = sceneState.transitionDim;

      const prevAutoClear = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.render(this.backdropScene, this.backdropCamera);
      this.renderer.clearDepth();
      this.renderer.render(this.scene, this.filmCamera);
      this.renderer.autoClear = prevAutoClear;
    } else {
      this.renderer.render(this.scene, this.filmCamera);
    }

    // Passes 2-10: DoF -> 1/4 Bloom (x3 H+V) -> Filmic Grade (or 3x2 Passes Grid)
    const film = this.project.film;
    const isLightCut = activeBackdrop.kind === 'solid-light';
    const postParams = {
      focusDistance: shot.focusDistance ?? shot.distance,
      focusTolerance: film.focusTolerance,
      blurScale: isLightCut ? 0 : shot.dofBlur * (overrides.dofBlurMultiplier ?? 1.0),
      maxBlurFraction: film.maxBlurFraction,
      dofTaps: overrides.dofTaps ?? 48,
      exposure: isLightCut ? 1.02 : (overrides.exposure ?? film.exposure),
      bloomIntensity: isLightCut ? 0.08 : (overrides.bloom ?? film.bloom),
      bloomThreshold: film.bloomThreshold,
      shoulderKnee: isLightCut ? 0.96 : film.shoulderKnee,
      vignette: isLightCut ? 0.0 : (overrides.vignette ?? film.vignette),
      grain: isLightCut ? 0.008 : (overrides.grain ?? film.grain),
      time: t,
      inspectMode,
      macroSplitPos: overrides.macroSplitPosition ?? 0.5,
    };

    if (viewportMode === 'passes-grid') {
      this.postProcess.executeSixPassGrid(
        this.renderer,
        postParams,
        this.width,
        this.height,
        options.passesGapPx ?? 8
      );
      return shot;
    }

    this.postProcess.executePasses(this.renderer, postParams);

    return shot;
  }

  /**
   * Projects key 3D stage landmarks into normalized [0..1] screen coordinates
   * so SVG leader-line callouts track live 3D camera orbit and timeline scrubbing.
   */
  public getStageCalloutAnchors(t: number): StageCalloutAnchors {
    const projectPt = (v: THREE.Vector3): ScreenAnchor => {
      const p = v.clone().project(this.stageCamera);
      return {
        x: (p.x + 1) * 0.5,
        y: (1 - p.y) * 0.5,
        visible: p.z >= -1 && p.z <= 1,
      };
    };

    const shot = this.project.timeline.shotAt(t);
    const camPos = sphericalCameraPosition(shot);
    const tick1Shot = this.project.timeline.shotAt(0);
    const tick1Pos = sphericalCameraPosition(tick1Shot);
    const winW = this.project.windowShader.sizePt.x;
    const winH = this.project.windowShader.sizePt.y;
    const light = this.project.windowShader.lightCenterPt;

    // Right edge of focus circle for the "Frame" callout
    const ringRadius = Math.max(45, Math.min(shot.distance * 0.42, 520));
    const frameEdgePos = new THREE.Vector3(
      shot.target.x + ringRadius * 0.85,
      shot.target.y + 4,
      shot.target.z - ringRadius * 0.35
    );

    // Subtle orientation axes anchored in camera space for top-right gizmo
    const axisOrigin = new THREE.Vector3(0, 0, 0);
    const qInv = this.stageCamera.quaternion.clone().invert();
    const projectAxis = (dir: THREE.Vector3): ScreenAnchor => {
      const d = dir.clone().applyQuaternion(qInv);
      return { x: d.x, y: -d.y, visible: true };
    };

    return {
      filmCamera: projectPt(new THREE.Vector3(camPos.x, camPos.y, camPos.z)),
      keyLight: projectPt(new THREE.Vector3(light.x, 950, -light.y)),
      surface: projectPt(new THREE.Vector3(-winW * 0.72, 0, -winH * 0.12)),
      tick1: projectPt(new THREE.Vector3(tick1Pos.x, tick1Pos.y, tick1Pos.z)),
      focus: projectPt(new THREE.Vector3(shot.target.x, shot.target.y + 4, shot.target.z)),
      frameEdge: projectPt(frameEdgePos),
      windowCorner: projectPt(new THREE.Vector3(winW * 0.28, 2, winH * 0.46)),
      axisOrigin: projectAxis(axisOrigin),
      axisX: projectAxis(new THREE.Vector3(1, 0, 0)),
      axisY: projectAxis(new THREE.Vector3(0, 1, 0)),
      axisZ: projectAxis(new THREE.Vector3(0, 0, 1)),
    };
  }

  public getFallbackCanvas(): HTMLCanvasElement {
    return this.fallbackCanvas;
  }

  private clearLoadedTextures(): void {
    for (const tex of this.loadedTextures.values()) {
      tex.dispose();
    }
    this.loadedTextures.clear();
  }

  public dispose(): void {
    this.clearLoadedTextures();
    this.fallbackTexture.dispose();
    this.windowMesh.geometry.dispose();
    this.windowMaterial.dispose();
    this.surfaceMesh.geometry.dispose();
    this.surfaceMaterial.dispose();
    this.backdropGeometry.dispose();
    this.backdropMaterial.dispose();
    this.frustumLine.geometry.dispose();
    this.pathLine.geometry.dispose();
    this.focusRing.geometry.dispose();
    this.focusCross.geometry.dispose();
    this.keyLightRing.geometry.dispose();
    this.keyLightDropLine.geometry.dispose();
    this.cameraAnchorDot.geometry.dispose();
    this.postProcess.dispose();
    this.renderer.dispose();
  }
}
