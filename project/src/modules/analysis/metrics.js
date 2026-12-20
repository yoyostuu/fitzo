// Turns one frame of MediaPipe landmarks into smoothed, visibility-checked measurements.
// Every measurement is null when the landmarks it needs are missing or low-visibility.
import { LM, VISIBILITY, VIEW } from './config.js';
import { angleBetween, tiltFromVertical, dist, AngleSmoother } from './angles.js';

const SIDES = ['L', 'R'];
const IDX = {
  L: { sh: LM.lSh, el: LM.lEl, wr: LM.lWr, hip: LM.lHip, kn: LM.lKn, an: LM.lAn, toe: LM.lToe },
  R: { sh: LM.rSh, el: LM.rEl, wr: LM.rWr, hip: LM.rHip, kn: LM.rKn, an: LM.rAn, toe: LM.rToe },
};

/** Angle names that are smoothed per side. */
const ANGLE_KEYS = ['knee', 'hip', 'elbow', 'shoulder', 'bodyLine'];

export class MetricsEngine {
  constructor() {
    this.sm = {};
    for (const k of ANGLE_KEYS) for (const s of SIDES) this.sm[`${k}${s}`] = new AngleSmoother();
    this.sm.tilt = new AngleSmoother();
    this.sm.ratio = new AngleSmoother();
  }
  reset() { Object.values(this.sm).forEach((s) => s.reset()); }

  /**
   * @param {{x:number,y:number,visibility?:number}[]|null} lm normalised landmarks
   * @param {number} w video width px  @param {number} h video height px  @param {number} t ms timestamp
   */
  compute(lm, w, h, t) {
    if (!lm || lm.length < 33) { this._feedNulls(t); return null; }
    const P = (i) => {
      const p = lm[i];
      if (!p || (p.visibility ?? 1) < VISIBILITY.min) return null;
      if (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) return null; // estimated off-screen
      return { x: p.x * w, y: p.y * h, v: p.visibility ?? 1 };
    };
    const pt = { L: {}, R: {} };
    for (const s of SIDES) for (const [name, i] of Object.entries(IDX[s])) pt[s][name] = P(i);

    // Per-side raw angles + chain visibility (min visibility of the three points used)
    const raw = {}; const vis = {};
    const chain = (key, s, a, b, c) => {
      const A = pt[s][a], B = pt[s][b], C = pt[s][c];
      raw[`${key}${s}`] = A && B && C ? angleBetween(A, B, C) : null;
      vis[`${key}${s}`] = A && B && C ? Math.min(A.v, B.v, C.v) : 0;
    };
    for (const s of SIDES) {
      chain('knee', s, 'hip', 'kn', 'an');
      chain('hip', s, 'sh', 'hip', 'kn');
      chain('elbow', s, 'sh', 'el', 'wr');
      chain('shoulder', s, 'hip', 'sh', 'el');
      chain('bodyLine', s, 'sh', 'hip', 'an');
    }
    const ang = {};
    for (const k of ANGLE_KEYS) for (const s of SIDES) ang[`${k}${s}`] = this.sm[`${k}${s}`].update(raw[`${k}${s}`], t);

    const best = (key) => {
      const L = ang[`${key}L`], R = ang[`${key}R`], vL = vis[`${key}L`], vR = vis[`${key}R`];
      if (L != null && R != null) {
        if (Math.abs(vL - vR) < VISIBILITY.sideGap) return { value: (L + R) / 2, side: 'both', vis: Math.min(vL, vR) };
        return vL > vR ? { value: L, side: 'L', vis: vL } : { value: R, side: 'R', vis: vR };
      }
      if (L != null) return { value: L, side: 'L', vis: vL };
      if (R != null) return { value: R, side: 'R', vis: vR };
      return { value: null, side: null, vis: 0 };
    };

    // Torso: hip→shoulder vector using mid-points when both sides exist, else the visible side
    const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a || b || null);
    const shM = mid(pt.L.sh, pt.R.sh), hipM = mid(pt.L.hip, pt.R.hip);
    const tiltRaw = shM && hipM ? tiltFromVertical(hipM, shM) : null;
    const tilt = this.sm.tilt.update(tiltRaw, t);
    const torsoLen = shM && hipM ? dist(shM, hipM) : null;
    const ratioRaw = pt.L.sh && pt.R.sh && torsoLen ? dist(pt.L.sh, pt.R.sh) / torsoLen : null;
    // When only one shoulder is visible the other is hidden behind the body: that is a side view.
    const ratio = this.sm.ratio.update(ratioRaw ?? (shM && hipM ? 0.15 : null), t);
    const view = ratio == null ? null : ratio < VIEW.sideMax ? 'side' : ratio > VIEW.frontMin ? 'front' : 'diagonal';

    // Leg length for normalisation
    const legs = SIDES.map((s) => (pt[s].hip && pt[s].an ? dist(pt[s].hip, pt[s].an) : null)).filter((v) => v);
    const legLen = legs.length ? legs.reduce((a, b) => a + b, 0) / legs.length : null;

    // Stance geometry (lunge / squat recognition)
    const aL = pt.L.an, aR = pt.R.an;
    const stagger = aL && aR && legLen ? Math.abs(aL.x - aR.x) / legLen : null;
    const ankleDrop = aL && aR && legLen ? Math.abs(aL.y - aR.y) / legLen : null;
    let dir = 0; // +1 = person faces image-right, -1 = image-left (from foot direction)
    const toeVec = SIDES.map((s) => (pt[s].toe && pt[s].an ? pt[s].toe.x - pt[s].an.x : null)).filter((v) => v != null);
    if (toeVec.length) { const sum = toeVec.reduce((a, b) => a + b, 0); if (Math.abs(sum) > 4) dir = Math.sign(sum); }

    // Front leg for lunges: furthest along facing direction (side/diagonal) else the lower (closer) foot
    let frontLeg = null;
    if (aL && aR) {
      if (stagger >= 0.35 && dir) frontLeg = (aL.x - aR.x) * dir > 0 ? 'L' : 'R';
      else if (ankleDrop >= 0.06) frontLeg = aL.y > aR.y ? 'L' : 'R';
    }
    const kneeL = ang.kneeL, kneeR = ang.kneeR;
    const kneeMin = kneeL != null && kneeR != null ? Math.min(kneeL, kneeR) : kneeL ?? kneeR ?? null;
    const kneeAsym = kneeL != null && kneeR != null ? Math.abs(kneeL - kneeR) : null;
    let kneeFront = null, kneeRear = null, frontSide = frontLeg;
    if (kneeL != null && kneeR != null) {
      if (frontLeg) { kneeFront = frontLeg === 'L' ? kneeL : kneeR; kneeRear = frontLeg === 'L' ? kneeR : kneeL; }
      else { kneeFront = Math.min(kneeL, kneeR); kneeRear = Math.max(kneeL, kneeR); frontSide = kneeL <= kneeR ? 'L' : 'R'; }
    }
    // Front knee ahead of the ankle (÷ leg length), side/diagonal views only
    let kneeOverToe = null;
    if (frontSide && dir && legLen && pt[frontSide].kn && pt[frontSide].an) kneeOverToe = ((pt[frontSide].kn.x - pt[frontSide].an.x) * dir) / legLen;

    // Knee-cave ratio (front/diagonal): knee gap ÷ ankle gap
    const kL = pt.L.kn, kR = pt.R.kn;
    const kneeSep = kL && kR && aL && aR && Math.abs(aL.x - aR.x) > 8 ? Math.abs(kL.x - kR.x) / Math.abs(aL.x - aR.x) : null;

    // Push-up hip sag: hip offset from the shoulder–ankle line (+ = sagging below it)
    let sag = null;
    const bl = best('bodyLine');
    const sideForLine = bl.side === 'R' ? 'R' : 'L';
    const alt = sideForLine === 'L' ? 'R' : 'L';
    for (const s of [sideForLine, alt]) {
      const S = pt[s].sh, H = pt[s].hip, A = pt[s].an;
      if (S && H && A && Math.abs(A.x - S.x) > 20) {
        const yLine = S.y + ((A.y - S.y) * (H.x - S.x)) / (A.x - S.x);
        sag = (H.y - yLine) / dist(S, A); break;
      }
    }

    const m = {
      t, view, viewRatio: ratio, tilt, torsoLen, legLen,
      knee: best('knee'), hip: best('hip'), elbow: best('elbow'), shoulder: best('shoulder'), bodyLine: bl,
      kneeL, kneeR, kneeMin, kneeAsym, kneeFront, kneeRear, frontSide,
      stagger, ankleDrop, dir, kneeOverToe, kneeSep, sag,
      pt, // pixel-space landmarks (null when unreliable), used for overlay badges
    };
    return m;
  }

  _feedNulls(t) { for (const s of Object.values(this.sm)) s.update(null, t); }
}
