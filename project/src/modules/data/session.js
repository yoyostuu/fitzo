// Workout session model: sets, rest timer and rep bookkeeping. Pure logic (no DOM, no storage, no clock):
// callers pass timestamps in ms, so it is fully testable.
//
// A *session* contains *sets*. A set is a run of reps of ONE exercise. Sets are created lazily by the first
// counted rep (so there are never empty sets), and are closed by: Finish Set, an exercise change, or ending the session.
// While resting, reps are not recorded.

export const EXERCISE_LABELS = { squat: 'Squat', pushup: 'Push-Up', lunge: 'Lunge' };
export const DEFAULT_REST_SEC = 60;
export const REST_LIMITS = { min: 10, max: 600 };

let counter = 0;
export const newId = (t = Date.now()) => `s${t.toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const clampRest = (sec) => Math.max(REST_LIMITS.min, Math.min(REST_LIMITS.max, Math.round(Number(sec) || DEFAULT_REST_SEC)));

export class WorkoutSession {
  constructor({ now, restSec = DEFAULT_REST_SEC, id } = {}) {
    this.id = id || newId(now);
    this.startedAt = now; this.endedAt = null;
    this.sets = [];            // closed sets
    this.current = null;       // open set or null
    this.restSecDefault = clampRest(restSec);
    this.rest = { active: false, paused: false, totalMs: 0, remainingMs: 0, done: false };
    this.restElapsedMs = 0;    // actual time spent resting across the session
    this.ended = false;
  }

  /** Counting is allowed unless the user is mid-rest (rest finished/skipped re-enables it). */
  get counting() { return !this.ended && !(this.rest.active && !this.rest.done); }
  get resting() { return this.rest.active && !this.rest.done; }
  get setNumber() { return this.sets.length + (this.current ? 1 : 0) || 1; }
  get totalReps() { return this.sets.reduce((n, s) => n + s.reps.length, 0) + (this.current ? this.current.reps.length : 0); }

  /**
   * Record one counted rep. rep = {n?, verdict:'valid'|'incorrect'|'unverified', score:number|null, side, minAngle, issues[]}.
   * @returns {{recorded:boolean, setIndex?:number, newSet?:boolean, closedSet?:object}}
   */
  recordRep(exercise, rep, now) {
    if (!this.counting) return { recorded: false };
    let closedSet = null, newSet = false;
    if (this.current && this.current.exercise !== exercise) { closedSet = this._closeSet(now); }
    if (!this.current) {
      this.rest = { active: false, paused: false, totalMs: 0, remainingMs: 0, done: false };
      this.current = { index: this.sets.length + 1, exercise, startedAt: now, endedAt: null, reps: [] };
      newSet = true;
    }
    this.current.reps.push({
      n: this.current.reps.length + 1, t: now,
      verdict: rep.verdict, score: rep.score ?? null, side: rep.side ?? null,
      minAngle: rep.minAngle != null ? Math.round(rep.minAngle * 10) / 10 : null, issues: [...(rep.issues || [])],
    });
    return { recorded: true, setIndex: this.current.index, newSet, closedSet };
  }

  _closeSet(now) {
    const s = this.current; if (!s) return null;
    s.endedAt = now; this.sets.push(s); this.current = null;
    return s;
  }

  /** Finish the open set and start a rest period. Returns the closed set or null if there was none. */
  finishSet(now, restSec = this.restSecDefault) {
    if (this.ended) return null;
    const closed = this._closeSet(now);
    if (closed) this.startRest(restSec);
    return closed;
  }

  startRest(sec = this.restSecDefault) {
    const ms = clampRest(sec) * 1000;
    this.rest = { active: true, paused: false, totalMs: ms, remainingMs: ms, done: false };
  }
  pauseRest() { if (this.resting) this.rest.paused = true; }
  resumeRest() { if (this.resting) this.rest.paused = false; }
  /** Skip rest: counting resumes immediately, next rep opens a new set. */
  skipRest() {
    if (!this.rest.active) return;
    this.rest = { active: false, paused: false, totalMs: 0, remainingMs: 0, done: false };
  }
  /** Advance the rest timer by dtMs of *running* time (callers don't tick while the camera is paused). */
  tick(dtMs) {
    if (!this.resting || this.rest.paused) return false;
    const d = Math.min(dtMs, this.rest.remainingMs);
    this.rest.remainingMs -= d; this.restElapsedMs += d;
    if (this.rest.remainingMs <= 0) { this.rest.remainingMs = 0; this.rest.done = true; return true; } // just finished
    return false;
  }

  /**
   * Close the session. Returns a storable record, or null when no reps were counted (nothing worth saving).
   * Idempotent: a second call returns the same record again (never a second, different one).
   */
  end(now, { activeSec, status = 'completed' } = {}) {
    if (this.ended) return this._record;
    this._closeSet(now);
    this.ended = true; this.endedAt = now;
    this._record = this.sets.length ? this.toRecord(status, activeSec) : null;
    return this._record;
  }

  /** Serialisable snapshot (used for storage, drafts and history). Contains metrics only. */
  toRecord(status = 'completed', durationSec) {
    const sets = [...this.sets, ...(this.current ? [{ ...this.current, endedAt: this.endedAt ?? this.current.reps.at(-1)?.t ?? this.current.startedAt }] : [])];
    const end = this.endedAt ?? sets.at(-1)?.endedAt ?? this.startedAt;
    return {
      v: 1, id: this.id, status,
      startedAt: new Date(this.startedAt).toISOString(), endedAt: new Date(end).toISOString(),
      durationSec: Math.max(0, Math.round(durationSec ?? (end - this.startedAt) / 1000)),
      restSec: Math.round(this.restElapsedMs / 1000),
      sets: sets.map((s) => ({
        index: s.index, exercise: s.exercise,
        startedAt: new Date(s.startedAt).toISOString(), endedAt: new Date(s.endedAt ?? end).toISOString(),
        durationSec: Math.max(0, Math.round(((s.endedAt ?? end) - s.startedAt) / 1000)),
        reps: s.reps.map(({ n, verdict, score, side, minAngle, issues }) => ({ n, verdict, score, side, minAngle, issues })),
      })),
    };
  }

  /** Restore an in-progress session from a draft record (open set is re-opened as closed: safest after a crash). */
  static fromRecord(rec) {
    const s = new WorkoutSession({ now: Date.parse(rec.startedAt), id: rec.id });
    s.sets = rec.sets.map((x) => ({ index: x.index, exercise: x.exercise, startedAt: Date.parse(x.startedAt), endedAt: Date.parse(x.endedAt), reps: x.reps.map((r) => ({ ...r })) }));
    s.restElapsedMs = (rec.restSec || 0) * 1000;
    return s;
  }
}
