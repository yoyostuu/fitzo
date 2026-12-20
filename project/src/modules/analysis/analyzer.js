// Orchestrates Session 3: metrics → recognition → rep counters → form feedback.
// Pure logic (no DOM, no MediaPipe import) so it can be unit-tested with simulated landmarks.
import { LM, REPS, FORM } from './config.js';
import { MetricsEngine } from './metrics.js';
import { ExerciseRecognizer, EXERCISES, EXERCISE_NAMES } from './recognition.js';
import { RepCounter } from './repCounter.js';
import { RepRecorder, evaluateRep, LiveCue, Cooldown, MESSAGES } from './formFeedback.js';

const ROW_LABELS = {
  squat: ['Knee Flexion', 'Hip Angle', 'Torso Lean'],
  pushup: ['Elbow Angle', 'Shoulder Angle', 'Body Line'],
  lunge: ['Front Knee', 'Rear Knee', 'Torso Lean'],
};
const UPRIGHT_MAX_TILT = 75; // gating for the squat/lunge counters (deep forward lean still counts)
const PUSHUP_MIN_TILT = 45;  // gating for the push-up counter (also needs straight legs)
const PUSHUP_LEGS_STRAIGHT = 135; // knee angle above this = legs straight (not a squat/lunge)

const emptyTally = () => ({ reps: [], left: 0, right: 0 });

export class WorkoutAnalyzer {
  constructor() {
    this.metrics = new MetricsEngine();
    this.recognizer = new ExerciseRecognizer();
    this.counters = Object.fromEntries(EXERCISES.map((e) => [e, new RepCounter(e)]));
    this.recorders = Object.fromEntries(EXERCISES.map((e) => [e, new RepRecorder(e)]));
    this.live = new LiveCue();
    this.cool = new Cooldown();
    this.tallies = Object.fromEntries(EXERCISES.map((e) => [e, emptyTally()]));
    this.rec = { exercise: null, confidence: 0, status: 'no-pose', evidence: {} };
    /** When false (e.g. during rest) reps are tracked but never committed or reported. */
    this.countingEnabled = true;
  }

  /** Pause / lost camera: drop in-progress state but keep the counted reps. */
  pause() {
    this.metrics.reset(); this.recognizer.reset(); this.live.reset(); this.cool.reset();
    EXERCISES.forEach((e) => { this.counters[e].reset(); this.recorders[e].reset(); });
    this.rec = { exercise: null, confidence: 0, status: 'no-pose', evidence: {} };
  }
  /** New session: also clears tallies. */
  resetAll() { this.pause(); this.tallies = Object.fromEntries(EXERCISES.map((e) => [e, emptyTally()])); }

  signals(m) {
    if (!m) return { squat: null, pushup: null, lunge: null };
    const upright = m.tilt != null && m.tilt <= UPRIGHT_MAX_TILT;
    return {
      squat: upright ? m.knee.value : null,
      lunge: upright ? m.kneeMin : null,
      pushup: m.tilt != null && m.tilt >= PUSHUP_MIN_TILT && (m.kneeMin == null || m.kneeMin >= PUSHUP_LEGS_STRAIGHT) ? m.elbow.value : null,
    };
  }

  /**
   * @param {object[]|null} landmarks normalised MediaPipe landmarks (first pose) or null
   * @param {{w:number,h:number}} size video size in px   @param {number} t timestamp ms
   */
  update(landmarks, size, t) {
    const m = this.metrics.compute(landmarks, size.w, size.h, t);
    const rec = this.recognizer.update(m, t);
    this.rec = rec;
    const sig = this.signals(m);
    const feed = [];

    for (const ex of EXERCISES) {
      const counter = this.counters[ex];
      const ev = counter.update(sig[ex], t);
      const recorder = this.recorders[ex];
      if (ev?.type === 'start') recorder.reset();
      if (m && counter.state !== 'top') recorder.add(m, sig[ex], REPS[ex].bottomAngle);
      if (!ev || ev.type === 'start') continue;
      const active = rec.exercise === ex;
      if (!this.countingEnabled) continue;
      if (ev.type === 'rep' && active) feed.push(this._commitRep(ex, ev, recorder, t));
      else if (ev.type === 'partial' && active && ev.reason === 'shallow' && this.cool.allow('shallow', t)) {
        feed.push({ kind: 'partial', ok: false, title: MESSAGES.shallow, detail: 'Partial rep — not counted' });
      }
    }

    const ex = rec.exercise;
    const moving = ex ? this.counters[ex].state !== 'top' : false;
    const cue = this.live.update(ex, m, ex ? sig[ex] : null, ex ? REPS[ex].bottomAngle : 0, moving);
    let liveCue = null;
    if (cue && this.cool.allow(`live:${cue.id}`, t)) feed.push({ kind: 'cue', ok: false, title: cue.text, detail: 'Live check' });
    if (cue) liveCue = cue;

    return {
      m, exercise: ex, exerciseName: ex ? EXERCISE_NAMES[ex] : null,
      confidence: rec.confidence, status: rec.status,
      rows: this._rows(ex, m), annotations: this._annotations(ex, m),
      state: ex ? this.counters[ex].state : null,
      tally: ex ? this.tallies[ex] : null, tallies: this.tallies,
      cue: liveCue, feed,
    };
  }

  _commitRep(ex, ev, recorder, t) {
    const verdict = evaluateRep(ex, recorder, ev.minAngle);
    const tally = this.tallies[ex];
    const side = ex === 'lunge' ? recorder.frontSide : null;
    if (side === 'L') tally.left++; else if (side === 'R') tally.right++;
    const rep = { n: tally.reps.length + 1, verdict: verdict.verdict, score: verdict.score, side, minAngle: ev.minAngle, issues: verdict.issues.map((i) => i.id) };
    tally.reps.push(rep);
    const sideTxt = side ? ` · ${side === 'L' ? 'left' : 'right'} leg forward` : '';
    if (verdict.verdict === 'valid') {
      return { kind: 'rep', exercise: ex, ok: true, title: `Rep ${rep.n} · Good form`, detail: verdict.passes.slice(0, 2).join(' · ') + sideTxt, rep };
    }
    if (verdict.verdict === 'incorrect') {
      const rest = verdict.issues.slice(1).map((i) => i.text).join(' · ');
      return { kind: 'rep', exercise: ex, ok: false, title: verdict.issues[0].text, detail: `Rep ${rep.n}${rest ? ' · ' + rest : ''}${sideTxt}`, rep };
    }
    return { kind: 'rep', exercise: ex, ok: null, title: `Rep ${rep.n} counted`, detail: 'Form not checked: ' + verdict.notChecked[0] + sideTxt, rep };
  }

  _rows(ex, m) {
    const key = ex || 'squat';
    const labels = ROW_LABELS[key];
    let v = [null, null, null];
    if (m) {
      if (key === 'squat') v = [m.knee.value, m.hip.value, m.tilt];
      else if (key === 'pushup') v = [m.elbow.value, m.shoulder.value, m.bodyLine.value];
      else v = [m.kneeFront, m.kneeRear, m.tilt];
    }
    return labels.map((label, i) => ({ label, value: v[i] }));
  }

  /** Angle indicators drawn on the skeleton (landmark indices, resolved by the overlay). */
  _annotations(ex, m) {
    if (!ex || !m) return [];
    const idx = {
      L: { sh: LM.lSh, el: LM.lEl, wr: LM.lWr, hip: LM.lHip, kn: LM.lKn, an: LM.lAn },
      R: { sh: LM.rSh, el: LM.rEl, wr: LM.rWr, hip: LM.rHip, kn: LM.rKn, an: LM.rAn },
    };
    const out = [];
    const good = '#4AE176', plain = '#B8FF00';
    if (ex === 'squat') {
      const s = m.knee.side === 'R' ? 'R' : 'L'; // best-visible side (or left when both agree)
      const sides = m.knee.side === 'both' ? ['L', 'R'] : [s];
      for (const side of sides) {
        const v = side === 'L' ? m.kneeL : m.kneeR;
        if (v != null) out.push({ a: idx[side].hip, b: idx[side].kn, c: idx[side].an, text: `${Math.round(v)}° KNEE`, color: v <= FORM.squat.depthKnee ? good : plain });
      }
    } else if (ex === 'pushup') {
      const side = m.elbow.side === 'R' ? 'R' : 'L';
      if (m.elbow.value != null) out.push({ a: idx[side].sh, b: idx[side].el, c: idx[side].wr, text: `${Math.round(m.elbow.value)}° ELBOW`, color: m.elbow.value <= FORM.pushup.depthElbow ? good : plain });
    } else {
      const f = m.frontSide;
      if (f && m.kneeFront != null) out.push({ a: idx[f].hip, b: idx[f].kn, c: idx[f].an, text: `${Math.round(m.kneeFront)}° FRONT`, color: m.kneeFront <= FORM.lunge.depthKnee ? good : plain });
      const r = f === 'L' ? 'R' : f === 'R' ? 'L' : null;
      if (r && m.kneeRear != null) out.push({ a: idx[r].hip, b: idx[r].kn, c: idx[r].an, text: `${Math.round(m.kneeRear)}° REAR`, color: plain });
    }
    return out;
  }
}
export { EXERCISE_NAMES, EXERCISES };
