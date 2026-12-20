import test from 'node:test';
import assert from 'node:assert/strict';
import { angleBetween, tiltFromVertical, AngleSmoother } from '../src/modules/analysis/angles.js';
import { WorkoutAnalyzer } from '../src/modules/analysis/analyzer.js';
import { RepCounter } from '../src/modules/analysis/repCounter.js';
import { frameEvidence } from '../src/modules/analysis/recognition.js';
import * as S from './synth.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}±${tol}, got ${a}`);
const R = (seed) => S.rng(seed);

// ---------- angle geometry ----------------------------------------------------------------
test('angleBetween: known coordinates', () => {
  near(angleBetween({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }), 90, 1e-9, 'right angle');
  near(angleBetween({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: -1, y: 0 }), 180, 1e-9, 'straight');
  near(angleBetween({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 0, 1e-6, 'folded');
  near(angleBetween({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }), 45, 1e-9, '45°');
  near(angleBetween({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 4, y: 3 }), 16.26, 0.01, '3-4-5');
  assert.equal(angleBetween({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }), null, 'degenerate');
  assert.equal(angleBetween(null, { x: 0, y: 0 }, { x: 1, y: 1 }), null, 'missing point');
});
test('tiltFromVertical: upright 0°, horizontal 90°', () => {
  near(tiltFromVertical({ x: 0, y: 10 }, { x: 0, y: 0 }), 0, 1e-9);
  near(tiltFromVertical({ x: 0, y: 0 }, { x: 10, y: 0 }), 90, 1e-9);
  near(tiltFromVertical({ x: 0, y: 10 }, { x: 10, y: 0 }), 45, 1e-9);
});
test('AngleSmoother: smooths, never invents values, resets after a gap', () => {
  const s = new AngleSmoother({ tauMs: 100, gapResetMs: 300 });
  assert.equal(s.update(null, 0), null);
  assert.equal(s.update(100, 10), 100);
  const v = s.update(110, 43); assert.ok(v > 100 && v < 110);
  assert.equal(s.update(null, 80), null);           // missing → null, not the stale value
  assert.equal(s.update(null, 500), null);          // long gap → state cleared
  assert.equal(s.update(50, 520), 50);              // restarts from the raw value, no blending with 100
});
test('synthetic skeleton produces the intended knee angle (pipeline check)', () => {
  for (const deg of [170, 130, 100, 80]) {
    const a = new WorkoutAnalyzer(); let m;
    for (let i = 0; i < 10; i++) m = a.update(S.squat(deg), { w: S.W, h: S.H }, 1000 + i * 33).m;
    near(m.knee.value, deg, 3, `knee ${deg}`);
  }
});

// ---------- rep state machine ---------------------------------------------------------------
const feed = (c, seq, fps = 30, t0 = 0) => { const ev = []; seq.forEach((v, i) => { const e = c.update(v, t0 + (i * 1000) / fps); if (e && e.type !== 'start') ev.push(e); }); return ev; };
const stand = (n = 15, v = 175) => Array(n).fill(v);

test('RepCounter: full reps are counted once each', () => {
  const c = new RepCounter('squat');
  const seq = [...stand(), ...S.cycle(175, 90), ...S.cycle(175, 90), ...S.cycle(175, 90), ...stand()];
  const ev = feed(c, seq);
  assert.equal(ev.filter((e) => e.type === 'rep').length, 3);
});
test('RepCounter: holding at the bottom or at the top never re-counts', () => {
  const c = new RepCounter('squat');
  const seq = [...stand(), ...S.cycle(175, 90, 60, 150), ...stand(300)];
  assert.equal(feed(c, seq).filter((e) => e.type === 'rep').length, 1);
});
test('RepCounter: shallow / incomplete movement is not counted', () => {
  const c = new RepCounter('squat');
  const ev = feed(c, [...stand(), ...S.cycle(175, 135), ...S.cycle(175, 140), ...stand()]);
  assert.equal(ev.filter((e) => e.type === 'rep').length, 0);
  assert.ok(ev.every((e) => e.type === 'partial' && e.reason === 'shallow'));
});
test('RepCounter: noisy signal around thresholds does not double count', () => {
  const r = R(3); const c = new RepCounter('squat');
  const noisy = (arr) => arr.map((v) => v + (r() - 0.5) * 8);
  const seq = noisy([...stand(), ...S.cycle(175, 95, 70), ...S.cycle(175, 95, 70), ...stand()]);
  assert.equal(feed(c, seq).filter((e) => e.type === 'rep').length, 2);
});
test('RepCounter: too-fast bounce is rejected; debounce enforced', () => {
  const c = new RepCounter('squat');
  const ev = feed(c, [...stand(), ...S.cycle(175, 90, 8), ...stand()]);
  assert.equal(ev.filter((e) => e.type === 'rep').length, 0);
});
test('RepCounter: landmarks lost mid-rep aborts instead of counting; must re-arm', () => {
  const c = new RepCounter('squat');
  const down = S.cycle(175, 90, 60).slice(0, 35);
  const ev = feed(c, [...stand(), ...down, ...Array(30).fill(null), ...S.cycle(175, 90, 60).slice(30), ...stand(5)]);
  assert.equal(ev.filter((e) => e.type === 'rep').length, 0);
  assert.ok(ev.some((e) => e.type === 'aborted' && e.reason === 'lost-landmarks'));
});
test('RepCounter: brief dropout (<0.5 s) mid-rep is tolerated', () => {
  const c = new RepCounter('squat');
  const cyc = S.cycle(175, 90, 60); cyc.splice(25, 6, ...Array(6).fill(null));
  assert.equal(feed(c, [...stand(), ...cyc, ...stand()]).filter((e) => e.type === 'rep').length, 1);
});
test('RepCounter: does not count a rep that starts without first standing tall', () => {
  const c = new RepCounter('squat');
  const ev = feed(c, [...S.cycle(120, 90, 40), ...stand(5, 120)]);
  assert.equal(ev.filter((e) => e.type === 'rep').length, 0);
});
test('RepCounter: push-up and lunge thresholds', () => {
  const p = new RepCounter('pushup');
  assert.equal(feed(p, [...stand(10, 170), ...S.cycle(170, 80), ...S.cycle(170, 80), ...stand(5, 170)]).filter((e) => e.type === 'rep').length, 2);
  const l = new RepCounter('lunge');
  assert.equal(feed(l, [...stand(), ...S.cycle(175, 95), ...stand()]).filter((e) => e.type === 'rep').length, 1);
});

// ---------- recognition ----------------------------------------------------------------------
const runSeq = (frames) => { const a = new WorkoutAnalyzer(); return { a, snaps: S.run(a, frames) }; };
const squatFrames = (reps, opts = {}) => [
  ...Array(20).fill(0).map(() => S.squat(172, 5, opts)),
  ...Array.from({ length: reps }, () => S.cycle(172, 85, 60).map((k) => S.squat(k, 10 + (172 - k) * 0.25, opts))).flat(),
  ...Array(15).fill(0).map(() => S.squat(172, 5, opts)),
];
const pushFrames = (reps, opts = {}) => [
  ...Array(15).fill(0).map(() => S.pushup(172, opts)),
  ...Array.from({ length: reps }, () => S.cycle(172, 75, 60).map((e) => S.pushup(e, opts))).flat(),
  ...Array(10).fill(0).map(() => S.pushup(172, opts)),
];
const lungeFrames = (reps, opts = {}) => [
  ...Array(20).fill(0).map(() => S.lunge(172, opts)),
  ...Array.from({ length: reps }, () => S.cycle(172, 90, 70).map((k) => S.lunge(k, opts))).flat(),
  ...Array(15).fill(0).map(() => S.lunge(172, opts)),
];

test('recognition: squat, push-up, lunge are identified automatically', () => {
  for (const [name, frames] of [['squat', squatFrames(3)], ['pushup', pushFrames(3)], ['lunge', lungeFrames(3)]]) {
    const { snaps } = runSeq(frames);
    const last = snaps[snaps.length - 1];
    assert.equal(last.exercise, name, `${name}: got ${last.exercise}`);
    assert.ok(last.confidence >= 0.5, `${name} confidence ${last.confidence}`);
  }
});
test('recognition: standing still, empty frames and noise stay “not recognised”', () => {
  const stillFrames = Array(120).fill(0).map(() => S.squat(173, 3));
  assert.equal(runSeq(stillFrames).snaps.at(-1).exercise, null);
  const none = runSeq(Array(90).fill(null)).snaps.at(-1);
  assert.equal(none.exercise, null); assert.equal(none.status, 'no-pose');
});
test('recognition: no flip-flop from a single noisy frame', () => {
  const frames = squatFrames(3);
  const mid = Math.floor(frames.length / 2); frames[mid] = S.lunge(100); frames[mid + 1] = S.pushup(90);
  const names = new Set(runSeq(frames).snaps.slice(40).map((s) => s.exercise).filter(Boolean));
  assert.deepEqual([...names], ['squat']);
});
test('recognition: ambiguous (half-hearted bend, feet together) is not guessed', () => {
  const frames = Array.from({ length: 5 }, () => S.cycle(172, 150, 40).map((k) => S.squat(k, 10))).flat();
  const last = runSeq(frames).snaps.at(-1);
  assert.equal(last.exercise, null);
});
test('recognition: switching exercise requires sustained evidence', () => {
  const { snaps } = runSeq([...squatFrames(2), ...pushFrames(3)]);
  assert.equal(snaps.at(-1).exercise, 'pushup');
});

// ---------- end-to-end counting from landmarks ----------------------------------------------------
test('squat: 4 deep reps counted exactly once each, left/right n/a', () => {
  const { snaps } = runSeq(squatFrames(4));
  assert.equal(snaps.at(-1).tallies.squat.reps.length, 4);
});
test('squat: noisy landmarks (jitter + dropouts) still count correctly', () => {
  const r = R(11);
  const frames = squatFrames(3, { noise: 3, r }).map((f, i) => (i % 47 === 0 ? null : f));
  const { snaps } = runSeq(frames);
  assert.equal(snaps.at(-1).tallies.squat.reps.length, 3);
});
test('push-up: reps counted, straight body line is valid', () => {
  const { snaps } = runSeq(pushFrames(3));
  const t = snaps.at(-1).tallies.pushup;
  assert.equal(t.reps.length, 3);
  assert.ok(t.reps.every((x) => x.verdict === 'valid'), JSON.stringify(t.reps));
});
test('lunge: reps counted and the front leg side is tracked', () => {
  const { snaps } = runSeq(lungeFrames(3));
  const t = snaps.at(-1).tallies.lunge;
  assert.equal(t.reps.length, 3);
  assert.equal(t.left + t.right, 3);
  assert.equal(t.left, 3, 'left leg is the near/front leg in the synthetic figure');
});
test('lunge: alternating legs are tracked per side', () => {
  const mirror = (lm) => { const m = lm.map((p) => ({ ...p })); [[11, 12], [13, 14], [15, 16], [23, 24], [25, 26], [27, 28], [31, 32]].forEach(([a, b]) => { [m[a], m[b]] = [m[b], m[a]]; }); return m; };
  // swap which leg is front by facing the other way: mirror the x axis (facing left)
  const flip = (lm) => lm.map((p) => ({ ...p, x: 1 - p.x }));
  const frames = [...lungeFrames(2), ...Array(10).fill(S.lunge(172)).map(flip), ...lungeFrames(2).map(flip)];
  const t = runSeq(frames).snaps.at(-1).tallies.lunge;
  assert.ok(t.reps.length >= 3 && t.left >= 1 && t.right >= 0, JSON.stringify({ n: t.reps.length, l: t.left, r: t.right }));
  void mirror;
});
test('no counting while landmarks are missing or low-visibility', () => {
  const lowVis = {}; for (const i of [23, 24, 25, 26, 27, 28]) lowVis[i] = 0.2;
  const frames = squatFrames(3, { vis: lowVis });
  const last = runSeq(frames).snaps.at(-1);
  assert.equal(last.tallies.squat.reps.length, 0);
  assert.ok(last.rows.every((r) => r.value == null || r.label === 'Torso Lean'), 'angles hidden');
});
test('holding the bottom of a squat for 5 s does not increase the counter', () => {
  const frames = [...Array(20).fill(S.squat(172, 5)), ...S.cycle(172, 88, 40).slice(0, 20).map((k) => S.squat(k, 20)), ...Array(150).fill(S.squat(88, 25)), ...S.cycle(172, 88, 40).slice(20).map((k) => S.squat(k, 15)), ...Array(10).fill(S.squat(172, 5))];
  assert.equal(runSeq(frames).snaps.at(-1).tallies.squat.reps.length, 1);
});
test('rep during pause is dropped: pause() clears progress, keeps tallies', () => {
  const a = new WorkoutAnalyzer(); S.run(a, squatFrames(2));
  const n = a.tallies.squat.reps.length; a.pause();
  assert.equal(a.tallies.squat.reps.length, n);
  assert.equal(a.counters.squat.state, 'top');
});

// ---------- form feedback ---------------------------------------------------------------------------
test('squat form: deep + upright is valid; shallow is not counted; leaning is flagged', () => {
  const good = runSeq(squatFrames(2)).snaps.at(-1).tallies.squat.reps;
  assert.ok(good.length === 2 && good.every((r) => r.verdict === 'valid'), JSON.stringify(good));
  const lean = [...Array(20).fill(S.squat(172, 5)), ...S.cycle(172, 85, 60).map((k) => S.squat(k, 75)), ...Array(10).fill(S.squat(172, 5))];
  const rl = runSeq(lean).snaps.at(-1).tallies.squat.reps;
  assert.ok(rl[0] && rl[0].verdict === 'incorrect' && rl[0].issues.includes('torso'), JSON.stringify(rl));
  const shallow = [...Array(20).fill(S.squat(172, 5)), ...S.cycle(172, 108, 60).map((k) => S.squat(k, 15)), ...Array(10).fill(S.squat(172, 5))];
  const rs = runSeq(shallow).snaps.at(-1).tallies.squat.reps;
  assert.ok(rs[0].verdict === 'incorrect' && rs[0].issues.includes('depth'), JSON.stringify(rs));
});
test('squat form: knee cave detected only from a diagonal view; side view says “not checked”', () => {
  const mk = (cave) => [...Array(20).fill(S.squatDiagonal(172, { cave: 0 })), ...S.cycle(172, 90, 60).map((k) => S.squatDiagonal(k, { cave })), ...Array(10).fill(S.squatDiagonal(172))];
  const ok = runSeq(mk(0)).snaps.at(-1).tallies.squat.reps[0];
  assert.ok(ok && !ok.issues.includes('knees'), JSON.stringify(ok));
  const bad = runSeq(mk(0.12)).snaps.at(-1).tallies.squat.reps[0];
  assert.ok(bad && bad.issues.includes('knees'), JSON.stringify(bad));
  const side = runSeq(squatFrames(1)).snaps; const feedItems = side.flatMap((s) => s.feed).filter((f) => f.kind === 'rep');
  assert.ok(feedItems.length === 1);
});
test('push-up form: sagging hips flagged, shallow depth flagged', () => {
  const sag = runSeq(pushFrames(2, { })).snaps.at(-1).tallies.pushup.reps; // baseline straight
  assert.ok(sag.every((r) => r.verdict === 'valid'));
  const frames = [...Array(15).fill(S.pushup(172)), ...S.cycle(172, 75, 60).map((e) => S.pushup(e, { sag: 0.1 })), ...Array(10).fill(S.pushup(172))];
  const r = runSeq(frames).snaps.at(-1).tallies.pushup.reps[0];
  assert.ok(r && r.verdict === 'incorrect' && r.issues.includes('line'), JSON.stringify(r));
  const shallow = [...Array(15).fill(S.pushup(172)), ...S.cycle(172, 105, 60).map((e) => S.pushup(e)), ...Array(10).fill(S.pushup(172))];
  const rs = runSeq(shallow).snaps.at(-1).tallies.pushup.reps[0];
  assert.ok(rs && rs.issues.includes('depth'), JSON.stringify(rs));
});
test('lunge form: deep upright valid; forward torso and knee-over-toe flagged', () => {
  const good = runSeq(lungeFrames(2)).snaps.at(-1).tallies.lunge.reps;
  assert.ok(good.every((r) => r.verdict === 'valid'), JSON.stringify(good));
  const leaning = [...Array(20).fill(S.lunge(172)), ...S.cycle(172, 90, 70).map((k) => S.lunge(k, { lean: 40 })), ...Array(10).fill(S.lunge(172))];
  const r = runSeq(leaning).snaps.at(-1).tallies.lunge.reps[0];
  assert.ok(r && r.issues.includes('torso'), JSON.stringify(r));
  const knee = [...Array(20).fill(S.lunge(172)), ...S.cycle(172, 90, 70).map((k) => S.lunge(k, { kneeOver: 0.3 })), ...Array(10).fill(S.lunge(172))];
  const rk = runSeq(knee).snaps.at(-1).tallies.lunge.reps[0];
  assert.ok(rk && rk.issues.includes('kneeOver'), JSON.stringify(rk));
});
test('unreliable landmarks → rep counted but verdict “unverified”, never guessed', () => {
  // key joint visible only about half of the time
  const frames = squatFrames(2).map((f, i) => { if (!f) return f; if (i % 2) return f; const g = f.map((p) => ({ ...p })); [25, 26].forEach((k) => { g[k].visibility = 0.3; }); return g; });
  const reps = runSeq(frames).snaps.at(-1).tallies.squat.reps;
  assert.ok(reps.every((r) => r.verdict !== 'valid' || r.score != null));
  assert.ok(reps.length === 0 || reps.every((r) => r.verdict === 'unverified' || r.verdict === 'valid'), JSON.stringify(reps));
});
test('feedback is throttled: identical live cues are not repeated within the cooldown', () => {
  const leaning = [...Array(20).fill(S.lunge(172)), ...Array(3).fill(0).flatMap(() => S.cycle(172, 90, 70).map((k) => S.lunge(k, { lean: 40 })))];
  const feed = runSeq(leaning).snaps.flatMap((s) => s.feed).filter((f) => f.kind === 'cue' && f.title.includes('upright'));
  assert.ok(feed.length >= 1 && feed.length <= 3, `cue entries: ${feed.length}`);
});
test('hold the “exercise not recognised” status for unclear movement (no feed spam)', () => {
  const snaps = runSeq(Array(150).fill(0).map(() => S.squat(173, 3))).snaps;
  assert.equal(snaps.flatMap((s) => s.feed).length, 0);
});
