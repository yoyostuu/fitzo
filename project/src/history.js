// Workout history page: list, per-session detail, progress charts, delete / clear, CSV + JSON export.
// Reads only the metrics saved by the workout page (localStorage). No network, no video.
import './shared.js';
import Chart from 'chart.js/auto';
import { Store } from './modules/data/storage.js';
import { summarizeSession, historyStats, fmtDuration } from './modules/data/analytics.js';
import { EXERCISE_LABELS } from './modules/data/session.js';
import { toCSV, toJSON, exportFilename, download } from './modules/data/exporter.js';

const $ = (id) => document.getElementById(id);
const store = new Store();
const fmtDate = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const pct = (v) => (v == null ? '—' : `${v}%`);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let sessions = [];
let progressChart = null, detailChart = null;
let selectedEx = null;
let openId = null;

// ---- boot ---------------------------------------------------------------------------------------
const recovered = store.recoverInterrupted(); // a workout left open by a closed/crashed tab becomes an "interrupted" entry
if (!store.available) showNotice('Browser storage is unavailable (private mode or blocked), so history cannot be saved or shown.');
else if (recovered) showNotice('A previous workout was interrupted. It was saved below with the status “interrupted”.');
refresh();

function showNotice(text) { const n = $('notice'); n.textContent = text; n.hidden = false; }

function refresh() {
  sessions = store.loadHistory();
  const has = sessions.length > 0;
  $('empty').hidden = has; $('list-card').hidden = !has; $('progress-card').hidden = !has;
  $('btn-export-csv').disabled = !has; $('btn-export-json').disabled = !has; $('btn-clear-all').disabled = !has;
  const { totals, progress } = historyStats(sessions);
  $('stat-sessions').textContent = String(totals.sessions);
  $('stat-reps').textContent = String(totals.total);
  $('stat-reps-detail').textContent = totals.total ? `${totals.valid} good · ${totals.incorrect} flagged · ${totals.unverified} unchecked` : '';
  $('stat-time').textContent = fmtDuration(totals.durationSec);
  $('stat-consistency').textContent = pct(totals.consistencyPct);
  renderList(); renderProgress(progress);
}

// ---- list ----------------------------------------------------------------------------------------
function renderList() {
  const ul = $('session-list'); ul.replaceChildren();
  for (const rec of sessions) {
    const sum = summarizeSession(rec);
    const li = el('li', 'flex flex-wrap items-center justify-between gap-gutter-sm p-gutter-md rounded-DEFAULT bg-surface-container border border-outline-variant');
    const left = el('div', 'flex flex-col gap-1 min-w-0');
    const title = el('span', 'font-label text-label-lg text-primary', fmtDate(rec.startedAt));
    if (rec.status === 'interrupted') title.append(el('span', 'ml-2 px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm', 'interrupted'));
    const exercises = Object.values(sum.byExercise).map((e) => `${e.label} ${e.total}`).join(' · ');
    left.append(title, el('span', 'font-body text-body-sm text-on-surface-variant', `${exercises} · ${sum.setCount} set${sum.setCount === 1 ? '' : 's'} · ${fmtDuration(rec.durationSec)}`));
    const mid = el('span', 'font-mono text-mono-sm text-on-surface-variant tabular-nums', `${sum.total} reps · ${sum.valid} good · ${sum.incorrect} flagged · ${sum.unverified} unchecked · form ${pct(sum.consistencyPct)}`);
    const actions = el('div', 'flex gap-gutter-xs');
    const view = el('button', 'px-3 py-1.5 rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-primary hover:border-accent', 'View'); view.type = 'button';
    view.setAttribute('aria-label', `View session from ${fmtDate(rec.startedAt)}`); view.addEventListener('click', () => openDetail(rec.id));
    const del = el('button', 'px-3 py-1.5 rounded-full bg-error-container text-on-error-container border border-error font-label text-label-sm hover:opacity-90', 'Delete'); del.type = 'button';
    del.setAttribute('aria-label', `Delete session from ${fmtDate(rec.startedAt)}`); del.addEventListener('click', () => askDelete(rec.id));
    actions.append(view, del);
    li.append(left, mid, actions); ul.append(li);
  }
}

// ---- progress chart --------------------------------------------------------------------------------
function renderProgress(progress) {
  const exs = Object.keys(progress);
  const tabs = $('progress-tabs'); tabs.replaceChildren();
  if (!exs.length) { progressChart?.destroy(); progressChart = null; return; }
  if (!selectedEx || !progress[selectedEx]) selectedEx = exs[0];
  for (const ex of exs) {
    const b = el('button', `px-3 py-1.5 rounded-full border font-label text-label-sm ${ex === selectedEx ? 'bg-accent text-on-accent border-accent' : 'bg-surface-container-high text-primary border-outline-variant hover:border-accent'}`, EXERCISE_LABELS[ex]);
    b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(ex === selectedEx));
    b.addEventListener('click', () => { selectedEx = ex; renderProgress(progress); });
    tabs.append(b);
  }
  const pts = progress[selectedEx].points;
  const labels = pts.map((p) => new Date(p.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
  progressChart?.destroy();
  progressChart = new Chart($('progress-chart'), {
    data: {
      labels,
      datasets: [
        { type: 'bar', label: 'Reps', data: pts.map((p) => p.total), backgroundColor: '#B8FF00', borderRadius: 4, maxBarThickness: 56, yAxisID: 'y' },
        { type: 'line', label: 'Form consistency %', data: pts.map((p) => p.consistencyPct), borderColor: '#4AE176', backgroundColor: '#4AE176', spanGaps: false, tension: 0.25, pointRadius: 5, pointHoverRadius: 6, yAxisID: 'y1' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: { duration: 200 },
      plugins: { legend: { labels: { color: '#C2CAAD' } } },
      scales: {
        x: { ticks: { color: '#8C9479' }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: '#8C9479', precision: 0 }, grid: { color: '#2C331E' }, title: { display: true, text: 'Reps', color: '#8C9479' } },
        y1: { position: 'right', min: 0, max: 100, ticks: { color: '#8C9479' }, grid: { display: false }, title: { display: true, text: 'Consistency %', color: '#8C9479' } },
      },
    },
  });
  const scoredPts = pts.filter((p) => p.consistencyPct != null).length;
  $('progress-note').textContent = `${pts.length} session${pts.length === 1 ? '' : 's'} with ${EXERCISE_LABELS[selectedEx].toLowerCase()}s. Consistency is the share of scored reps with good form; sessions where no rep could be scored are left blank${scoredPts < pts.length ? ' (gaps in the line)' : ''}.`;
}

// ---- detail dialog ------------------------------------------------------------------------------------
let lastFocus = null;
function openDetail(id) {
  const rec = sessions.find((s) => s.id === id); if (!rec) return;
  openId = id; lastFocus = document.activeElement;
  const sum = summarizeSession(rec);
  $('detail-status').textContent = rec.status === 'interrupted' ? 'Interrupted session' : 'Completed session';
  $('detail-title').textContent = fmtDate(rec.startedAt);
  const stats = $('detail-stats'); stats.replaceChildren();
  [['Duration', fmtDuration(rec.durationSec)], ['Rest time', fmtDuration(rec.restSec)], ['Sets', sum.setCount], ['Total reps', sum.total], ['Good form', sum.valid], ['Flagged', sum.incorrect], ['Unchecked', sum.unverified], ['Form consistency', pct(sum.consistencyPct)]]
    .forEach(([k, v]) => { const d = el('div', 'p-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant flex flex-col gap-0.5'); d.append(el('span', 'font-label text-label-sm text-on-surface-variant', k), el('span', 'font-mono text-mono-md text-primary tabular-nums', String(v))); stats.append(d); });
  const exs = $('detail-exercises'); exs.replaceChildren();
  Object.values(sum.byExercise).forEach((e) => exs.append(el('span', 'px-3 py-1 rounded-full bg-surface-container-high border border-outline-variant font-label text-label-sm text-primary', `${e.label}: ${e.total} reps in ${e.sets} set${e.sets === 1 ? '' : 's'} · form ${pct(e.consistencyPct)}`)));
  const tb = $('detail-sets'); tb.replaceChildren();
  sum.sets.forEach((st) => {
    const tr = el('tr', 'border-t border-outline-variant');
    [`${st.index}`, st.label, fmtDuration(st.durationSec), st.total, st.valid, st.incorrect, st.unverified, pct(st.consistencyPct)].forEach((v, i) => tr.append(el(i === 0 ? 'th' : 'td', 'py-2 pr-3', String(v))));
    tr.firstChild.setAttribute('scope', 'row'); tb.append(tr);
  });
  detailChart?.destroy();
  detailChart = new Chart($('detail-chart'), {
    type: 'bar',
    data: { labels: sum.sets.map((s) => `Set ${s.index}`), datasets: [
      { label: 'Good form', data: sum.sets.map((s) => s.valid), backgroundColor: '#4AE176', maxBarThickness: 56 },
      { label: 'Flagged', data: sum.sets.map((s) => s.incorrect), backgroundColor: '#FFBA4B' },
      { label: 'Unchecked', data: sum.sets.map((s) => s.unverified), backgroundColor: '#8C9479' },
    ] },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 150 }, plugins: { legend: { labels: { color: '#C2CAAD' } } },
      scales: { x: { stacked: true, ticks: { color: '#8C9479' }, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { color: '#8C9479', precision: 0 }, grid: { color: '#2C331E' } } } },
  });
  $('detail-modal').hidden = false; $('detail-close').focus();
}
function closeDetail() { $('detail-modal').hidden = true; openId = null; detailChart?.destroy(); detailChart = null; lastFocus?.focus?.(); }
$('detail-close').addEventListener('click', closeDetail);
$('detail-modal').addEventListener('click', (e) => { if (e.target === $('detail-modal')) closeDetail(); });
$('detail-csv').addEventListener('click', () => exportSessions(sessions.filter((s) => s.id === openId), 'csv', 'session'));
$('detail-json').addEventListener('click', () => exportSessions(sessions.filter((s) => s.id === openId), 'json', 'session'));
$('detail-delete').addEventListener('click', () => askDelete(openId));

// ---- confirm dialog -----------------------------------------------------------------------------------
let onConfirm = null, confirmReturn = null;
function confirmDialog({ title, text, okLabel }, fn) {
  $('confirm-title').textContent = title; $('confirm-text').textContent = text; $('confirm-ok').textContent = okLabel;
  onConfirm = fn; confirmReturn = document.activeElement; $('confirm-modal').hidden = false; $('confirm-cancel').focus();
}
function closeConfirm() { $('confirm-modal').hidden = true; onConfirm = null; confirmReturn?.focus?.(); }
$('confirm-cancel').addEventListener('click', closeConfirm);
$('confirm-ok').addEventListener('click', () => { const fn = onConfirm; $('confirm-modal').hidden = true; onConfirm = null; fn?.(); });
function askDelete(id) {
  const rec = sessions.find((s) => s.id === id); if (!rec) return;
  confirmDialog({ title: 'Delete this session?', text: `The session from ${fmtDate(rec.startedAt)} will be removed from this browser. This cannot be undone.`, okLabel: 'Delete session' }, () => {
    store.deleteSession(id); if (openId === id) closeDetail(); refresh();
  });
}
$('btn-clear-all').addEventListener('click', () => confirmDialog({
  title: 'Clear all workout history?', text: `All ${sessions.length} saved session${sessions.length === 1 ? '' : 's'} will be permanently removed from this browser. Export first if you want a copy. This cannot be undone.`, okLabel: 'Clear all history',
}, () => { store.clearHistory(); closeDetail(); refresh(); }));

// Keyboard: Esc closes the top dialog; Tab stays inside it
document.addEventListener('keydown', (e) => {
  const top = !$('confirm-modal').hidden ? $('confirm-modal') : !$('detail-modal').hidden ? $('detail-modal') : null;
  if (!top) return;
  if (e.key === 'Escape') { top === $('confirm-modal') ? closeConfirm() : closeDetail(); return; }
  if (e.key === 'Tab') {
    const f = [...top.querySelectorAll('button:not([disabled])')]; if (!f.length) return;
    const first = f[0], last = f.at(-1);
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});

// ---- export ----------------------------------------------------------------------------------------------
function exportSessions(list, kind, label) {
  if (!list.length) { showNotice('There is no workout history to export yet.'); return; }
  if (kind === 'csv') download(exportFilename(label, 'csv'), toCSV(list), 'text/csv');
  else download(exportFilename(label, 'json'), toJSON(list), 'application/json');
}
$('btn-export-csv').addEventListener('click', () => exportSessions(sessions, 'csv', 'history'));
$('btn-export-json').addEventListener('click', () => exportSessions(sessions, 'json', 'history'));
