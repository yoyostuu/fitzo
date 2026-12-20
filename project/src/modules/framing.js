// Camera positioning & visibility feedback. Purely geometric: is the body in frame, too close/far?
// NOT exercise analysis: no angles, reps or form here (that is Session 3).
// Coordinates are in raw video space; the preview is mirrored, so left/right are flipped for the user.

const L = { nose: 0, lSh: 11, rSh: 12, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28 };
const VIS = 0.5;       // visibility needed to count a landmark as seen
const EDGE = 0.02;     // distance from frame edge treated as "cut off"

const GOOD = { id: 'good', ok: true, icon: 'check_circle', text: 'Full body in view' };
const NONE = { id: 'no-person', ok: false, icon: 'person_off', text: 'No person detected — step into the frame' };

const GROUPS = [
  { key: 'head', ids: [L.nose], where: 'top' },
  { key: 'shoulders', ids: [L.lSh, L.rSh], where: 'top' },
  { key: 'hips', ids: [L.lHip, L.rHip], where: 'mid' },
  { key: 'knees', ids: [L.lKnee, L.rKnee], where: 'bottom' },
  { key: 'ankles', ids: [L.lAnk, L.rAnk], where: 'bottom' },
];

const inside = (p) => p.x > EDGE && p.x < 1 - EDGE && p.y > EDGE && p.y < 1 - EDGE;
const seen = (p) => (p.visibility ?? 1) >= VIS && inside(p);

/** One-shot analysis of a single frame’s landmarks. */
export function analyseFraming(lm, mirrored = true) {
  if (!lm || lm.length < 29) return NONE;

  const missing = GROUPS.filter((g) => !g.ids.some((i) => seen(lm[i])));
  if (missing.length === 0) {
    const ys = [L.nose, L.lSh, L.rSh, L.lHip, L.rHip, L.lKnee, L.rKnee, L.lAnk, L.rAnk]
      .map((i) => lm[i]).filter(seen).map((p) => p.y);
    const span = Math.max(...ys) - Math.min(...ys);
    if (span < 0.35) return { id: 'too-far', ok: false, icon: 'zoom_in', text: 'Too far from the camera — step a little closer' };
    if (span > 0.96) return { id: 'too-close', ok: false, icon: 'zoom_out', text: 'Too close — step back so your whole body fits' };
    return GOOD;
  }

  // Which edge are the missing landmarks pushed past? (estimated positions can lie outside the frame)
  const pts = missing.flatMap((g) => g.ids.map((i) => lm[i]));
  const out = { top: 0, bottom: 0, left: 0, right: 0 };
  for (const p of pts) {
    if (p.y <= EDGE) out.top++;
    if (p.y >= 1 - EDGE) out.bottom++;
    if (p.x <= EDGE) out[mirrored ? 'right' : 'left']++;  // raw left edge shows on the RIGHT of a mirrored preview
    if (p.x >= 1 - EDGE) out[mirrored ? 'left' : 'right']++;
  }
  const worst = Object.entries(out).sort((a, b) => b[1] - a[1])[0];
  if (worst[1] > 0) {
    const side = worst[0];
    if (side === 'bottom') return { id: 'cut-bottom', ok: false, icon: 'zoom_out', text: 'Your legs or feet are cut off — step back or tilt the camera down' };
    if (side === 'top') return { id: 'cut-top', ok: false, icon: 'zoom_out', text: 'Your head or shoulders are cut off — step back or tilt the camera up' };
    return { id: `cut-${side}`, ok: false, icon: 'swap_horiz', text: `You are leaving the frame on the ${side} — move toward the centre` };
  }

  // Inside the frame but not clearly visible: occlusion, clutter or poor light.
  const names = missing.map((g) => g.key);
  const lower = names.every((n) => n === 'knees' || n === 'ankles');
  return { id: 'low-visibility', ok: false, icon: 'light_mode',
    text: lower ? 'Can’t see your legs clearly — clear the view and add light'
      : 'Can’t see your whole body clearly — improve lighting and avoid obstructions' };
}

/**
 * Debounces analyseFraming so the message doesn’t flicker: a new state must persist for a few
 * consecutive frames before it replaces the current one (longer for “no person”).
 */
export class FramingTracker {
  constructor({ frames = 6, noneFrames = 10 } = {}) {
    this.frames = frames; this.noneFrames = noneFrames;
    this.mirrored = true;
    this.reset();
  }
  reset() { this.current = null; this._cand = null; this._count = 0; }
  update(lm) {
    const next = analyseFraming(lm, this.mirrored);
    if (!this.current) { this.current = next; this._cand = null; this._count = 0; return { status: next, changed: true }; }
    if (next.id === this.current.id) { this._cand = null; this._count = 0; return { status: this.current, changed: false }; }
    if (this._cand?.id === next.id) this._count++; else { this._cand = next; this._count = 1; }
    const need = next.id === 'no-person' ? this.noneFrames : this.frames;
    if (this._count >= need) { this.current = next; this._cand = null; this._count = 0; return { status: next, changed: true }; }
    return { status: this.current, changed: false };
  }
}
