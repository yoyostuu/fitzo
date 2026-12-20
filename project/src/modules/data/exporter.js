// CSV / JSON export of real stored sessions. CSV is UTF-8 with BOM + CRLF so Excel, Numbers and Google Sheets open it correctly.
import { summarizeSession, repStats } from './analytics.js';
import { EXERCISE_LABELS } from './session.js';

export const CSV_COLUMNS = [
  'session_id', 'session_status', 'session_start_utc', 'session_end_utc', 'session_duration_sec', 'session_rest_sec',
  'set_number', 'exercise', 'set_start_utc', 'set_end_utc', 'set_duration_sec',
  'reps_total', 'reps_good_form', 'reps_needs_work', 'reps_unverified', 'form_consistency_pct', 'avg_rep_score', 'lunge_left_leg_front', 'lunge_right_leg_front',
];

const esc = (v) => {
  if (v == null) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; // spreadsheet formula-injection guard
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per set. Sessions are newest-first as stored. Returns '' for empty input (header only is useless). */
export function toCSV(sessions) {
  if (!sessions.length) return '';
  const lines = [CSV_COLUMNS.join(',')];
  for (const rec of sessions) {
    for (const set of rec.sets) {
      const st = repStats(set.reps);
      lines.push([
        rec.id, rec.status, rec.startedAt, rec.endedAt, rec.durationSec, rec.restSec,
        set.index, EXERCISE_LABELS[set.exercise] ?? set.exercise, set.startedAt, set.endedAt, set.durationSec,
        st.total, st.valid, st.incorrect, st.unverified, st.consistencyPct, st.avgScore, set.exercise === 'lunge' ? st.left : '', set.exercise === 'lunge' ? st.right : '',
      ].map(esc).join(','));
    }
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

/** Full-fidelity JSON including per-rep records and computed summaries. */
export function toJSON(sessions, now = new Date()) {
  if (!sessions.length) return '';
  return JSON.stringify({
    app: 'FITZA', format: 'fitza-workout-export', version: 1, exportedAtUtc: now.toISOString(),
    note: 'Workout metrics only. No video or images are ever stored.',
    sessions: sessions.map((rec) => ({ ...rec, summary: (({ byExercise, sets, ...rest }) => ({ ...rest, byExercise, sets }))(summarizeSession(rec)) })),
  }, null, 2);
}

export const exportFilename = (kind, ext, now = new Date()) => `fitza-${kind}-${now.toISOString().slice(0, 10)}.${ext}`;

/** Browser download helper (Blob + temporary link). No data leaves the device. */
export function download(filename, text, mime) {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
