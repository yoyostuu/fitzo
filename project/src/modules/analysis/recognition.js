// Automatic exercise recognition (squat / push-up / lunge) from per-frame metrics.
// Approach: each frame yields instantaneous evidence per exercise; evidence is smoothed over time and
// the exercise is only announced when it is strong, clearly ahead, and stays that way.
// Frames that carry no information (e.g. standing still) do not change the evidence.
import { RECOGNITION as C } from './config.js';

export const EXERCISES = ['squat', 'pushup', 'lunge'];
export const EXERCISE_NAMES = { squat: 'Squat', pushup: 'Push-Up', lunge: 'Lunge' };
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Instantaneous evidence in [0,1] per exercise, or null when this frame is uninformative. */
export function frameEvidence(m) {
  if (!m || m.tilt == null) return null;
  const ev = { squat: 0, pushup: 0, lunge: 0 };

  const bentEarly = m.kneeMin != null && m.kneeMin < C.kneeBentMax;
  if (m.tilt >= C.horizontalTiltMin && !(bentEarly && m.tilt <= C.leanSquatTiltMax)) {
    // Body roughly horizontal with straight legs: push-up position. Needs arms in view.
    const horiz = clamp01((m.tilt - 35) / 25);
    const arms = m.elbow.value != null ? 1 : 0.5;
    const line = m.bodyLine.value != null ? clamp01((m.bodyLine.value - 120) / 50) : 0.6;
    ev.pushup = horiz * arms * (0.5 + 0.5 * line);
    return ev;
  }
  // a deep forward lean is still a squat/lunge while the knees are bent
  if (m.tilt > C.uprightTiltMax && !(bentEarly && m.tilt <= C.leanSquatTiltMax)) return null; // transitioning: ambiguous

  const bent = m.kneeMin != null && m.kneeMin < C.kneeBentMax;
  const staggerScore = m.stagger != null ? clamp01((m.stagger - C.staggerLunge) / 0.35) : 0;
  const dropScore = m.ankleDrop != null ? clamp01((m.ankleDrop - C.ankleDropLunge) / 0.12) : 0;
  // asymmetry alone is weak evidence (both knees are similar at the bottom of a lunge), so it is capped
  const asymScore = bent && m.kneeAsym != null ? 0.7 * clamp01((m.kneeAsym - C.asymLunge) / 30) : 0;
  const lunge = Math.max(staggerScore, dropScore, asymScore);
  if (lunge >= 0.3) { ev.lunge = lunge; return ev; }
  if (bent && (m.stagger == null || m.stagger < C.staggerSquatMax)) {
    ev.squat = 0.4 + 0.6 * clamp01((C.kneeBentMax - m.kneeMin) / 45);
    return ev;
  }
  return null; // standing with feet together: could be anything
}

export class ExerciseRecognizer {
  constructor() { this.reset(); }
  reset() {
    this.evidence = { squat: 0, pushup: 0, lunge: 0 };
    this.current = null; this.confidence = 0;
    this.challenger = null; this.challengerSince = 0;
    this.lastPoseT = null;
  }

  /** @returns {{exercise:string|null, confidence:number, status:'recognised'|'analysing'|'not-recognised'|'no-pose', evidence:object}} */
  update(m, t) {
    if (!m) {
      if (this.lastPoseT != null && t - this.lastPoseT > C.lostPoseMs) this.reset();
      return this._out('no-pose');
    }
    this.lastPoseT = t;
    const inst = frameEvidence(m);
    if (inst) {
      const dt = this._lastT != null ? Math.max(1, t - this._lastT) : 33;
      const k = 1 - Math.exp(-dt / C.evidenceTauMs);
      for (const e of EXERCISES) this.evidence[e] += (inst[e] - this.evidence[e]) * k;
    }
    this._lastT = t;

    const ranked = EXERCISES.map((e) => [e, this.evidence[e]]).sort((a, b) => b[1] - a[1]);
    const [top, topV] = ranked[0]; const secondV = ranked[1][1];

    if (this.current) {
      if (this.evidence[this.current] < C.releaseAt && topV < C.acceptAt) this.current = null;
      else if (top !== this.current && topV >= C.acceptAt && topV - this.evidence[this.current] >= C.switchMargin) {
        if (this.challenger !== top) { this.challenger = top; this.challengerSince = t; }
        else if (t - this.challengerSince >= C.switchHoldMs) { this.current = top; this.challenger = null; }
      } else this.challenger = null;
    } else if (topV >= C.acceptAt && topV - secondV >= C.switchMargin) {
      this.current = top;
    }
    this.confidence = this.current ? Math.min(1, this.evidence[this.current]) : topV;
    return this._out(this.current ? 'recognised' : topV >= 0.2 ? 'analysing' : 'not-recognised');
  }

  _out(status) {
    return { exercise: this.current, confidence: this.confidence, status, evidence: { ...this.evidence } };
  }
}
