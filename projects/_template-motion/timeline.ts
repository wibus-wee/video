import { easeInOutCubic, easeOutQuart, lerp, remap } from '../../src/engine/math';
import type { AudioAnalysis, ShotState, TimelineSpec } from '../../src/engine/types';

/**
 * Multi-Scene Kinetic Motion Template (24s @ 24fps, 120 BPM):
 * Demonstrates the After Effects / Offloop paradigm inside Code-as-Film:
 * - Scene 1 (0.0 - 5.5s):  Aurora Cloud backdrop + Registration-mark Kinetic Titles
 * - Scene 2 (5.5 - 11.5s): Halftone Matrix backdrop + Macro Frosted Input + macOS Click Cursor
 * - Scene 3 (11.5 - 19.5s): Cosmic Horizon backdrop + Floating Glass Cards + Multiplayer Cursors
 * - Scene 4 (19.5 - 24.0s): Cosmic Horizon Comet Outro + Clean End Title
 */
export const motionTemplateTimeline: TimelineSpec = {
  duration: 24,
  fps: 24,
  bpm: 120,
  markers: [
    { id: 'aurora', label: 'Aurora Intro', time: 0 },
    { id: 'introducing', label: 'Introducing', time: 3.0 },
    { id: 'halftone', label: 'Halftone Input', time: 5.5 },
    { id: 'horizon', label: 'Glass Cards', time: 11.5 },
    { id: 'outro', label: 'Horizon Outro', time: 19.5 },
  ],

  scenes: [
    {
      id: 'scene-aurora',
      label: 'Aurora Cloud Intro',
      startSec: 0,
      endSec: 5.5,
      color: '#5a9cf8',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.6,
      backdrop: {
        kind: 'aurora-cloud',
        baseColor: '#255dc7',
        primaryColor: '#76aef8',
        secondaryColor: '#eef5ff',
        speed: 1.0,
        intensity: 0.92,
      },
    },
    {
      id: 'scene-halftone',
      label: 'Halftone Matrix Macro',
      startSec: 5.5,
      endSec: 11.5,
      color: '#4e74e6',
      transitionIn: 'light-flash',
      transitionDurationSec: 0.45,
      backdrop: {
        kind: 'halftone-matrix',
        baseColor: '#050914',
        primaryColor: '#3f76e8',
        secondaryColor: '#d7e6ff',
        speed: 1.2,
        intensity: 1.05,
        halftoneDensity: 68,
      },
    },
    {
      id: 'scene-horizon',
      label: 'Cosmic Horizon Chat',
      startSec: 11.5,
      endSec: 19.5,
      color: '#8c92c4',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.55,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#040712',
        primaryColor: '#3e6bd6',
        secondaryColor: '#d8e4ff',
        speed: 0.85,
        intensity: 1.08,
        horizonOffset: -0.18,
      },
    },
    {
      id: 'scene-outro',
      label: 'Horizon Comet Outro',
      startSec: 19.5,
      endSec: 24.0,
      color: '#c8944a',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.7,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#03060f',
        primaryColor: '#4874df',
        secondaryColor: '#f2e8ff',
        speed: 1.15,
        intensity: 1.12,
        horizonOffset: 0.08,
      },
    },
  ],

  titles: [
    {
      id: 'title-local-agent',
      startSec: 0.25,
      endSec: 2.75,
      text: 'Your local',
      badge: { glyph: '✦', bgColor: '#e85d38', fgColor: '#ffffff' },
      afterBadgeText: 'Workflow',
      style: 'hero',
      registrationMarks: true,
      yPct: 50,
      enterSec: 0.45,
      exitSec: 0.35,
      beatPunch: 0.035,
    },
    {
      id: 'title-introducing',
      startSec: 3.0,
      endSec: 5.3,
      text: 'Introducing',
      style: 'hero',
      registrationMarks: false,
      yPct: 50,
      enterSec: 0.5,
      exitSec: 0.4,
      beatPunch: 0.025,
    },
    {
      id: 'title-end-cta',
      startSec: 20.1,
      endSec: 23.6,
      text: 'Build with Music First',
      subtitle: 'projects/_template-motion · multi-scene glass & aurora template',
      style: 'editorial',
      registrationMarks: true,
      yPct: 48,
      enterSec: 0.6,
      exitSec: 0.5,
    },
  ],

  cursors: [
    {
      id: 'cursor-send-click',
      color: '#ffffff',
      style: 'macos',
      startSec: 6.2,
      endSec: 11.2,
      waypoints: [
        { time: 6.2, x: 0.36, y: 0.68 },
        { time: 7.4, x: 0.54, y: 0.51 },
        { time: 8.1, x: 0.61, y: 0.48, click: true },
        { time: 9.6, x: 0.62, y: 0.49 },
        { time: 11.2, x: 0.68, y: 0.58 },
      ],
    },
    {
      id: 'collab-maya',
      label: 'Maya',
      color: '#63b3ed',
      style: 'collab-badge',
      startSec: 12.2,
      endSec: 18.8,
      waypoints: [
        { time: 12.2, x: 0.22, y: 0.62 },
        { time: 14.0, x: 0.41, y: 0.53, click: true },
        { time: 16.5, x: 0.48, y: 0.42 },
        { time: 18.8, x: 0.38, y: 0.35 },
      ],
    },
    {
      id: 'collab-kai',
      label: 'Kai',
      color: '#f6ad55',
      style: 'collab-badge',
      startSec: 12.6,
      endSec: 18.8,
      waypoints: [
        { time: 12.6, x: 0.78, y: 0.34 },
        { time: 14.6, x: 0.58, y: 0.46 },
        { time: 16.2, x: 0.52, y: 0.56, click: true },
        { time: 18.8, x: 0.65, y: 0.62 },
      ],
    },
    {
      id: 'collab-lena',
      label: 'Lena',
      color: '#a78bfa',
      style: 'collab-badge',
      startSec: 13.4,
      endSec: 18.5,
      waypoints: [
        { time: 13.4, x: 0.32, y: 0.74 },
        { time: 15.5, x: 0.46, y: 0.61 },
        { time: 18.5, x: 0.54, y: 0.48 },
      ],
    },
  ],

  frameAt(t: number): string {
    if (t < 11.5) return 'input-pill';
    return 'chat-cards';
  },

  shotAt(t: number, audio?: AudioAnalysis | null): ShotState {
    const kickPunch = audio ? audio.beatPulseAt(t, 0.14, 'kick') : 0;

    // Scene 1 (0 - 5.5s): Pure Aurora + Kinetic Titles (UI window hidden)
    if (t < 5.5) {
      return {
        target: { x: 0, y: 0, z: 0 },
        distance: 1100,
        elevationDeg: 86,
        azimuthDeg: 0,
        rollDeg: 0,
        focalLengthMm: 38,
        dofBlur: 0.02,
        sceneOpacity: 0,
      };
    }

    // Scene 2 (5.5 - 11.5s): Macro zoom onto frosted glass input bar over Halftone Matrix
    if (t < 11.5) {
      const p = remap(5.5, 11.5, 0, 1, t, easeOutQuart);
      const fadeIn = remap(5.5, 6.2, 0, 1, t, easeInOutCubic);
      const fadeOut = 1 - remap(10.8, 11.5, 0, 1, t, easeInOutCubic);
      return {
        target: { x: lerp(-120, 40, p), y: 0, z: 0 },
        distance: lerp(620, 520, p) - kickPunch * 18,
        elevationDeg: lerp(72, 80, p),
        azimuthDeg: lerp(-14, 6, p),
        rollDeg: lerp(-3, 0.5, p),
        focalLengthMm: 46,
        dofBlur: 0.036,
        sceneOpacity: Math.min(fadeIn, fadeOut),
      };
    }

    // Scene 3 (11.5 - 19.5s): Floating translucent glass chat cards over Cosmic Horizon
    if (t < 19.5) {
      const p = remap(11.5, 19.5, 0, 1, t, easeInOutCubic);
      const fadeIn = remap(11.5, 12.2, 0, 1, t, easeInOutCubic);
      const fadeOut = 1 - remap(18.7, 19.5, 0, 1, t, easeInOutCubic);
      return {
        target: { x: lerp(-30, 30, p), y: 0, z: lerp(25, -25, p) },
        distance: lerp(1080, 960, p) - kickPunch * 22,
        elevationDeg: lerp(80, 74, p),
        azimuthDeg: lerp(-8, 10, p),
        rollDeg: lerp(-1.5, 1.5, p),
        focalLengthMm: 36,
        dofBlur: 0.032,
        sceneOpacity: Math.min(fadeIn, fadeOut),
      };
    }

    // Scene 4 (19.5 - 24s): Cosmic Horizon comet + Kinetic End Title (UI hidden)
    return {
      target: { x: 0, y: 0, z: 0 },
      distance: 1100,
      elevationDeg: 85,
      azimuthDeg: 0,
      rollDeg: 0,
      focalLengthMm: 35,
      dofBlur: 0.02,
      sceneOpacity: 0,
    };
  },
};
