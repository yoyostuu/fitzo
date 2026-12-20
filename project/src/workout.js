// FITZA live workout page — webcam (S2), exercise recognition / angles / reps / form feedback (S3),
// workout sessions with sets, rest timer, saved history and camera selection (S4).
// One camera, one MediaPipe loop: results from detect() feed the overlay, the framing checks and the
// WorkoutAnalyzer; counted reps are recorded into a WorkoutSession (pure logic) that is saved locally.
import './shared.js';
import { CameraController, describeCameraError, listCameras } from './modules/camera.js';
import { PoseEngine } from './modules/pose.js';
import { PoseOverlay } from './modules/overlay.js';
import { FramingTracker } from './modules/framing.js';
import { WorkoutAnalyzer, EXERCISE_NAMES } from './modules/analysis/analyzer.js';
import { WorkoutUI } from './modules/workoutUI.js';
import { WorkoutSession, clampRest, DEFAULT_REST_SEC, EXERCISE_LABELS } from './modules/data/session.js';
import { Store } from './modules/data/storage.js';
import { summarizeSession, fmtDuration } from './modules/data/analytics.js';
import { applyOverrides } from './modules/analysis/config.js';

const $ = (id) => document.getElementById(id);
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

const video = $('webcam-video');
const camera = new CameraController(video, { onEnded: () => handleCameraEnded() });
const engine = new PoseEngine();
const overlay = new PoseOverlay($('pose-canvas'), video);
const framing = new FramingTracker();
const analyzer = new WorkoutAnalyzer();
const ui = new WorkoutUI();
const store = new Store();
const settings = { restSeconds: DEFAULT_REST_SEC, cameraId: null, ...store.loadSettings() };
let session = null; // current WorkoutSession (null until the camera first starts / after End Session)

// Optional advanced threshold overrides (localStorage "fitza.thresholds.v1"); invalid keys are ignored.
const overrides = store.loadThresholdOverrides();
if (overrides) { const r = applyOverrides(overrides); if (r.rejected.length) console.warn('[fitza] ignored threshold overrides:', r.rejected); }

// phase: idle | starting | running | paused | error | ended
const state = { phase: 'idle', seconds: 0, startToken: 0, frameHandle: null, lastFrameAt: 0, lastTs: 0, errorStreak: 0 };
const perf = { samples: [], frames: 0, windowStart: performance.now() };

// ---- UI helpers -----------------------------------------------------------------------------
function syncControls() {
  const active = !!session || ['starting', 'running', 'paused', 'error'].includes(state.phase);
  const b = $('btn-end-session'); b.disabled = !active; b.classList.toggle('opacity-50', !active);
}

function setStatus(text, tone) {
  syncControls();
  $('session-status-text').textContent = text;
  const dot = $('session-status-dot');
  dot.className = `w-2 h-2 rounded-full ${tone === 'live' ? 'bg-accent' : tone === 'warn' ? 'bg-warning' : 'bg-outline'}`;
}

function setHeaderButton({ icon, label, disabled = false }) {
  $('btn-start-pause-icon').textContent = icon;
  $('btn-start-pause-label').textContent = label;
  $('btn-start-pause').disabled = disabled;
  $('btn-start-pause').classList.toggle('opacity-60', disabled);
}

function showPanel({ icon, title, message, action = null, busy = false }) {
  $('camera-state').hidden = false;
  $('camera-state-icon').textContent = icon;
  $('camera-state-icon').classList.toggle('animate-pulse', busy);
  $('camera-state-title').textContent = title;
  $('camera-state-message').textContent = message;
  const btn = $('btn-camera-action');
  btn.hidden = !action;
  if (action) $('btn-camera-action-label').textContent = action;
}
const hidePanel = () => { $('camera-state').hidden = true; };

let cueKey = '';
function setCue(status) {
  const pill = $('camera-cue-pill');
  const key = status ? `${status.ok}|${status.icon}|${status.text}` : '';
  if (key === cueKey) return;
  cueKey = key;
  if (!status) { pill.hidden = true; return; }
  pill.hidden = false;
  pill.className = pill.className
    .replace(/\b(bg-(success|warning|surface-container-high)(-container)?|text-on-(success|warning)-container|text-on-surface)\b/g, '').replace(/\s+/g, ' ');
  pill.classList.add(...(status.ok
    ? ['bg-success-container', 'text-on-success-container']
    : ['bg-warning-container', 'text-on-warning-container']));
  $('camera-cue-icon').textContent = status.icon;
  $('camera-cue-text').textContent = status.text;
}

function setSourceText() {
  const { width, height } = camera.size;
  $('camera-source-text').textContent = camera.active && width
    ? `WEBCAM · ${width}×${height} · LOCAL MEDIAPIPE${engine.delegate ? ' · ' + engine.delegate : ''}`
    : 'CAMERA OFF';
}

function resetPerf() { perf.samples.length = 0; perf.frames = 0; perf.windowStart = performance.now(); }
function renderPerf() {
  const el = $('inference-stat');
  const base = 'MediaPipe Pose Landmarker (lite) · runs locally';
  if (state.phase !== 'running' || !perf.samples.length) { el.textContent = base; return; }
  const avg = perf.samples.reduce((a, b) => a + b, 0) / perf.samples.length;
  const fps = perf.frames / ((performance.now() - perf.windowStart) / 1000);
  el.textContent = `${base} · ${avg.toFixed(1)} ms/frame · ${fps.toFixed(0)} fps`;
  if (perf.frames > 60) { perf.frames = 0; perf.windowStart = performance.now(); }
}
setInterval(renderPerf, 500);

// ---- Analysis → UI (Session 3) ---------------------------------------------------------------
const form = { lastVerdict: null, lastExercise: null, shown: null, lastUiAt: 0 };

function applyAnalysis(snap, framingStatus, now) {
  if (snap.exercise !== form.lastExercise) { form.lastExercise = snap.exercise; form.lastVerdict = null; }
  const entries = [];
  for (const f of snap.feed) {
    if (f.kind === 'rep') {
      const res = session?.recordRep(f.exercise, f.rep, Date.now());
      if (!res?.recorded) continue;
      const n = session.current.reps.length; // number within the set
      if (res.closedSet) entries.push({ kind: 'set', ok: null, title: `Set ${res.closedSet.index} finished`, detail: `${res.closedSet.reps.length} ${EXERCISE_LABELS[res.closedSet.exercise]} reps. Exercise changed, so a new set started.` });
      entries.push({ ...f, title: f.title.replace(`Rep ${f.rep.n}`, `Rep ${n}`), detail: f.detail.replace(`Rep ${f.rep.n}`, `Rep ${n}`) });
      form.lastVerdict = f.ok;
      draftDirty = true;
    } else entries.push(f);
  }
  if (entries.length) ui.pushFeed(entries);

  // Rep / set panels follow the open set (or the most recent set while resting)
  const set = session ? (session.current ?? session.sets.at(-1) ?? null) : null;
  ui.renderReps(set
    ? { exercise: set.exercise, exerciseName: EXERCISE_LABELS[set.exercise], setIndex: set.index, reps: set.reps }
    : { exercise: null, exerciseName: null, setIndex: null, reps: [] });
  ui.renderSets({ session });
  if (now - form.lastUiAt >= 100) { form.lastUiAt = now; ui.renderLive(snap); } // keep DOM writes ≤10 Hz

  // Posture badge
  if (session?.resting) ui.renderPosture('idle', 'Resting');
  else if (snap.cue || form.lastVerdict === false) ui.renderPosture('warn', 'Adjust form');
  else if (form.lastVerdict === true) ui.renderPosture('good', 'Good form');
  else ui.renderPosture('idle', snap.exercise ? 'Tracking' : 'Waiting');

  // On-camera pill: positioning problems first, then rest, live form cue, then status
  if (!framingStatus.ok) setCue(framingStatus);
  else if (session?.resting) setCue({ ok: true, icon: 'self_improvement', text: 'Resting. Reps are not counted' });
  else if (snap.cue) setCue({ ok: false, icon: 'warning', text: snap.cue.text });
  else if (snap.exercise) setCue({ ok: true, icon: 'check_circle', text: `Tracking ${EXERCISE_NAMES[snap.exercise].toLowerCase()}` });
  else setCue({ ok: true, icon: 'accessibility_new', text: snap.status === 'analysing' ? 'Analysing your movement…' : 'Full body in view — start your exercise' });
}

function resetAnalysisView() { analyzer.resetAll(); ui.reset(); form.lastVerdict = null; form.lastExercise = null; form.shown = null; }

// ---- Draft autosave (interrupted-workout recovery) -----------------------------------------------
let draftDirty = false;
function saveDraft() {
  if (session && !session.ended && session.totalReps > 0) { store.saveDraft(session.toRecord('interrupted', state.seconds)); draftDirty = false; }
}
setInterval(() => { if (draftDirty) saveDraft(); }, 3000);

// ---- Pose loop ------------------------------------------------------------------------------
const MIN_FRAME_GAP_MS = 30; // cap inference at ~30 fps even on 60 fps cameras
let busy = false;

function scheduleFrame() {
  if (state.phase !== 'running') return;
  if ('requestVideoFrameCallback' in video) state.frameHandle = video.requestVideoFrameCallback(onFrame);
  else state.frameHandle = requestAnimationFrame(onFrame);
}

function cancelFrame() {
  if (state.frameHandle == null) return;
  if ('cancelVideoFrameCallback' in video) video.cancelVideoFrameCallback(state.frameHandle);
  cancelAnimationFrame(state.frameHandle);
  state.frameHandle = null;
}

function onFrame() {
  state.frameHandle = null;
  if (state.phase !== 'running') return;
  const now = performance.now();
  const fresh = video.readyState >= 2 && video.videoWidth > 0;
  if (!busy && fresh && now - state.lastFrameAt >= MIN_FRAME_GAP_MS) {
    busy = true;
    try {
      state.lastFrameAt = now;
      const ts = Math.max(Math.round(now), state.lastTs + 1); // timestamps must strictly increase
      state.lastTs = ts;
      const t0 = performance.now();
      const landmarks = engine.detect(video, ts);
      perf.samples.push(performance.now() - t0);
      if (perf.samples.length > 30) perf.samples.shift();
      perf.frames++;
      analyzer.countingEnabled = !session || session.counting;
      const snap = analyzer.update(landmarks, { w: video.videoWidth, h: video.videoHeight }, ts);
      overlay.draw(landmarks, snap.annotations);
      const { status } = framing.update(landmarks);
      applyAnalysis(snap, status, now);
      state.errorStreak = 0;
    } catch (err) {
      console.error('[pose] inference failed', err);
      if (++state.errorStreak >= 5) { busy = false; failWith({ code: 'inference', title: 'Pose detection stopped', message: 'Pose detection failed repeatedly. Press Try again to restart it.', retryable: true }); return; }
    } finally { busy = false; }
  }
  scheduleFrame();
}

// ---- Camera selection & mirroring -------------------------------------------------------------------
/** Webcams/front cameras are shown mirrored; a rear ('environment') camera must not be. */
function applyMirror() {
  const mirrored = camera.facing !== 'environment';
  video.classList.toggle('-scale-x-100', mirrored);
  $('pose-canvas').classList.toggle('-scale-x-100', mirrored);
  overlay.mirrored = mirrored; framing.mirrored = mirrored;
}

async function refreshCameras() {
  const cams = await listCameras();
  const sel = $('camera-select');
  $('camera-select-wrap').hidden = cams.length < 2;
  sel.replaceChildren(...cams.map((c) => Object.assign(document.createElement('option'), { value: c.id, textContent: c.label })));
  const active = camera.deviceId || settings.cameraId;
  if (active && cams.some((c) => c.id === active)) sel.value = active;
}
navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (camera.active) refreshCameras(); });

let switching = false;
$('camera-select').addEventListener('change', async (e) => {
  settings.cameraId = e.target.value; store.saveSettings({ cameraId: settings.cameraId });
  if (switching || (state.phase !== 'running' && state.phase !== 'paused')) return;
  switching = true;
  const wasPaused = state.phase === 'paused';
  try {
    cancelFrame(); camera.stop(); overlay.clear(); framing.reset(); analyzer.pause();
    await camera.start({ deviceId: settings.cameraId });
    applyMirror(); setSourceText(); resetPerf();
    if (wasPaused) camera.pause(); else scheduleFrame();
    refreshCameras();
  } catch (err) { failWith(describeCameraError(err)); } finally { switching = false; }
});

// ---- Session lifecycle -----------------------------------------------------------------------
function releaseCamera() {
  cancelFrame();
  analyzer.pause(); // drop in-progress reps; counted reps are kept
  camera.stop();
  overlay.clear();
  framing.reset();
  $('pause-overlay').hidden = true;
  video.hidden = true;
  setCue(null);
  setSourceText();
  resetPerf();
  renderPerf();
}

function failWith({ title, message, retryable }) {
  state.startToken++; // invalidate any in-flight start
  releaseCamera();
  state.phase = 'error';
  setStatus('Camera Error', 'warn');
  setHeaderButton({ icon: 'videocam', label: 'Start Camera' });
  showPanel({ icon: 'videocam_off', title, message, action: retryable ? 'Try again' : null });
}

function handleCameraEnded() {
  if (state.phase === 'running' || state.phase === 'paused') failWith(describeCameraError({ name: 'DISCONNECTED' }));
}

async function startSession() {
  if (state.phase === 'starting' || state.phase === 'running' || state.phase === 'paused') return;
  if (state.phase === 'ended') { state.seconds = 0; $('workout-timer').textContent = fmt(0); resetAnalysisView(); }
  if (!session) session = new WorkoutSession({ now: Date.now(), restSec: settings.restSeconds });
  const token = ++state.startToken;
  state.phase = 'starting';
  state.errorStreak = 0;
  setStatus('Starting…', 'idle');
  setHeaderButton({ icon: 'hourglass_top', label: 'Starting…', disabled: true });
  showPanel({ icon: 'videocam', title: 'Starting camera…', busy: true,
    message: 'Allow camera access when your browser asks. The pose model loads in the background.' });

  try {
    // Camera first so the permission prompt appears immediately; the model loads in parallel.
    const modelLoad = engine.load();
    modelLoad.catch(() => {}); // surfaced below; avoids an unhandled rejection if the camera fails first
    await camera.start({ deviceId: settings.cameraId || undefined });
    if (token !== state.startToken) { camera.stop(); return; }
    showPanel({ icon: 'neurology', title: 'Loading pose model…', busy: true, message: 'Preparing local pose detection. This only takes a moment.' });
    try { await modelLoad; } catch (e) {
      console.error('[pose] model failed to load', e);
      if (token !== state.startToken) return;
      return failWith({ title: 'Couldn’t load the pose model',
        message: 'The local pose model or its WebAssembly runtime failed to load. Check that public/models and public/mediapipe/wasm are present (run npm install) and try again.', retryable: true });
    }
    if (token !== state.startToken) { camera.stop(); return; }
  } catch (err) {
    if (token !== state.startToken) return;
    console.warn('[camera] start failed', err);
    return failWith(describeCameraError(err));
  }

  state.phase = 'running';
  video.hidden = false;
  applyMirror();
  refreshCameras();
  hidePanel();
  overlay.resize();
  framing.reset();
  resetPerf();
  setSourceText();
  setStatus('Live Pose Tracking', 'live');
  setHeaderButton({ icon: 'pause', label: 'Pause' });
  setCue({ ok: false, icon: 'person_search', text: 'Looking for you — step into the frame' });
  scheduleFrame();
}

async function pauseSession() {
  if (state.phase !== 'running') return;
  state.phase = 'paused';
  cancelFrame();
  analyzer.pause();
  camera.pause(); // freeze the frame; the stream stays open so Resume is instant
  overlay.clear();
  setCue(null);
  $('pause-overlay').hidden = false;
  setStatus('Session Paused', 'idle');
  setHeaderButton({ icon: 'play_arrow', label: 'Resume' });
}

async function resumeSession() {
  if (state.phase !== 'paused') return;
  try { await camera.resume(); } catch (err) { return failWith(describeCameraError(err)); }
  if (state.phase !== 'paused') return;
  state.phase = 'running';
  $('pause-overlay').hidden = true;
  framing.reset();
  analyzer.pause();
  resetPerf();
  setStatus('Live Pose Tracking', 'live');
  setHeaderButton({ icon: 'pause', label: 'Pause' });
  setCue({ ok: false, icon: 'person_search', text: 'Looking for you — step into the frame' });
  scheduleFrame();
}

function endSession() {
  const wasActive = state.phase === 'running' || state.phase === 'paused' || state.phase === 'starting' || state.phase === 'error';
  state.startToken++; // abort any pending start
  releaseCamera();
  state.phase = 'ended';
  setStatus('Session Ended', 'idle');
  setHeaderButton({ icon: 'videocam', label: 'Start Camera' });
  showPanel({ icon: 'videocam_off', title: 'Session ended — camera is off', message: 'Your camera has been released. Press Start Camera to begin a new session.', action: 'Start Camera' });
  if (!session && !wasActive) return;
  const record = session ? session.end(Date.now(), { activeSec: state.seconds }) : null;
  let saved = null;
  if (record) { saved = store.saveSession(record); }
  store.clearDraft();            // the draft is replaced by the finished record: no duplicates on next load
  session = null; draftDirty = false; syncControls();
  ui.renderSets({ session: null });
  renderSummary(record, saved);
  modal.hidden = false; $('btn-resume-session').focus();
}

function renderSummary(record, saved) {
  const sum = record ? summarizeSession(record) : null;
  $('summary-time').textContent = fmt(state.seconds);
  $('summary-correct').textContent = sum ? String(sum.valid) : '0';
  $('summary-incorrect').textContent = sum ? String(sum.incorrect) : '0';
  $('summary-total').textContent = sum ? String(sum.total) : '0';
  $('summary-unverified').textContent = sum ? String(sum.unverified) : '0';
  $('summary-consistency').textContent = sum?.consistencyPct == null ? '—' : `${sum.consistencyPct}%`;
  const ul = $('summary-sets'); ul.replaceChildren();
  (sum?.sets || []).forEach((st) => {
    const li = document.createElement('li');
    li.className = 'flex flex-wrap items-center justify-between gap-gutter-sm px-3 py-2 rounded-DEFAULT bg-surface-container-low border border-outline-variant font-body text-body-sm';
    li.innerHTML = '<span class="font-label text-label-lg text-primary"></span><span class="font-mono text-mono-sm text-on-surface-variant tabular-nums"></span>';
    li.firstChild.textContent = `Set ${st.index} · ${st.label}`;
    li.lastChild.textContent = `${st.total} reps · ${st.valid} good · ${st.incorrect} flagged · ${st.unverified} unchecked`;
    ul.append(li);
  });
  const note = $('summary-note');
  if (!sum) note.textContent = 'No reps were counted, so nothing was saved. Camera stopped.';
  else if (!saved) note.textContent = 'This session could not be saved: browser storage is disabled or full. Its totals above are not stored anywhere.';
  else note.textContent = `Saved to History (${fmtDuration(record.restSec)} resting). Consistency counts only reps FITZA could score; unchecked reps are counted but not rated. Form checks are guidance, not medical advice.`;
}

// ---- Controls -----------------------------------------------------------------------------------
$('btn-start-pause').addEventListener('click', () => {
  if (state.phase === 'running') pauseSession();
  else if (state.phase === 'paused') resumeSession();
  else startSession();
});
$('btn-camera-action').addEventListener('click', startSession);
$('btn-end-session').addEventListener('click', endSession);

$('btn-toggle-skeleton').addEventListener('click', (e) => {
  overlay.visible = !overlay.visible;
  if (!overlay.visible) overlay.clear();
  e.currentTarget.querySelector('.material-symbols-outlined').textContent = overlay.visible ? 'visibility' : 'visibility_off';
  e.currentTarget.querySelector('span:last-child').textContent = `Skeleton Overlay: ${overlay.visible ? 'On' : 'Off'}`;
});

// ---- Sets & rest -----------------------------------------------------------------------------------
const restSelect = $('rest-select');
function fillRestOptions() {
  const base = [15, 30, 45, 60, 90, 120, 180, 300];
  const cur = clampRest(settings.restSeconds);
  const opts = base.includes(cur) ? base : [...base, cur].sort((a, b) => a - b);
  restSelect.replaceChildren(...opts.map((v) => Object.assign(document.createElement('option'), { value: v, textContent: v >= 60 && v % 60 === 0 ? `${v / 60} min` : `${v} s`, selected: v === cur })));
}
fillRestOptions();
restSelect.addEventListener('change', () => {
  settings.restSeconds = clampRest(restSelect.value); store.saveSettings({ restSeconds: settings.restSeconds });
  if (session) session.restSecDefault = settings.restSeconds;
});
$('btn-finish-set').addEventListener('click', () => {
  if (!session) return;
  const closed = session.finishSet(Date.now(), settings.restSeconds);
  if (closed) {
    ui.pushFeed([{ kind: 'set', ok: null, title: `Set ${closed.index} finished`, detail: `${closed.reps.length} ${EXERCISE_LABELS[closed.exercise]} reps. Rest started: reps are not counted until you skip or finish resting.` }]);
    analyzer.pause(); draftDirty = true; saveDraft();
  }
  ui.renderSets({ session });
});
$('btn-rest-pause').addEventListener('click', () => { if (!session) return; session.rest.paused ? session.resumeRest() : session.pauseRest(); ui.renderSets({ session }); });
$('btn-rest-skip').addEventListener('click', () => { session?.skipRest(); analyzer.pause(); ui.renderSets({ session }); });
// Rest countdown advances only while the camera session is running (not while paused/ended)
let lastTick = performance.now();
setInterval(() => {
  const now = performance.now(); const dt = now - lastTick; lastTick = now;
  if (!session || state.phase !== 'running') return;
  if (session.tick(dt)) ui.pushFeed([{ kind: 'set', ok: true, title: 'Rest complete', detail: 'Start your next set whenever you are ready.' }]);
  if (session.rest.active) ui.renderSets({ session });
}, 250);

// ---- Recovery of an interrupted workout (page closed/refreshed/crashed mid-session) -------------------
const recovered = store.recoverInterrupted();
if (recovered) {
  const reps = recovered.sets.reduce((n, x) => n + x.reps.length, 0);
  $('recovery-text').textContent = `Your previous workout was interrupted. ${reps} rep${reps === 1 ? '' : 's'} in ${recovered.sets.length} set${recovered.sets.length === 1 ? '' : 's'} were saved to History as “interrupted”.`;
  $('recovery-banner').hidden = false;
}
$('btn-dismiss-recovery').addEventListener('click', () => { $('recovery-banner').hidden = true; });

// End-session summary modal
const modal = $('end-session-modal');
const closeModal = () => { modal.hidden = true; };
$('btn-resume-session').addEventListener('click', () => { closeModal(); startSession(); });
document.addEventListener('keydown', (e) => {
  if (modal.hidden) return;
  if (e.key === 'Escape') { closeModal(); $('btn-start-pause').focus(); return; }
  if (e.key === 'Tab') { // keep keyboard focus inside the dialog
    const f = [...modal.querySelectorAll('a[href], button:not([disabled])')];
    if (!f.length) return;
    const first = f[0], last = f.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

// Session timer: counts only while the camera is live and not paused
setInterval(() => {
  if (state.phase !== 'running') return;
  state.seconds += 1;
  $('workout-timer').textContent = fmt(state.seconds);
}, 1000);

// ---- Cleanup: always release the camera when leaving the page -------------------------------------
function teardown() {
  saveDraft(); // an unfinished workout is kept as a draft and recovered (as “interrupted”) next time
  state.startToken++;
  cancelFrame();
  camera.stop();
  engine.close();
  overlay.destroy();
}
window.addEventListener('pagehide', teardown);
window.addEventListener('beforeunload', () => camera.stop());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveDraft(); });
if (import.meta.hot) import.meta.hot.dispose(teardown);

ui.reset();
setStatus('Camera Off', 'idle');
setHeaderButton({ icon: 'videocam', label: 'Start Camera' });
