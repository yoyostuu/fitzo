// Synthetic MediaPipe-style landmarks for tests. A stick figure is built with forward kinematics
// in "metres", then projected to a 1280×720 frame (400 px per metre). NOT real pose data: used
// only to exercise the angle / recognition / counting / feedback logic deterministically.
export const W = 1280, H = 720, PX = 400, GROUND_Y = 650;
const L1 = 0.45, L2 = 0.45, TORSO = 0.5, UPPER = 0.3, FORE = 0.3;

export function rng(seed = 1) { let s = seed; return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296); }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());

/** Two-bar IK: knee position for hip→ankle with segment lengths a,b. `bend` = ±1 picks the side. */
function ik(hip, ank, a, b, bend) {
  const dx = ank.x - hip.x, dy = ank.y - hip.y; let d = Math.hypot(dx, dy);
  d = Math.min(d, a + b - 1e-4);
  const ca = (a * a + d * d - b * b) / (2 * a * d), ang = Math.acos(Math.max(-1, Math.min(1, ca)));
  const base = Math.atan2(dy, dx);
  const th = base + bend * ang;
  return { x: hip.x + a * Math.cos(th), y: hip.y + a * Math.sin(th) };
}
const kneeAngle = (d) => 2 * Math.asin(Math.min(1, d / (L1 + L2))) * 180 / Math.PI;

/** Build 33 landmarks from named joints (metres, y up). */
function build(j, opts = {}) {
  const { vis = {}, noise = 0, r = rng(7), facing = 1, xOff = 0, farVis = 0.8 } = opts;
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.05 }));
  const put = (i, p, v = 0.95) => {
    const jit = noise ? [gauss(r) * noise, gauss(r) * noise] : [0, 0];
    lm[i] = { x: (640 + xOff + p.x * PX * facing) / W + jit[0] / W * 1, y: (GROUND_Y - p.y * PX) / H + jit[1] / H, z: 0, visibility: vis[i] ?? v };
  };
  // near side = LEFT landmarks, far side = RIGHT (slightly offset, lower visibility)
  const off = j.farDx ?? 0.04;
  const side = (S, dx, v) => {
    const o = (p) => ({ x: p.x + dx, y: p.y });
    const base = S === 'L' ? { sh: 11, el: 13, wr: 15, hip: 23, kn: 25, an: 27, toe: 31 } : { sh: 12, el: 14, wr: 16, hip: 24, kn: 26, an: 28, toe: 32 };
    const src = S === 'L' ? j.L : j.R;
    for (const k of Object.keys(base)) if (src[k]) put(base[k], o(src[k]), v);
  };
  side('L', 0, 0.95); side('R', off * (j.farSign ?? 1), farVis);
  if (j.nose) put(0, j.nose, 0.95);
  return lm;
}
const toeOf = (an) => ({ x: an.x + 0.15, y: 0.02 });
const arms = (sh, fwd = 0.25) => ({ el: { x: sh.x + fwd * 0.5, y: sh.y - 0.2 }, wr: { x: sh.x + fwd, y: sh.y - 0.25 } });

/** Side-view squat. kneeDeg ≈ knee interior angle; lean = torso tilt from vertical (deg). */
export function squat(kneeDeg, lean = 20, o = {}) {
  const D = (L1 + L2) * Math.sin((kneeDeg * Math.PI) / 360);
  const hx = -(L1 + L2 - D) * 0.5, hy = Math.sqrt(Math.max(0.01, D * D - hx * hx));
  const hip = { x: hx, y: hy }, an = { x: 0, y: 0 };
  const kn = ik({ x: hip.x, y: -hip.y }, { x: 0, y: 0 }, L1, L2, 1); kn.y = -kn.y;
  const t = (lean * Math.PI) / 180;
  const sh = { x: hip.x + TORSO * Math.sin(t), y: hip.y + TORSO * Math.cos(t) };
  const a = arms(sh);
  const foot = toeOf(an);
  const joint = { sh, hip, kn, an, toe: foot, ...a };
  return build({ L: joint, R: { ...joint }, nose: { x: sh.x + 0.1, y: sh.y + 0.2 } }, o);
}

/** Front-ish squat (diagonal): same legs but a wider shoulder spread, knees can cave. */
export function squatDiagonal(kneeDeg, { cave = 0, lean = 15 } = {}, o = {}) {
  const lm = squat(kneeDeg, lean, o);
  const shift = (i, dx) => { lm[i].x += dx / W; };
  // spread shoulders/hips/ankles left-right to emulate a ~45° view
  shift(11, -0.12 * PX); shift(12, 0.12 * PX); shift(23, -0.07 * PX); shift(24, 0.07 * PX);
  shift(27, -0.14 * PX); shift(28, 0.14 * PX);
  shift(25, (-0.14 + cave) * PX); shift(26, (0.14 - cave) * PX);
  lm.forEach((p) => { if (p.visibility < 0.9) p.visibility = 0.9; });
  return lm;
}

/** Side-view push-up. elbowDeg controls depth; sag (m) pushes hips down (+) or up (−). */
export function pushup(elbowDeg, { sag = 0, o = {} } = {}) {
  const Lb = 1.4;
  // solve body pitch so that the elbow interior angle matches: shoulder height D (arm vertical)
  const D = Math.sqrt(UPPER * UPPER + FORE * FORE - 2 * UPPER * FORE * Math.cos((elbowDeg * Math.PI) / 180));
  const beta = Math.asin(Math.min(1, D / Lb));
  const an = { x: -Lb * Math.cos(beta), y: 0.04 };
  const sh = { x: 0, y: D };
  const wr = { x: 0, y: 0 };
  // elbow: circle intersection, flaring backward
  const el = (() => { const d = Math.hypot(sh.x - wr.x, sh.y - wr.y); const a = (FORE * FORE - UPPER * UPPER + d * d) / (2 * d); const hh = Math.sqrt(Math.max(0, FORE * FORE - a * a)); const px = wr.x + (a * (sh.x - wr.x)) / d, py = wr.y + (a * (sh.y - wr.y)) / d; return { x: px - (hh * (sh.y - wr.y)) / d, y: py + (hh * (sh.x - wr.x)) / d }; })();
  if (el.x > 0) el.x = -el.x; // flare back
  const hipF = Lb ? TORSO / Lb : 0.35;
  const hip = { x: sh.x + (an.x - sh.x) * hipF, y: sh.y + (an.y - sh.y) * hipF - sag };
  const kn = { x: (hip.x + an.x) / 2, y: (hip.y + an.y) / 2 };
  const toe = { x: an.x - 0.1, y: 0.02 }; // toes point away from the head (facing right = head right)
  const j = { sh, el, wr, hip, kn, an, toe };
  return build({ L: j, R: { ...j }, nose: { x: sh.x + 0.18, y: sh.y + 0.02 } }, o);
}

/**
 * Side-view lunge facing right. frontKnee = front-knee interior angle, the rear leg follows by IK
 * with the rear ankle fixed 0.8 m behind the front ankle.
 */
export function lunge(frontKnee, { lean = 8, kneeOver = 0, o = {} } = {}) {
  const frontAn = { x: 0.4, y: 0 }, rearAn = { x: -0.4, y: 0 };
  const D = (L1 + L2) * Math.sin((frontKnee * Math.PI) / 360);
  const hx = frontAn.x - Math.sqrt(Math.max(0, D * D - 0)) * 0.0 - 0.25 * 0 - (0) ;
  // hip x midway-ish; solve hip height so the front knee angle matches
  const hip = { x: 0.0 + kneeOver * 0.5, y: 0 };
  let lo = 0.2, hi = 0.9;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; hip.y = mid; const d = Math.hypot(frontAn.x - hip.x, mid); if (d > D) hi = mid; else lo = mid; }
  const kF = ik({ x: hip.x, y: -hip.y }, { x: frontAn.x, y: 0 }, L1, L2, -1); kF.y = -kF.y; kF.x += kneeOver;
  const kR = ik({ x: hip.x, y: -hip.y }, { x: rearAn.x, y: 0 }, L1, L2, 1); kR.y = -kR.y;
  const t = (lean * Math.PI) / 180;
  const sh = { x: hip.x + TORSO * Math.sin(t), y: hip.y + TORSO * Math.cos(t) };
  const a = arms(sh, 0.1);
  const front = { sh, hip, kn: kF, an: frontAn, toe: toeOf(frontAn), ...a };
  const rear = { sh, hip, kn: kR, an: rearAn, toe: { x: rearAn.x + 0.12, y: 0.02 }, ...a };
  return build({ L: front, R: rear, nose: { x: sh.x + 0.1, y: sh.y + 0.2 }, farDx: 0.0 }, o);
}

export const kneeDegAt = kneeAngle;

/** Run a sequence of [landmarks] through the analyzer at 30 fps; returns all snapshots. */
export function run(analyzer, frames, { fps = 30, t0 = 1000 } = {}) {
  const snaps = []; let t = t0;
  for (const lm of frames) { snaps.push(analyzer.update(lm, { w: W, h: H }, t)); t += 1000 / fps; }
  analyzer._t = t; return snaps;
}

/** Smooth cosine cycle between top and bottom angles. n frames per rep. */
export function cycle(top, bottom, n = 60, holdBottom = 0) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(bottom + ((top - bottom) * (1 + Math.cos((2 * Math.PI * i) / n))) / 2);
  if (holdBottom) out.splice(Math.floor(n / 2), 0, ...Array(holdBottom).fill(bottom));
  return out;
}
