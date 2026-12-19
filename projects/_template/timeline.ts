import {
  defaultCursorBlink,
  easeInOutCubic,
  easeInOutQuint,
  easeOutQuart,
  lerp,
  remap,
} from '../../src/engine/math';
import type { ShotState, TimelineSpec } from '../../src/engine/types';

/**
 * Starter procedural timeline (24s @ 24fps, 60 BPM).
 * Zero keyframes: every lens, camera orbit, focus plane, and fade is a pure function of `t`.
 *
 * Replace the timing windows and coordinates below to choreograph your own product story.
 */
export const templateTimeline: TimelineSpec = {
  duration: 24,
  fps: 24,
  bpm: 60,
  markers: [
    { id: 'macro', label: 'Macro', time: 0 },
    { id: 'pullback', label: 'Pull back', time: 5 },
    { id: 'hero', label: 'Hero', time: 11 },
    { id: 'black', label: 'Black', time: 18 },
    { id: 'end', label: 'End', time: 20.5 },
  ],

  cursorLevel(t: number): number {
    if (t >= 18) return 0;
    return defaultCursorBlink(t, 60, 0.5, 0.026);
  },

  frameAt(t: number): string {
    if (t < 11) return 'idle';
    if (t < 14.5) return 'active-1';
    return 'active-2';
  },

  shotAt(t: number): ShotState {
    // 0 -> 5s: Macro inspection near the focal anchor (42 pt off glass)
    // 5 -> 11s: Smooth exponential pull-back revealing the full 1440x900 window
    // 11 -> 18s: Slow hero drift across the display surface
    // 18 -> 24s: Clean fade out to black + title card
    const pull = remap(5.0, 11.5, 0, 1, t, easeInOutQuint);
    const heroDrift = remap(11.0, 18.0, 0, 1, t, easeInOutCubic);
    const settle = remap(0.0, 5.0, 0, 1, t, easeOutQuart);

    // Target starts at the calibration focal point (-340, 0, -140) and glides to window center
    const targetX = lerp(-340, 0, pull) + heroDrift * 35;
    const targetZ = lerp(-140, 20, pull) - heroDrift * 25;

    // Lens distance: macro 48 pt -> wide hero 1160 pt -> gentle 1260 pt
    const distance = lerp(48, 1160, pull) + heroDrift * 100 - settle * 6;

    // Camera angles: dramatic shallow angle in macro -> balanced hero elevation
    const elevationDeg = lerp(28, 56, pull) + heroDrift * 4;
    const azimuthDeg = lerp(-24, -14, pull) + heroDrift * 10;
    const rollDeg = lerp(-6.0, -2.5, pull) + heroDrift * 1.5;

    // Focal length breathes slightly from 50mm macro lens -> 33mm cinema prime
    const focalLengthMm = lerp(50, 33, pull);

    // Shallow cinema DoF in macro and hero shots
    const dofBlur = lerp(0.075, 0.048, pull);

    // Clean fade-to-black starting at 18s
    const fadeOut = 1 - remap(18.0, 19.2, 0, 1, t, easeInOutCubic);

    // End title card overlay
    const cardIn = remap(19.5, 20.5, 0, 1, t, easeOutQuart);
    const cardOut = 1 - remap(22.8, 23.8, 0, 1, t, easeInOutCubic);

    return {
      target: { x: targetX, y: 0, z: targetZ },
      distance,
      elevationDeg,
      azimuthDeg,
      rollDeg,
      focalLengthMm,
      focusDistance: distance,
      dofBlur,
      sceneOpacity: fadeOut,
      titleCard:
        t >= 19.4
          ? {
              text: 'CODE AS FILM',
              subtitle: 'Replace projects/_template with your own UI twin',
              opacity: cardIn * cardOut,
            }
          : undefined,
    };
  },
};
