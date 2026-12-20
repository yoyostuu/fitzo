// DOM rendering for the Session 3 panels. Only touches the DOM when a value actually changed.
import Chart from 'chart.js/auto';
import { EXERCISE_LABELS } from './data/session.js';
import { repStats } from './data/analytics.js';

const $ = (id) => document.getElementById(id);
const fmtDeg = (v) => (v == null ? '—' : `${Math.round(v)}°`);

const BADGE = {
  idle: ['bg-surface-container-high', 'border', 'border-outline-variant', 'text-on-surface-variant'],
  good: ['bg-success-container', 'text-on-success-container'],
  warn: ['bg-warning-container', 'text-on-warning-container'],
};
const BADGE_ALL = [...new Set(Object.values(BADGE).flat())];
const DOT = { true: ['bg-success-container', 'text-on-success-container', 'border-success'], false: ['bg-warning-container', 'text-on-warning-container', 'border-warning'], null: ['bg-surface-container-high', 'text-on-surface-variant', 'border-outline-variant'] };

export class WorkoutUI {
  constructor() {
    this.cache = {};
    this.chart = new Chart($('rep-consistency-chart'), {
      type: 'bar',
      data: { labels: [], datasets: [{ data: [], borderRadius: 4, backgroundColor: (c) => (c.raw >= 80 ? '#B8FF00' : '#FFBA4B') }] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 200 },
        plugins: { legend: { display: false } },
        scales: {
          y: { min: 0, max: 100, ticks: { color: '#8C9479' }, grid: { color: '#2C331E' } },
          x: { ticks: { color: '#8C9479' }, grid: { display: false } },
        },
      },
    });
  }

  /** Set text only when it changed. */
  _text(id, value) {
    if (this.cache[id] === value) return;
    this.cache[id] = value; $(id).textContent = value;
  }

  /** Per-frame update: detected exercise, joint angles. Cheap and change-detected. */
  renderLive(snap) {
    const name = snap.exerciseName;
    this._text('detected-exercise-name', name ?? (snap.status === 'analysing' ? 'Analysing movement…' : 'Exercise not recognised'));
    this._text('detected-confidence', name ? `${Math.round(snap.confidence * 100)}%` : '—');
    snap.rows.forEach((row, i) => {
      this._text(`angle-label-${i + 1}`, row.label);
      this._text(['angle-knee', 'angle-hip', 'angle-torso'][i], fmtDeg(row.value));
    });
  }

  /** Posture badge: good / adjust / waiting. */
  renderPosture(kind, text) {
    const key = kind + text;
    if (this.cache.posture === key) return;
    this.cache.posture = key;
    const el = $('posture-badge');
    el.classList.remove(...BADGE_ALL);
    el.classList.add(...BADGE[kind]);
    $('posture-badge-text').textContent = text;
  }

  /**
   * Rep counters + timeline + chart for the set being shown.
   * @param {{exercise:string|null, exerciseName:string|null, setIndex:number|null, reps:object[]}} v
   */
  renderReps(v) {
    const ex = v.exercise; const reps = v.reps || [];
    const key = `${ex}|${v.setIndex}|${reps.length}`;
    if (this.cache.reps === key) return;
    this.cache.reps = key;
    const good = reps.filter((r) => r.verdict === 'valid').length;
    const bad = reps.filter((r) => r.verdict === 'incorrect').length;
    const unchecked = reps.length - good - bad;
    const checked = good + bad;
    const has = ex && v.setIndex != null;
    $('rep-total').textContent = has ? String(reps.length) : '—';
    $('rep-correct').textContent = has ? String(good) : '—';
    $('rep-incorrect').textContent = has ? String(bad) : '—';
    let label = 'total reps in this set';
    if (has) {
      if (unchecked) label += ` · ${unchecked} unchecked`;
      if (ex === 'lunge') label += ` · left leg forward ${reps.filter((r) => r.side === 'L').length} · right ${reps.filter((r) => r.side === 'R').length}`;
    }
    $('rep-total-label').textContent = label;
    $('set-summary').textContent = has ? `${v.exerciseName.toUpperCase()} · SET ${v.setIndex} · ${checked ? Math.round((good / checked) * 100) + '% FORM' : 'FORM —'}` : 'WAITING';

    const list = $('rep-timeline');
    list.replaceChildren();
    reps.slice(-30).forEach((r) => {
      const li = document.createElement('li');
      li.textContent = r.n;
      const lab = r.verdict === 'valid' ? 'good form' : r.verdict === 'incorrect' ? 'needs work' : 'counted, form not checked';
      li.title = `Rep ${r.n}: ${lab}${r.side ? ` (${r.side === 'L' ? 'left' : 'right'} leg forward)` : ''}`;
      li.setAttribute('aria-label', li.title);
      li.className = `w-9 h-9 flex items-center justify-center rounded-full font-mono text-mono-sm border ${DOT[r.verdict === 'valid' ? true : r.verdict === 'incorrect' ? false : null].join(' ')}`;
      list.append(li);
    });
    $('rep-timeline-empty').hidden = reps.length > 0;

    const scored = reps.filter((r) => r.score != null).slice(-8);
    this.chart.data.labels = scored.map((r) => `R${r.n}`);
    this.chart.data.datasets[0].data = scored.map((r) => r.score);
    this.chart.update();
  }

  /** Sets & Rest card. */
  renderSets({ session, restSec, now }) {
    const cur = session?.current;
    const label = cur ? `SET ${cur.index} · ${EXERCISE_LABELS[cur.exercise].toUpperCase()} · ${cur.reps.length} REPS` : session?.resting ? 'RESTING' : `SET ${session ? session.sets.length + 1 : 1} · WAITING`;
    this._text('set-current-label', label);
    $('btn-finish-set').disabled = !cur;
    const rest = session?.rest;
    const showRest = !!(rest && rest.active);
    $('rest-panel').hidden = !showRest;
    if (showRest) {
      const secs = Math.ceil(rest.remainingMs / 1000);
      this._text('rest-time', `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`);
      $('rest-bar').style.width = `${rest.totalMs ? Math.round((1 - rest.remainingMs / rest.totalMs) * 100) : 100}%`;
      this._text('rest-label', rest.done ? 'Rest complete. Start your next set whenever you are ready.' : rest.paused ? 'Rest paused.' : 'Resting. Reps are not counted until you start the next set.');
      this._text('btn-rest-pause-label', rest.paused ? 'Resume Rest' : 'Pause Rest');
      $('btn-rest-pause').disabled = rest.done;
      this._text('btn-rest-skip-label', rest.done ? 'Start Next Set' : 'Skip Rest · Start Next Set');
    }
    const key = session ? session.sets.map((s) => `${s.index}:${s.reps.length}`).join(',') : '';
    if (this.cache.setsKey !== key) {
      this.cache.setsKey = key;
      const ol = $('set-list'); ol.replaceChildren();
      (session?.sets || []).forEach((s) => {
        const st = repStats(s.reps);
        const li = document.createElement('li');
        li.className = 'flex flex-wrap items-center justify-between gap-gutter-sm px-3 py-2 rounded-DEFAULT bg-surface-container border border-outline-variant font-body text-body-sm';
        li.innerHTML = '<span class="font-label text-label-lg text-primary"></span><span class="font-mono text-mono-sm text-on-surface-variant tabular-nums"></span>';
        li.firstChild.textContent = `Set ${s.index} · ${EXERCISE_LABELS[s.exercise]}`;
        li.lastChild.textContent = `${st.total} reps · ${st.valid} good · ${st.incorrect} flagged · ${st.unverified} unchecked · ${st.consistencyPct == null ? 'form —' : st.consistencyPct + '% form'}`;
        ol.append(li);
      });
      $('set-list-empty').hidden = (session?.sets.length || 0) > 0 || !!cur;
    }
    void restSec; void now;
  }

  /** Append feedback entries (newest first, max 4). */
  pushFeed(entries) {
    if (!entries.length) return;
    $('feedback-placeholder')?.remove();
    const log = $('feedback-log');
    for (const e of entries) {
      const li = document.createElement('li');
      li.className = 'flex items-start gap-gutter-sm p-3 rounded-DEFAULT bg-surface-container border border-outline-variant';
      const icon = e.ok === true ? ['check_circle', 'text-success'] : e.ok === false ? ['warning', 'text-warning'] : ['info', 'text-outline'];
      li.innerHTML = `
        <span class="material-symbols-outlined ${icon[1]} text-title-md shrink-0 mt-0.5" aria-hidden="true">${icon[0]}</span>
        <div class="flex flex-col">
          <span class="font-label text-label-lg text-primary"></span>
          <span class="font-body text-body-sm text-on-surface-variant"></span>
        </div>`;
      li.querySelector('.text-primary').textContent = e.title;
      li.querySelector('.text-on-surface-variant').textContent = e.detail;
      log.prepend(li);
    }
    while (log.children.length > 4) log.lastElementChild.remove();
  }

  /** Back to the empty state (new session). */
  reset() {
    this.cache = {};
    const log = $('feedback-log');
    log.replaceChildren();
    const li = document.createElement('li');
    li.id = 'feedback-placeholder';
    li.className = 'flex items-start gap-gutter-sm p-3 rounded-DEFAULT bg-surface-container border border-outline-variant';
    li.innerHTML = `<span class="material-symbols-outlined text-outline text-title-md shrink-0 mt-0.5" aria-hidden="true">info</span>
      <div class="flex flex-col"><span class="font-label text-label-lg text-primary">Waiting for your first rep</span>
      <span class="font-body text-body-sm text-on-surface-variant">FITZA recognises squats, push-ups and lunges automatically. Stand side-on or at about 45° to the camera with your whole body in view. Feedback is guidance only, not medical advice.</span></div>`;
    log.append(li);
    this.renderPosture('idle', 'Waiting');
    this.renderLive({ exerciseName: null, status: 'not-recognised', confidence: 0, rows: [{ label: 'Knee Flexion', value: null }, { label: 'Hip Angle', value: null }, { label: 'Torso Lean', value: null }] });
    this.renderReps({ exercise: null, exerciseName: null, setIndex: null, reps: [] });
    this.renderSets({ session: null });
  }
}
