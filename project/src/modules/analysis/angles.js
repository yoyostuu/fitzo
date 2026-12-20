// Reusable 2D geometry helpers for pose landmarks. Points are {x, y} in PIXELS (not normalised),
// otherwise angles distort on non-square frames.
import { SMOOTHING } from './config.js';

const RAD = 180 / Math.PI;

/** Interior angle at vertex `b` formed by a–b–c, 0–180°. Returns null for degenerate input. */
export function angleBetween(a, b, c) {
  if (!a || !b || !c) return null;
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const n1 = Math.hypot(v1x, v1y), n2 = Math.hypot(v2x, v2y);
  if (n1 < 1e-6 || n2 < 1e-6) return null;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (n1 * n2)));
  return Math.acos(cos) * RAD;
}

/** Angle (0–180°) between the vector from→to and the upward vertical. 0 = straight up, 90 = horizontal. */
export function tiltFromVertical(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y; // screen y grows downward, so "up" is -y
  const n = Math.hypot(dx, dy);
  if (n < 1e-6) return null;
  return Math.acos(Math.max(-1, Math.min(1, -dy / n))) * RAD;
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Time-based exponential smoother that never invents values: null in → null out, long gaps reset. */
export class AngleSmoother {
  constructor({ tauMs = SMOOTHING.angleTauMs, gapResetMs = SMOOTHING.gapResetMs } = {}) {
    this.tau = tauMs; this.gap = gapResetMs;
    this.value = null; this.lastT = null; this.missingSince = null;
  }
  reset() { this.value = null; this.lastT = null; this.missingSince = null; }
  update(raw, t) {
    if (raw == null || Number.isNaN(raw)) {
      if (this.missingSince == null) this.missingSince = t;
      if (t - this.missingSince > this.gap) this.reset();
      return null; // unreliable right now: report nothing
    }
    this.missingSince = null;
    if (this.value == null || this.lastT == null) this.value = raw;
    else {
      const a = 1 - Math.exp(-Math.max(1, t - this.lastT) / this.tau);
      this.value += (raw - this.value) * a;
    }
    this.lastT = t;
    return this.value;
  }
}
