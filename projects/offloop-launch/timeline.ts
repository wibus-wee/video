import { easeInOutCubic, easeOutQuart, lerp, remap } from '../../src/engine/math';
import type { AudioAnalysis, ShotState, TimelineSpec } from '../../src/engine/types';

/**
 * Shot-by-shot recreation of the 39.2s Offloop Desktop for Mac launch video:
 * 0.0 - 3.2s   Aurora Cloud + "Your local [OpenCode / Claude / Gemini]"
 * 3.2 - 4.6s   Aurora Lavender Wash Transition
 * 4.6 - 6.2s   White Studio Cut + "group chat" cobalt highlight box
 * 6.2 - 8.4s   Aurora Cloud + "Introducing"
 * 8.4 - 10.6s  White Studio Cut + Offloop Logo Lockup
 * 10.6 - 14.8s Halftone Mountain + Macro Frosted Input Bar + macOS Click
 * 14.8 - 17.0s Angled Dark Offloop Desktop Window + Connect 3 Agents
 * 17.0 - 22.5s Cosmic Horizon + Alex's ChatGPT Thinking -> Bubble + Swarm Cursors
 * 22.5 - 25.2s White Studio Cut + "Easier than ever." + Cursor Cluster
 * 25.2 - 34.8s Cosmic Horizon + Maya's Gemini Bugs & @all local agents Pause
 * 34.8 - 37.2s Cosmic Horizon + Mid-air Glowing Logo Trace
 * 37.2 - 39.2s Clean White End Card: Offloop · try it today
 */
export const offloopTimeline: TimelineSpec = {
  duration: 39.2,
  fps: 24,
  bpm: 124,
  markers: [
    { id: 'local', label: 'Your local', time: 0 },
    { id: 'group', label: 'group chat', time: 4.6 },
    { id: 'intro', label: 'Introducing', time: 6.2 },
    { id: 'logo', label: 'Offloop', time: 8.4 },
    { id: 'input', label: 'Input Macro', time: 10.6 },
    { id: 'connect', label: 'Connect App', time: 14.8 },
    { id: 'alex', label: "Alex's GPT", time: 17.0 },
    { id: 'easier', label: 'Easier', time: 22.5 },
    { id: 'maya', label: "Maya's Gemini", time: 25.2 },
    { id: 'all', label: '@all agents', time: 30.2 },
    { id: 'trace', label: 'Trace', time: 34.8 },
    { id: 'end', label: 'try it today', time: 37.2 },
  ],

  scenes: [
    {
      id: 'sc-local-agents',
      label: 'Your local agents',
      startSec: 0,
      endSec: 4.6,
      color: '#5a9cf8',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.4,
      backdrop: {
        kind: 'aurora-cloud',
        baseColor: '#3674df',
        primaryColor: '#7eb2fb',
        secondaryColor: '#f4f8ff',
        speed: 1.1,
        intensity: 0.96,
      },
    },
    {
      id: 'sc-group-chat',
      label: 'group chat (White Cut)',
      startSec: 4.6,
      endSec: 6.2,
      color: '#6378e8',
      transitionIn: 'cut',
      backdrop: {
        kind: 'solid-light',
        baseColor: '#f7f9fc',
        primaryColor: '#dde6fb',
        secondaryColor: '#ffffff',
        intensity: 1.0,
      },
    },
    {
      id: 'sc-introducing',
      label: 'Introducing (Aurora)',
      startSec: 6.2,
      endSec: 8.4,
      color: '#7c8ce8',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.35,
      backdrop: {
        kind: 'aurora-cloud',
        baseColor: '#4874df',
        primaryColor: '#b7a9f2',
        secondaryColor: '#eef3ff',
        speed: 1.0,
        intensity: 0.95,
      },
    },
    {
      id: 'sc-offloop-reveal',
      label: 'Offloop Reveal',
      startSec: 8.4,
      endSec: 10.6,
      color: '#d4d6de',
      transitionIn: 'cut',
      backdrop: {
        kind: 'solid-light',
        baseColor: '#f8f9fc',
        primaryColor: '#dfe7fa',
        secondaryColor: '#ffffff',
        intensity: 1.0,
      },
    },
    {
      id: 'sc-input-macro',
      label: 'Halftone Input Macro',
      startSec: 10.6,
      endSec: 14.8,
      color: '#3f76e8',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.35,
      backdrop: {
        kind: 'halftone-matrix',
        baseColor: '#050914',
        primaryColor: '#4378e6',
        secondaryColor: '#d9d0ff',
        speed: 0.9,
        intensity: 1.05,
        halftoneDensity: 78,
      },
    },
    {
      id: 'sc-desktop-app',
      label: 'Desktop Connect Window',
      startSec: 14.8,
      endSec: 17.0,
      color: '#38a169',
      transitionIn: 'light-flash',
      transitionDurationSec: 0.3,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#050914',
        primaryColor: '#426fd6',
        secondaryColor: '#e6d8ff',
        speed: 0.7,
        intensity: 1.05,
        horizonOffset: -0.22,
      },
    },
    {
      id: 'sc-alex-gpt',
      label: "Alex's ChatGPT + Cursors",
      startSec: 17.0,
      endSec: 22.5,
      color: '#e85d38',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.4,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#040816',
        primaryColor: '#4a7ae0',
        secondaryColor: '#e8d8ff',
        speed: 0.85,
        intensity: 1.12,
        horizonOffset: -0.1,
      },
    },
    {
      id: 'sc-easier',
      label: 'Easier than ever.',
      startSec: 22.5,
      endSec: 25.2,
      color: '#c8f169',
      transitionIn: 'cut',
      backdrop: {
        kind: 'solid-light',
        baseColor: '#f3f5f8',
        primaryColor: '#e6eaf4',
        secondaryColor: '#ffffff',
        intensity: 1.0,
      },
    },
    {
      id: 'sc-maya-gemini',
      label: "Maya's Gemini Bugs",
      startSec: 25.2,
      endSec: 30.2,
      color: '#4c96f8',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.35,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#040714',
        primaryColor: '#4c7de6',
        secondaryColor: '#ecd6ff',
        speed: 0.9,
        intensity: 1.12,
        horizonOffset: -0.06,
      },
    },
    {
      id: 'sc-all-agents',
      label: '@all local agents',
      startSec: 30.2,
      endSec: 34.8,
      color: '#a78bfa',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.35,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#040714',
        primaryColor: '#4874e0',
        secondaryColor: '#f0d8ff',
        speed: 0.95,
        intensity: 1.14,
        horizonOffset: -0.14,
      },
    },
    {
      id: 'sc-logo-trace',
      label: 'Horizon Logo Trace',
      startSec: 34.8,
      endSec: 37.2,
      color: '#c8944a',
      transitionIn: 'dissolve',
      transitionDurationSec: 0.35,
      backdrop: {
        kind: 'cosmic-horizon',
        baseColor: '#030610',
        primaryColor: '#4674dc',
        secondaryColor: '#f2e0ff',
        speed: 1.0,
        intensity: 1.15,
        horizonOffset: 0.04,
      },
    },
    {
      id: 'sc-end-card',
      label: 'Offloop · try it today',
      startSec: 37.2,
      endSec: 39.2,
      color: '#eae6df',
      transitionIn: 'cut',
      backdrop: {
        kind: 'solid-light',
        baseColor: '#ffffff',
        primaryColor: '#f6f7fb',
        secondaryColor: '#ffffff',
        intensity: 1.0,
      },
    },
  ],

  titles: [
    // Beat-swapped opening badges (0.0 -> 3.2s)
    {
      id: 't-opencode',
      startSec: 0.05,
      endSec: 1.05,
      text: 'Your local',
      badge: { glyph: '▣', bgColor: '#ffffff', fgColor: '#111216' },
      afterBadgeText: 'OpenCode',
      style: 'hero',
      registrationMarks: true,
      yPct: 50,
      enterSec: 0.2,
      exitSec: 0.14,
      beatPunch: 0.03,
    },
    {
      id: 't-claude',
      startSec: 1.05,
      endSec: 2.05,
      text: 'Your local',
      badge: { glyph: '✳', bgColor: '#d97757', fgColor: '#ffffff' },
      afterBadgeText: 'Claude',
      style: 'hero',
      registrationMarks: true,
      yPct: 50,
      enterSec: 0.16,
      exitSec: 0.14,
      beatPunch: 0.03,
    },
    {
      id: 't-gemini',
      startSec: 2.05,
      endSec: 3.3,
      text: 'Your local',
      badge: { glyph: '✦', bgColor: '#ffffff', fgColor: '#3b82f6' },
      afterBadgeText: 'Gemini',
      style: 'hero',
      registrationMarks: true,
      yPct: 50,
      enterSec: 0.16,
      exitSec: 0.25,
      beatPunch: 0.03,
    },
    // 4.6 -> 6.2s: "group chat" cobalt highlight box on white
    {
      id: 't-group-chat',
      startSec: 4.65,
      endSec: 6.15,
      text: 'group chat',
      style: 'highlight-box',
      yPct: 50,
      enterSec: 0.22,
      exitSec: 0.18,
    },
    // 6.2 -> 8.4s: "Introducing" on luminous aurora
    {
      id: 't-introducing',
      startSec: 6.3,
      endSec: 8.35,
      text: 'Introducing',
      style: 'hero',
      yPct: 50,
      enterSec: 0.42,
      exitSec: 0.3,
    },
    // 8.4 -> 10.55s: Offloop logo lockup on crisp white
    {
      id: 't-offloop-mid',
      startSec: 8.5,
      endSec: 10.55,
      text: 'Offloop',
      leadMark: 'offloop',
      style: 'hero',
      theme: 'dark',
      yPct: 50,
      enterSec: 0.35,
      exitSec: 0.25,
    },
    // 22.5 -> 25.15s: "Easier than ever." on white with blue-violet gradient "Easier"
    {
      id: 't-easier',
      startSec: 22.6,
      endSec: 25.1,
      text: 'Easier',
      afterBadgeText: 'than ever.',
      textGradient: 'linear-gradient(90deg, #4b82ea 0%, #c6b5f5 100%)',
      style: 'hero',
      theme: 'dark',
      yPct: 50,
      enterSec: 0.25,
      exitSec: 0.2,
    },
    // 37.2 -> 39.2s: Clean white final Offloop · try it today end card
    {
      id: 't-end-offloop',
      startSec: 37.25,
      endSec: 39.2,
      text: 'Offloop',
      leadMark: 'offloop',
      subtitle: 'try it today',
      style: 'hero',
      theme: 'dark',
      yPct: 49,
      enterSec: 0.28,
      exitSec: 0.05,
    },
  ],

  cursors: [
    // Scene 6: macOS cursor clicking the white Send ↑ button
    {
      id: 'c-send-arrow',
      color: '#ffffff',
      style: 'macos',
      startSec: 12.2,
      endSec: 14.7,
      waypoints: [
        { time: 12.2, x: 0.56, y: 0.72 },
        { time: 13.15, x: 0.86, y: 0.51 },
        { time: 13.55, x: 0.885, y: 0.485, click: true },
        { time: 14.7, x: 0.91, y: 0.52 },
      ],
    },
    // Scene 7: macOS cursor clicking "Connect -> Connected" on ChatGPT card
    {
      id: 'c-connect-card',
      color: '#ffffff',
      style: 'macos',
      startSec: 15.0,
      endSec: 16.9,
      waypoints: [
        { time: 15.0, x: 0.62, y: 0.88 },
        { time: 15.6, x: 0.525, y: 0.775, click: true },
        { time: 16.9, x: 0.54, y: 0.79 },
      ],
    },
    // Scene 8: Multiplayer cursors swooping onto Alex's ChatGPT reaction bubble
    {
      id: 'c-alex',
      label: 'Alex',
      color: '#1b1d24',
      style: 'collab-badge',
      startSec: 18.6,
      endSec: 22.3,
      waypoints: [
        { time: 18.6, x: 0.14, y: 0.78 },
        { time: 19.6, x: 0.24, y: 0.67 },
        { time: 21.8, x: 0.32, y: 0.64 },
      ],
    },
    {
      id: 'c-jules',
      label: 'Jules',
      color: '#d4f558',
      style: 'collab-badge',
      startSec: 18.8,
      endSec: 25.0,
      waypoints: [
        { time: 18.8, x: 0.26, y: 0.74 },
        { time: 19.8, x: 0.33, y: 0.62, click: true },
        { time: 22.4, x: 0.26, y: 0.49 },
        { time: 24.4, x: 0.265, y: 0.48 },
      ],
    },
    {
      id: 'c-mayas-gemini',
      label: "Maya's Gemini",
      color: '#e5794b',
      style: 'collab-badge',
      startSec: 19.0,
      endSec: 22.3,
      waypoints: [
        { time: 19.0, x: 0.54, y: 0.82 },
        { time: 20.0, x: 0.45, y: 0.7, click: true },
        { time: 22.2, x: 0.44, y: 0.68 },
      ],
    },
    // Scene 9: Swarm of cursors clustering left of "Easier than ever."
    {
      id: 'c-nico',
      label: 'Nico',
      color: '#d4f558',
      style: 'collab-badge',
      startSec: 22.6,
      endSec: 25.0,
      waypoints: [
        { time: 22.6, x: 0.12, y: 0.34 },
        { time: 23.8, x: 0.22, y: 0.41 },
        { time: 25.0, x: 0.24, y: 0.42 },
      ],
    },
    {
      id: 'c-kai',
      label: 'Kai',
      color: '#e5794b',
      style: 'collab-badge',
      startSec: 22.6,
      endSec: 25.0,
      waypoints: [
        { time: 22.6, x: 0.15, y: 0.46 },
        { time: 23.9, x: 0.235, y: 0.44 },
        { time: 25.0, x: 0.25, y: 0.45 },
      ],
    },
    {
      id: 'c-iris',
      label: 'Iris',
      color: '#1b1d24',
      style: 'collab-badge',
      startSec: 22.7,
      endSec: 25.0,
      waypoints: [
        { time: 22.7, x: 0.18, y: 0.56 },
        { time: 24.0, x: 0.25, y: 0.465, click: true },
        { time: 25.0, x: 0.26, y: 0.47 },
      ],
    },
    {
      id: 'c-rae',
      label: 'Rae',
      color: '#b8bcc8',
      style: 'collab-badge',
      startSec: 22.6,
      endSec: 25.0,
      waypoints: [
        { time: 22.6, x: 0.06, y: 0.33 },
        { time: 24.0, x: 0.085, y: 0.36 },
        { time: 25.0, x: 0.1, y: 0.37 },
      ],
    },
  ],

  shotAt(t: number, audio?: AudioAnalysis | null): ShotState {
    const kick = audio ? audio.beatPulseAt(t, 0.12, 'kick') : 0;

    // Scenes 1-5 (0.0 -> 10.6s): Pure backdrop + Kinetic typography (3D UI plane hidden)
    if (t < 10.6) {
      return {
        target: { x: 0, y: 0, z: 0 },
        distance: 1120,
        elevationDeg: 89,
        azimuthDeg: 0,
        rollDeg: 0,
        focalLengthMm: 36,
        dofBlur: 0.01,
        sceneOpacity: 0,
      };
    }

    // Scene 6 (10.6 -> 14.8s): Giant Halftone Mountain + Panning Frosted Input Bar
    if (t < 14.8) {
      const pan = remap(10.6, 13.6, 0, 1, t, easeInOutCubic);
      const fadeIn = remap(10.6, 10.95, 0, 1, t, easeOutQuart);
      const fadeOut = 1 - remap(14.45, 14.8, 0, 1, t, easeInOutCubic);
      return {
        target: { x: lerp(-180, 190, pan), y: 0, z: 0 },
        distance: lerp(840, 780, pan) - kick * 10,
        elevationDeg: 89.2,
        azimuthDeg: 0,
        rollDeg: 0,
        focalLengthMm: 35,
        dofBlur: 0.015,
        sceneOpacity: Math.min(fadeIn, fadeOut),
      };
    }

    // Scene 7 (14.8 -> 17.0s): Angled Dark Offloop Desktop macOS Window (subtle 3D perspective!)
    if (t < 17.0) {
      const p = remap(14.8, 17.0, 0, 1, t, easeOutQuart);
      const fadeIn = remap(14.8, 15.1, 0, 1, t, easeOutQuart);
      const fadeOut = 1 - remap(16.65, 17.0, 0, 1, t, easeInOutCubic);
      return {
        target: { x: lerp(-35, 20, p), y: 0, z: lerp(20, -10, p) },
        distance: lerp(1060, 990, p) - kick * 12,
        elevationDeg: lerp(79, 82, p),
        azimuthDeg: lerp(-12, -7, p),
        rollDeg: lerp(-1.8, -1.0, p),
        focalLengthMm: 35,
        dofBlur: 0.022,
        sceneOpacity: Math.min(fadeIn, fadeOut),
      };
    }

    // Scene 8 (17.0 -> 22.5s): Alex's ChatGPT Thinking -> Floating Glass Bubble
    if (t < 22.5) {
      const p = remap(17.0, 22.5, 0, 1, t, easeInOutCubic);
      const fadeIn = remap(17.0, 17.35, 0, 1, t, easeOutQuart);
      const fadeOut = 1 - remap(21.7, 22.3, 0, 1, t, easeInOutCubic);
      return {
        target: { x: lerp(-20, 10, p), y: 0, z: 0 },
        distance: lerp(1130, 1090, p) - kick * 10,
        elevationDeg: 89,
        azimuthDeg: 0,
        rollDeg: 0,
        focalLengthMm: 35,
        dofBlur: 0.012,
        sceneOpacity: Math.min(fadeIn, fadeOut),
      };
    }

    // Scene 9 (22.5 -> 25.2s): White Studio Cut "Easier than ever." (3D UI hidden)
    if (t < 25.2) {
      return {
        target: { x: 0, y: 0, z: 0 },
        distance: 1120,
        elevationDeg: 89,
        azimuthDeg: 0,
        rollDeg: 0,
        focalLengthMm: 35,
        dofBlur: 0.01,
        sceneOpacity: 0,
      };
    }

    // Scene 10 & 11 (25.2 -> 37.2s): Maya's Gemini, @all local agents, and Glowing Mid-Air Emblem Trace
    if (t < 37.2) {
      const p = remap(25.2, 34.8, 0, 1, t, easeInOutCubic);
      const fadeIn = remap(25.2, 25.55, 0, 1, t, easeOutQuart);
      const fadeOut = 1 - remap(36.9, 37.2, 0, 1, t, easeInOutCubic);
      return {
        target: { x: lerp(0, 0, p), y: 0, z: 0 },
        distance: 1120 - kick * 8,
        elevationDeg: 89.2,
        azimuthDeg: 0,
        rollDeg: 0,
        focalLengthMm: 35,
        dofBlur: 0.012,
        sceneOpacity: Math.min(fadeIn, fadeOut),
      };
    }

    // Scene 12 (37.2 -> 39.2s): Clean White End Card (3D UI hidden)
    return {
      target: { x: 0, y: 0, z: 0 },
      distance: 1120,
      elevationDeg: 89,
      azimuthDeg: 0,
      rollDeg: 0,
      focalLengthMm: 35,
      dofBlur: 0,
      sceneOpacity: 0,
    };
  },
};
