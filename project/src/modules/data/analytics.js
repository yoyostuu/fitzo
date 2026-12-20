// Analytics over recorded sessions. Pure functions; only real recorded reps feed the numbers.
import { EXERCISE_LABELS } from './session.js';

export const EXERCISES = ['squat', 'pushup', 'lunge'];

/** Counts for a list of reps. `consistencyPct` = good-form share of SCORED reps (valid+incorrect); null if none scored. */
export function repStats(reps) {
  const valid = reps.filter((r) => r.verdict === 'valid').length;
  const incorrect = reps.filter((r) => r.verdict === 'incorrect').length;
  const unverified = reps.length - valid - incorrect;
  const scored = valid + incorrect;
  const scores = reps.filter((r) => r.score != null).map((r) => r.score);
  return {
    total: reps.length, valid, incorrect, unverified, scored,
    consistencyPct: scored ? Math.round((valid / scored) * 100) : null,
    avgScore: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
    left: reps.filter((r) => r.side === 'L').length, right: reps.filter((r) => r.side === 'R').length,
  };
}

export function summarizeSet(set) { return { index: set.index, exercise: set.exercise, label: EXERCISE_LABELS[set.exercise] ?? set.exercise, durationSec: set.durationSec ?? null, ...repStats(set.reps) }; }

/** Full summary of one session: totals, per-exercise and per-set breakdowns. */
export function summarizeSession(rec) {
  const allReps = rec.sets.flatMap((s) => s.reps);
  const byExercise = {};
  for (const ex of EXERCISES) {
    const reps = rec.sets.filter((s) => s.exercise === ex).flatMap((s) => s.reps);
    if (reps.length) byExercise[ex] = { label: EXERCISE_LABELS[ex], sets: rec.sets.filter((s) => s.exercise === ex).length, ...repStats(reps) };
  }
  return { id: rec.id, startedAt: rec.startedAt, status: rec.status, durationSec: rec.durationSec, restSec: rec.restSec, setCount: rec.sets.length, ...repStats(allReps), byExercise, sets: rec.sets.map(summarizeSet) };
}

/** Overall + per-exercise progress across sessions (oldest → newest). */
export function historyStats(sessions) {
  const ordered = [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const all = ordered.flatMap((s) => s.sets.flatMap((x) => x.reps));
  const totals = { sessions: ordered.length, durationSec: ordered.reduce((n, s) => n + (s.durationSec || 0), 0), sets: ordered.reduce((n, s) => n + s.sets.length, 0), ...repStats(all) };
  const progress = {};
  for (const ex of EXERCISES) {
    const points = [];
    for (const s of ordered) {
      const reps = s.sets.filter((x) => x.exercise === ex).flatMap((x) => x.reps);
      if (reps.length) points.push({ sessionId: s.id, date: s.startedAt, ...repStats(reps) });
    }
    if (points.length) progress[ex] = { label: EXERCISE_LABELS[ex], points, totalReps: points.reduce((n, p) => n + p.total, 0) };
  }
  return { totals, progress };
}

export const fmtDuration = (sec) => {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};
