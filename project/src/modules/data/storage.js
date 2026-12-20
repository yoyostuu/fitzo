// localStorage persistence. Stores ONLY workout metrics/summaries and small settings — never video or frames.
// All access is guarded: private mode, disabled storage or a full quota must never break the app.
export const KEYS = { history: 'fitza.history.v1', draft: 'fitza.draft.v1', settings: 'fitza.settings.v1', thresholds: 'fitza.thresholds.v1' };
export const MAX_SESSIONS = 500;

const VERDICTS = ['valid', 'incorrect', 'unverified'];
const EX = ['squat', 'pushup', 'lunge'];
const isIso = (s) => typeof s === 'string' && !Number.isNaN(Date.parse(s));

/** Structural validation: malformed/foreign records are dropped, never trusted. */
export function validateSession(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !isIso(r.startedAt) || !isIso(r.endedAt)) return null;
  if (!Array.isArray(r.sets) || !r.sets.length) return null;
  const sets = [];
  for (const s of r.sets) {
    if (!s || !EX.includes(s.exercise) || !Array.isArray(s.reps) || !isIso(s.startedAt)) return null;
    const reps = s.reps.filter((x) => x && VERDICTS.includes(x.verdict)).map((x, i) => ({
      n: Number.isFinite(x.n) ? x.n : i + 1, verdict: x.verdict, score: Number.isFinite(x.score) ? x.score : null,
      side: x.side === 'L' || x.side === 'R' ? x.side : null, minAngle: Number.isFinite(x.minAngle) ? x.minAngle : null,
      issues: Array.isArray(x.issues) ? x.issues.filter((i) => typeof i === 'string').slice(0, 6) : [],
    }));
    if (!reps.length) continue;
    sets.push({ index: Number.isFinite(s.index) ? s.index : sets.length + 1, exercise: s.exercise, startedAt: s.startedAt, endedAt: isIso(s.endedAt) ? s.endedAt : r.endedAt, durationSec: Number.isFinite(s.durationSec) ? s.durationSec : 0, reps });
  }
  if (!sets.length) return null;
  return { v: 1, id: r.id, status: r.status === 'interrupted' ? 'interrupted' : 'completed', startedAt: r.startedAt, endedAt: r.endedAt, durationSec: Number.isFinite(r.durationSec) ? r.durationSec : 0, restSec: Number.isFinite(r.restSec) ? r.restSec : 0, sets };
}

export class Store {
  /** @param {Storage} [backend] defaults to window.localStorage (injectable for tests) */
  constructor(backend) {
    try { this.ls = backend ?? (typeof localStorage !== 'undefined' ? localStorage : null); } catch { this.ls = null; }
    this.lastError = null;
  }
  get available() { return !!this.ls; }

  _read(key, fallback) {
    try { const raw = this.ls?.getItem(key); return raw == null ? fallback : JSON.parse(raw); } catch { return fallback; }
  }
  _write(key, value) {
    try { this.ls.setItem(key, JSON.stringify(value)); this.lastError = null; return true; } catch (e) { this.lastError = e; return false; }
  }

  // ---- history ----
  loadHistory() {
    const raw = this._read(KEYS.history, []);
    if (!Array.isArray(raw)) return [];
    const seen = new Set(); const out = [];
    for (const r of raw) { const v = validateSession(r); if (v && !seen.has(v.id)) { seen.add(v.id); out.push(v); } }
    return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt)); // newest first
  }
  /** Insert or replace by id: saving the same session twice can never create a duplicate. */
  saveSession(rec) {
    const v = validateSession(rec); if (!v) return false;
    const list = this.loadHistory().filter((s) => s.id !== v.id);
    list.push(v); list.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return this._write(KEYS.history, list.slice(0, MAX_SESSIONS));
  }
  deleteSession(id) {
    const list = this.loadHistory(); const next = list.filter((s) => s.id !== id);
    if (next.length === list.length) return false;
    return this._write(KEYS.history, next);
  }
  clearHistory() { try { this.ls?.removeItem(KEYS.history); return true; } catch { return false; } }

  // ---- draft (in-progress workout, for refresh/crash recovery) ----
  saveDraft(rec) { return this._write(KEYS.draft, rec); }
  loadDraft() { return this._read(KEYS.draft, null); }
  clearDraft() { try { this.ls?.removeItem(KEYS.draft); } catch { /* ignore */ } }
  /**
   * If a draft from an interrupted workout exists, move it into history (status "interrupted") when it has reps,
   * and always clear it. Returns the saved record or null.
   */
  recoverInterrupted() {
    const d = this.loadDraft(); if (!d) return null;
    this.clearDraft();
    const v = validateSession({ ...d, status: 'interrupted' });
    if (!v) return null;
    return this.saveSession(v) ? v : null;
  }

  // ---- settings / thresholds ----
  loadSettings() { const s = this._read(KEYS.settings, {}); return s && typeof s === 'object' ? s : {}; }
  saveSettings(patch) { return this._write(KEYS.settings, { ...this.loadSettings(), ...patch }); }
  loadThresholdOverrides() { const t = this._read(KEYS.thresholds, null); return t && typeof t === 'object' ? t : null; }
}
