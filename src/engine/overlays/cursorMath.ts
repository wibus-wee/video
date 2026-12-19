import { clamp, easeInOutCubic, lerp } from '../math';
import type { ChoreographedCursorSpec } from '../types';

export interface EvaluatedCursor {
  visible: boolean;
  x: number;
  y: number;
  opacity: number;
  scale: number;
  /** [0, 1] expanding click ring progress when a click was triggered within 0.45s; null otherwise. */
  rippleProgress: number | null;
}

/**
 * Deterministically evaluates a choreographed pointer's normalized position,
 * fade envelope, click press scale, and click ripple progress at timestamp `t`.
 */
export function evaluateCursorAt(cursor: ChoreographedCursorSpec, t: number): EvaluatedCursor {
  if (t < cursor.startSec || t > cursor.endSec || cursor.waypoints.length === 0) {
    return { visible: false, x: 0.5, y: 0.5, opacity: 0, scale: 1, rippleProgress: null };
  }

  const pts = cursor.waypoints;
  let x = pts[0].x;
  let y = pts[0].y;

  if (t >= pts[pts.length - 1].time) {
    x = pts[pts.length - 1].x;
    y = pts[pts.length - 1].y;
  } else {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (t >= a.time && t <= b.time) {
        const span = Math.max(1e-4, b.time - a.time);
        const u = easeInOutCubic(clamp((t - a.time) / span, 0, 1));
        x = lerp(a.x, b.x, u);
        y = lerp(a.y, b.y, u);
        break;
      }
    }
  }

  // Smooth fade-in and fade-out at cursor clip boundaries
  const fadeIn = clamp((t - cursor.startSec) / 0.25, 0, 1);
  const fadeOut = clamp((cursor.endSec - t) / 0.28, 0, 1);
  const opacity = Math.min(fadeIn, fadeOut);

  // Check most recent click waypoint for press spring & expanding ripple ring
  let scale = 1;
  let rippleProgress: number | null = null;
  for (let i = pts.length - 1; i >= 0; i--) {
    const wp = pts[i];
    if (!wp.click) continue;
    const dt = t - wp.time;
    if (dt >= 0 && dt <= 0.48) {
      rippleProgress = clamp(dt / 0.48, 0, 1);
      if (dt < 0.18) {
        // Tactile spring press dip down to 0.84x then bounce back
        scale = 1 - 0.16 * Math.sin((dt / 0.18) * Math.PI);
      }
      break;
    }
  }

  return { visible: opacity > 0.005, x, y, opacity, scale, rippleProgress };
}
