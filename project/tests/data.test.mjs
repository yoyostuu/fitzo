import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkoutSession, clampRest } from '../src/modules/data/session.js';
import { Store, KEYS, validateSession } from '../src/modules/data/storage.js';
import { repStats, summarizeSession, historyStats, fmtDuration } from '../src/modules/data/analytics.js';
import { toCSV, toJSON, CSV_COLUMNS } from '../src/modules/data/exporter.js';
import { applyOverrides, FORM, REPS } from '../src/modules/analysis/config.js';

class MemStorage { constructor() { this.m = new Map(); } getItem(k) { return this.m.has(k) ? this.m.get(k) : null; } setItem(k, v) { if (this.full) throw new Error('QuotaExceededError'); this.m.set(k, String(v)); } removeItem(k) { this.m.delete(k); } }
const rep = (verdict = 'valid', score = 100, side = null) => ({ verdict, score: verdict === 'unverified' ? null : score, side, minAngle: 90.04, issues: verdict === 'incorrect' ? ['depth'] : [] });
const T0 = Date.parse('2026-03-01T10:00:00Z');
const at = (s) => T0 + s * 1000;

function sampleSession(id = 'a1') {
  const s = new WorkoutSession({ now: at(0), id });
  for (let i = 0; i < 3; i++) s.recordRep('squat', rep('valid'), at(10 + i * 3));
  s.recordRep('squat', rep('incorrect', 70), at(20));
  s.recordRep('squat', rep('unverified'), at(23));
  s.finishSet(at(26), 30);
  s.skipRest();
  s.recordRep('lunge', rep('valid', 100, 'L'), at(60)); s.recordRep('lunge', rep('valid', 100, 'R'), at(64));
  return s.end(at(90), { activeSec: 85 });
}

// ---- sets & rest -------------------------------------------------------------------------------
test('sets: reps accumulate in one set; Finish Set closes it and starts rest', () => {
  const s = new WorkoutSession({ now: at(0) });
  s.recordRep('squat', rep(), at(5)); s.recordRep('squat', rep(), at(8));
  assert.equal(s.current.reps.length, 2); assert.equal(s.sets.length, 0);
  const closed = s.finishSet(at(10), 45);
  assert.equal(closed.reps.length, 2); assert.equal(s.sets.length, 1); assert.equal(s.current, null);
  assert.equal(s.resting, true); assert.equal(s.rest.remainingMs, 45000);
});
test('sets: Finish Set with no open set does nothing (no empty sets, no rest)', () => {
  const s = new WorkoutSession({ now: at(0) });
  assert.equal(s.finishSet(at(1)), null); assert.equal(s.resting, false); assert.equal(s.sets.length, 0);
});
test('sets: changing exercise closes the set automatically; set numbers increase', () => {
  const s = new WorkoutSession({ now: at(0) });
  s.recordRep('squat', rep(), at(5));
  const r = s.recordRep('lunge', rep(), at(9));
  assert.ok(r.closedSet && r.closedSet.exercise === 'squat' && r.newSet);
  assert.deepEqual([...s.sets, s.current].map((x) => [x.index, x.exercise]), [[1, 'squat'], [2, 'lunge']]);
});
test('rest: reps are ignored while resting, counted again after skip', () => {
  const s = new WorkoutSession({ now: at(0) });
  s.recordRep('squat', rep(), at(5)); s.finishSet(at(6), 20);
  assert.equal(s.recordRep('squat', rep(), at(7)).recorded, false);
  assert.equal(s.totalReps, 1);
  s.skipRest();
  const r = s.recordRep('squat', rep(), at(8));
  assert.ok(r.recorded && r.newSet && r.setIndex === 2);
});
test('rest timer: counts down, pause/resume, completes exactly once, accumulates rest time', () => {
  const s = new WorkoutSession({ now: at(0) });
  s.recordRep('squat', rep(), at(1)); s.finishSet(at(2), 12);
  assert.equal(s.tick(5000), false); assert.equal(s.rest.remainingMs, 7000);
  s.pauseRest(); s.tick(5000); assert.equal(s.rest.remainingMs, 7000, 'paused rest does not advance');
  s.resumeRest(); assert.equal(s.tick(6000), false); assert.equal(s.rest.remainingMs, 1000);
  assert.equal(s.tick(5000), true, 'finishes'); assert.equal(s.rest.done, true); assert.equal(s.rest.remainingMs, 0);
  assert.equal(s.tick(1000), false, 'does not finish twice');
  assert.equal(s.restElapsedMs, 12000);
  assert.equal(s.counting, true, 'rep counting re-enabled when rest is complete');
});
test('rest: configurable length is clamped to sane limits', () => {
  assert.equal(clampRest(5), 10); assert.equal(clampRest(9999), 600); assert.equal(clampRest('45'), 45); assert.equal(clampRest(NaN), 60);
});

// ---- session records ---------------------------------------------------------------------------------
test('ending: record has sets/reps/duration/rest; ending twice returns the same record (no duplicates)', () => {
  const s = new WorkoutSession({ now: at(0), id: 'x' });
  s.recordRep('squat', rep(), at(3)); s.finishSet(at(4), 10); s.tick(10000);
  const a = s.end(at(30), { activeSec: 25 }); const b = s.end(at(99), { activeSec: 99 });
  assert.strictEqual(a, b); assert.equal(a.durationSec, 25); assert.equal(a.restSec, 10); assert.equal(a.sets.length, 1);
});
test('empty session (no reps) produces no record', () => {
  const s = new WorkoutSession({ now: at(0) }); assert.equal(s.end(at(10)), null);
});
test('interrupted session: toRecord() includes the open set; restored session keeps closed sets', () => {
  const s = new WorkoutSession({ now: at(0), id: 'draft1' });
  s.recordRep('squat', rep(), at(5)); s.recordRep('squat', rep('incorrect', 60), at(8));
  const rec = s.toRecord('interrupted', 12);
  assert.equal(rec.sets.length, 1); assert.equal(rec.sets[0].reps.length, 2); assert.equal(rec.status, 'interrupted');
  const back = WorkoutSession.fromRecord(rec); assert.equal(back.sets.length, 1); assert.equal(back.totalReps, 2);
});

// ---- storage ------------------------------------------------------------------------------------------------
test('storage: save → load round trip, newest first, no duplicate on re-save', () => {
  const st = new Store(new MemStorage());
  const a = sampleSession('a1'); const b = { ...sampleSession('b2'), startedAt: '2026-03-02T10:00:00.000Z', endedAt: '2026-03-02T10:30:00.000Z' };
  assert.ok(st.saveSession(a)); assert.ok(st.saveSession(b)); assert.ok(st.saveSession(a));
  const list = st.loadHistory(); assert.equal(list.length, 2); assert.deepEqual(list.map((s) => s.id), ['b2', 'a1']);
  assert.equal(list[1].sets.length, 2); assert.equal(list[1].sets[0].reps.length, 5);
});
test('storage: delete one session; clear all', () => {
  const st = new Store(new MemStorage()); st.saveSession(sampleSession('a1')); st.saveSession({ ...sampleSession('b2'), startedAt: '2026-03-02T10:00:00.000Z' });
  assert.equal(st.deleteSession('a1'), true); assert.deepEqual(st.loadHistory().map((s) => s.id), ['b2']);
  assert.equal(st.deleteSession('nope'), false);
  st.clearHistory(); assert.deepEqual(st.loadHistory(), []);
});
test('storage: corrupt JSON, wrong shapes and foreign records are ignored safely', () => {
  const mem = new MemStorage(); const st = new Store(mem);
  mem.setItem(KEYS.history, '{not json'); assert.deepEqual(st.loadHistory(), []);
  mem.setItem(KEYS.history, JSON.stringify({ a: 1 })); assert.deepEqual(st.loadHistory(), []);
  mem.setItem(KEYS.history, JSON.stringify([{ id: 1 }, null, 'x', sampleSession('ok')])); assert.deepEqual(st.loadHistory().map((s) => s.id), ['ok']);
  assert.equal(validateSession({ ...sampleSession('z'), sets: [{ exercise: 'yoga', reps: [], startedAt: '2026-01-01' }] }), null);
});
test('storage: unavailable or full storage never throws', () => {
  const none = new Store(null); assert.equal(none.available, false); assert.deepEqual(none.loadHistory(), []); assert.equal(none.saveSession(sampleSession()), false);
  const mem = new MemStorage(); mem.full = true; const st = new Store(mem); assert.equal(st.saveSession(sampleSession()), false); assert.ok(st.lastError);
});
test('storage: only metrics are stored (no frames/video fields survive validation)', () => {
  const rec = { ...sampleSession('m'), video: 'data:video/webm;base64,AAAA', frames: [1, 2, 3] };
  const v = validateSession(rec); assert.equal('video' in v, false); assert.equal('frames' in v, false);
});
test('draft: interrupted workout is recovered into history once, then cleared', () => {
  const st = new Store(new MemStorage()); const s = new WorkoutSession({ now: at(0), id: 'dd' });
  s.recordRep('squat', rep(), at(4)); st.saveDraft(s.toRecord('interrupted', 10));
  const rec = st.recoverInterrupted(); assert.equal(rec.status, 'interrupted'); assert.equal(st.loadHistory().length, 1);
  assert.equal(st.loadDraft(), null); assert.equal(st.recoverInterrupted(), null); assert.equal(st.loadHistory().length, 1);
});
test('draft: a draft with no reps is discarded, not saved', () => {
  const st = new Store(new MemStorage()); st.saveDraft({ id: 'e', startedAt: new Date(at(0)).toISOString(), endedAt: new Date(at(1)).toISOString(), sets: [] });
  assert.equal(st.recoverInterrupted(), null); assert.equal(st.loadHistory().length, 0); assert.equal(st.loadDraft(), null);
});
test('settings: persisted and merged', () => {
  const st = new Store(new MemStorage()); st.saveSettings({ restSeconds: 90 }); st.saveSettings({ cameraId: 'cam1' });
  assert.deepEqual(st.loadSettings(), { restSeconds: 90, cameraId: 'cam1' });
});

// ---- analytics ------------------------------------------------------------------------------------------------------
test('analytics: rep stats, consistency only from scored reps, unverified separate', () => {
  const st = repStats([rep('valid'), rep('valid'), rep('incorrect', 60), rep('unverified'), rep('unverified')]);
  assert.deepEqual([st.total, st.valid, st.incorrect, st.unverified, st.scored, st.consistencyPct], [5, 2, 1, 2, 3, 67]);
  assert.equal(st.avgScore, 87);
  assert.equal(repStats([rep('unverified')]).consistencyPct, null, 'no scored reps → no percentage');
  assert.equal(repStats([]).consistencyPct, null);
});
test('analytics: session summary by exercise and set', () => {
  const sum = summarizeSession(sampleSession());
  assert.equal(sum.total, 7); assert.equal(sum.setCount, 2); assert.equal(sum.unverified, 1);
  assert.deepEqual([sum.byExercise.squat.total, sum.byExercise.lunge.total], [5, 2]);
  assert.equal(sum.byExercise.squat.consistencyPct, 75); assert.equal(sum.byExercise.lunge.left, 1); assert.equal(sum.byExercise.lunge.right, 1);
  assert.equal(sum.sets[0].label, 'Squat'); assert.equal(sum.sets[1].total, 2);
});
test('analytics: history stats and per-exercise progress over time', () => {
  const a = sampleSession('a'); const b = { ...sampleSession('b'), startedAt: '2026-03-05T10:00:00.000Z', endedAt: '2026-03-05T10:20:00.000Z' };
  const h = historyStats([b, a]);
  assert.equal(h.totals.sessions, 2); assert.equal(h.totals.total, 14); assert.equal(h.totals.sets, 4);
  assert.deepEqual(h.progress.squat.points.map((p) => p.sessionId), ['a', 'b'], 'oldest first');
  assert.equal(h.progress.pushup, undefined);
  assert.deepEqual(historyStats([]).totals.total, 0);
});
test('analytics: duration formatting', () => { assert.equal(fmtDuration(65), '01:05'); assert.equal(fmtDuration(3725), '1:02:05'); assert.equal(fmtDuration(null), '00:00'); });

// ---- export ----------------------------------------------------------------------------------------------------------------
test('export CSV: header, one row per set, BOM + CRLF, correct numbers', () => {
  const csv = toCSV([sampleSession('a1')]);
  assert.ok(csv.startsWith('\uFEFFsession_id,')); const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 3); assert.deepEqual(lines[0].replace('\uFEFF', '').split(','), CSV_COLUMNS);
  const row = lines[1].split(','); assert.equal(row[7], 'Squat'); assert.equal(row[11], '5'); assert.equal(row[12], '3'); assert.equal(row[13], '1'); assert.equal(row[14], '1'); assert.equal(row[15], '75');
  const lunge = lines[2].split(','); assert.equal(lunge.at(-2), '1'); assert.equal(lunge.at(-1), '1');
});
test('export CSV: quoting, formula-injection guard, empty history → empty string', () => {
  const rec = sampleSession('weird,"id"'); const csv = toCSV([rec]);
  assert.ok(csv.includes('"weird,""id"""'));
  const bad = sampleSession('=cmd|x'); assert.ok(toCSV([bad]).includes("'=cmd|x"));
  assert.equal(toCSV([]), ''); assert.equal(toJSON([]), '');
});
test('export JSON: parses, includes timestamps, per-rep records and summaries', () => {
  const j = JSON.parse(toJSON([sampleSession('a1')], new Date('2026-03-09T00:00:00Z')));
  assert.equal(j.exportedAtUtc, '2026-03-09T00:00:00.000Z'); assert.equal(j.sessions.length, 1);
  assert.equal(j.sessions[0].sets[0].reps.length, 5); assert.equal(j.sessions[0].summary.total, 7); assert.ok(j.sessions[0].startedAt.endsWith('Z'));
  assert.ok(!JSON.stringify(j).includes('data:'));
});

// ---- threshold overrides ---------------------------------------------------------------------------------------------------
test('config overrides: only known numeric keys apply; bad input rejected', () => {
  const before = FORM.squat.depthKnee, beforeRep = REPS.squat.bottomAngle;
  const r = applyOverrides({ FORM: { squat: { depthKnee: 112, nope: 1 } }, REPS: { squat: { bottomAngle: 'high' } }, EVIL: { a: 1 } });
  assert.deepEqual(r.applied, ['FORM.squat.depthKnee']); assert.equal(r.rejected.length, 3); assert.equal(REPS.squat.bottomAngle, beforeRep);
  applyOverrides({ FORM: { squat: { depthKnee: before } } }); assert.equal(FORM.squat.depthKnee, before);
});
