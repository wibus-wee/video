import type { ProjectDefinition } from '../../src/engine/types';
import { offloopAudio } from './audio';
import { renderOffloopUiCanvas } from './renderScenes';
import { offloopTimeline } from './timeline';

const offloopLaunchProject: ProjectDefinition = {
  id: 'offloop-launch',
  name: 'Offloop Desktop Launch (Recreation)',
  description:
    'Full 39.2s multi-scene recreation of the Offloop Desktop for Mac launch video: Aurora Cloud intros, white cuts, Halftone mountain input macro, angled desktop connect flow, Cosmic Horizon floating glass chats, multiplayer cursor swarm, and glowing emblem trace.',
  timeline: offloopTimeline,
  windowShader: {
    sizePt: { x: 1440, y: 900 },
    densityPxPerPt: 2,
    subpixelEnabled: false,
    subpixelGap: 0.055,
    subpixelRows: [0.07, 0.93],
    subpixelGain: 3.4,
    glassGlow: 0.04,
    mipBias: -0.25,
    lightCenterPt: { x: 0, y: 120 },
    lightSigmaPt: 860,
    lightRange: [0.95, 1.05],
    glassSheen: 0.018,
    rim: { widthPt: 1.4, intensity: 0.015 },
    cornerRadiusPt: 22,
    transparent: true,
  },
  film: {
    exposure: 1.24,
    bloom: 0.45,
    bloomThreshold: 0.68,
    shoulderKnee: 0.78,
    vignette: 0.24,
    grain: 0.025,
    focusTolerance: 0.03,
    maxBlurFraction: 0.035,
    outputWidth: 1920,
    outputHeight: 1080,
  },
  audio: offloopAudio,
  captureSchedule: {
    scale: 4,
    keys: [
      { id: 'input-bar', time: 13.5 },
      { id: 'desktop-connect', time: 15.8 },
    ],
  },
  renderFallbackCanvas: renderOffloopUiCanvas,
};

export default offloopLaunchProject;
