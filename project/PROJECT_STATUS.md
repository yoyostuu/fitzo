# FITZA – Final Project Status (Sessions 1–4)

FITZA is a static, browser-only AI fitness coach: webcam → local MediaPipe Pose Landmarker → exercise recognition (squat / push-up / lunge), joint angles, rep counting, rule-based form feedback, sets with a rest timer, and a local workout history with export. No backend, no paid services, no uploaded video.

## What was built, by session
- **Session 1** – Vite + Tailwind site from the Google Stitch export (landing page, Live Studio layout). Original export kept unchanged in `../stitch_fitza_ai_fitness_coach/`.
- **Session 2** – Real webcam (`getUserMedia`, permission only on user action, full error handling, camera released on end/leave), MediaPipe Pose Landmarker (local WASM + local model), skeleton overlay, positioning feedback, efficient single inference loop.
- **Session 3** – Automatic exercise recognition, joint angles, per-exercise rep state machines, explainable form rules, live UI panels.
- **Session 4 (this session)** – Sessions/sets/rest, analytics + history page, CSV/JSON export, interrupted-workout recovery, camera selector, configurable thresholds, accessibility/responsive/offline polish, free static deployment config, README, expanded tests.

## Session 4 features
**Workout management** (`src/modules/data/session.js`, pure logic): a session holds sets; a set = consecutive reps of one exercise and is opened lazily by the first counted rep (no empty sets). *Finish Set* closes it and starts a rest timer (10 s–10 min, default 60 s, saved as a setting); rest can be paused, resumed, skipped; reps made while resting are not recorded; changing exercise closes the set automatically; each rep keeps its verdict (`valid` / `incorrect` / `unverified`), score, minimum angle, issues and lunge front-leg side. Ending twice returns the same record; sessions with no reps are never saved; the record id makes saving idempotent (upsert) so restarts/ends cannot create duplicates.
**Analytics** (`analytics.js`): totals, per-exercise and per-set breakdown; correct / incorrect / **unverified tracked separately**; *form consistency % = good-form reps ÷ scored reps (valid+incorrect)* – unverified reps are excluded and a session with no scored reps shows “—”; per-exercise progress over sessions.
**History page** (`history.html`, `src/history.js`): totals, exercise-progress chart (reps + consistency, Chart.js), session list, per-session dialog (stats, set table, stacked set chart, per-session export/delete), delete with confirmation, “Clear all” with confirmation, empty/unavailable-storage states, privacy note.
**Export** (`exporter.js`): CSV (one row per set, 19 clearly named columns, UTC ISO timestamps, UTF-8 BOM + CRLF for Excel/Numbers/Sheets, quote escaping, formula-injection guard) and JSON (full rep records + computed summaries). Empty history → buttons disabled / nothing exported.
**Persistence** (`storage.js`): `localStorage` only, guarded against disabled/full storage and corrupt data; every loaded record is structurally validated and unknown fields (e.g. anything video-like) are dropped. Draft autosave (every few seconds after a rep, on page hide/leave); `recoverInterrupted()` on the workout and history pages moves a leftover draft into history as status *interrupted* once.
**Camera**: selector (shown when ≥ 2 cameras; choice remembered; unknown id falls back to any camera), mirror handled for rear (`environment`) cameras, camera-lost mid-session keeps the session open (draft kept) with a retry.
**Calibration/configurability**: thresholds documented in `config.js`; validated runtime overrides via `localStorage['fitza.thresholds.v1']`; no accuracy claims.
**Polish**: Google Fonts/Material Symbols replaced by self-hosted `@fontsource` packages (icons hidden until the font is ready, never raw ligature text); landing hero uses a local SVG illustration instead of a remote image; unsupported marketing claims removed (“zero latency”, “60 FPS”, “OpenCV.js”, “14 ms”, 98 % sample); example cards labelled illustrative; privacy section (landing, Live Studio, History); skip links, focus-visible outlines, labelled icon buttons, dialog roles + focus trap + Esc, table semantics, `aria-live` status; header no longer collides on phones; *End Session* disabled when there is nothing to end; obsolete controls removed.
**Deployment**: relative `base`, `netlify.toml`, GitHub Pages workflow (see `README.md`).

## Architecture
```
Camera (camera.js) ─► <video> ─► PoseEngine (pose.js, MediaPipe, local WASM+model)
                                   │ landmarks (single rAF/rVFC loop in workout.js)
        ┌──────────────────────────┼───────────────────────────────┐
   PoseOverlay (skeleton+angles)  FramingTracker        WorkoutAnalyzer (analysis/*)
                                                         metrics → recognition → rep counters → form rules
                                                                   │ counted reps
                                                           WorkoutSession (sets, rest)  ─► Store (localStorage)
                                                                   │                              │
                                                              WorkoutUI (DOM)              history.js (analytics, export)
```
## Final folder structure (important files)
```
Fitza/
├─ README.md · netlify.toml · .github/workflows/deploy-pages.yml
├─ stitch_fitza_ai_fitness_coach/        original Stitch export (unchanged)
└─ project/
   ├─ README.md · PROJECT_STATUS.md · package.json · package-lock.json · vite.config.js · tailwind.config.js
   ├─ index.html · workout.html · history.html
   ├─ public/models/pose_landmarker_lite.task (+README.md provenance) · public/mediapipe/wasm/*  (copied from node_modules by scripts/copy-mediapipe-wasm.mjs)
   ├─ src/ main.js · workout.js · history.js · shared.js · styles.css
   │   └─ modules/ camera.js · pose.js · overlay.js · framing.js · workoutUI.js
   │       ├─ analysis/ config.js · angles.js · metrics.js · recognition.js · repCounter.js · formFeedback.js · analyzer.js
   │       └─ data/ session.js · analytics.js · storage.js · exporter.js
   └─ tests/ analysis.test.mjs · data.test.mjs · synth.js · e2e/ui.e2e.mjs (+README.md)
```
## Dependencies
Runtime: `@mediapipe/tasks-vision` 0.10.21, `chart.js` 4.4.3, `@fontsource/ubuntu`, `@fontsource/fira-code`, `@fontsource/wix-madefor-display`, `@fontsource/material-symbols-outlined` (self-hosted fonts). Dev: Vite 5, Tailwind 3 (+forms, container-queries), PostCSS, Autoprefixer. **Model:** `public/models/pose_landmarker_lite.task` (official MediaPipe Pose Landmarker lite, Apache-2.0; SHA-256 and provenance in `public/models/README.md`). **WASM:** regenerated into `public/mediapipe/wasm` on install/dev/build.

## Commands
`npm ci` · `npm test` · `npm run dev` · `npm run build` · `npm run preview` · deployment steps in `README.md` (Netlify drop / Netlify Git / GitHub Pages).

## Privacy & data storage
Webcam frames are processed in memory by the local model and never stored, recorded, or sent anywhere. Stored in `localStorage` (this browser only): `fitza.history.v1` (sessions → sets → reps: verdict, score, minimum angle, side, issue ids, timestamps, durations), `fitza.draft.v1` (unfinished workout, removed on end/recovery), `fitza.settings.v1` (rest length, camera id), optional `fitza.thresholds.v1`. Delete one session / all history from the History page, or clear site data.

## Joint-angle formulas and landmarks
All angles are computed in **pixel space** (x·width, y·height) as the interior angle at vertex B of A–B–C: `acos((BA·BC)/(|BA||BC|))`. A landmark is used only if `visibility ≥ 0.55` and inside the frame; any missing point → `null` → shown as `—`. Per side (L/R); if both sides are visible and similar the mean is used, otherwise the better-visible side. Smoothing: exponential, τ = 90 ms, cleared after 300 ms without data.
| Angle | Landmarks (A–B–C) |
|---|---|
| Knee | hip(23/24) – knee(25/26) – ankle(27/28) |
| Hip | shoulder(11/12) – hip – knee |
| Elbow | shoulder – elbow(13/14) – wrist(15/16) |
| Shoulder | hip – shoulder – elbow |
| Body line | shoulder – hip – ankle |
| Torso lean | tilt of hip-mid → shoulder-mid from vertical (0° upright, 90° horizontal) |
| Lunge front/rear knee | knee angles; front leg = the ankle further along the facing direction (foot-index vs ankle), else the lower (closer) foot, else the more bent knee |
Other 2D measures: shoulder-width ÷ torso-length (camera view: side < 0.45, diagonal, front > 0.8), ankle stagger ÷ leg length, hip sag from the shoulder–ankle line, front-knee-over-ankle offset, knee gap ÷ ankle gap.

## Exercise recognition – approach and limits
Each frame gives instantaneous evidence per exercise: **push-up** = torso near-horizontal with straight legs, arms/body-line visible; **lunge** = split stance (ankle stagger ≥ 0.55 leg-lengths, or front-view ankle height difference, or strong knee asymmetry); **squat** = upright/leaning torso, knees bending below 140° with feet side by side. Frames that carry no information (standing still) don't change anything. Evidence is smoothed (τ = 350 ms); an exercise is announced at ≥ 0.5 and ≥ 0.2 ahead of the next, dropped below 0.3, and replaced only after a rival leads for 700 ms. Rep machines for all three run in the background so the first rep is not lost; a rep is only **committed** if its exercise is the recognised one.
Limitations: needs a side or ~45° view (front-on, knee/elbow bending toward the lens is not measurable in 2D; the UI asks the user to turn); a plank is read as push-up position; a lunge in pure front view can look like a squat; single person; thresholds are untuned on real people.

## Rep-counting state machines (angles in °, from `config.js`)
Signal: squat = mean knee angle · push-up = elbow angle · lunge = more-bent knee. A rep counts only after reaching **bottom** and returning above **return**; the counter must first see the **top** (arming) so a rep never starts mid-air; missing signal > 500 ms aborts the rep; > 15 s aborts (timeout); holding any position cannot count again.
| | top | start | bottom (counts) | return | min rep | debounce |
|---|---|---|---|---|---|---|
| Squat | ≥160 | <150 | ≤115 | ≥155 | 600 ms | 350 ms |
| Push-up | ≥155 | <145 | ≤110 | ≥150 | 500 ms | 350 ms |
| Lunge | ≥160 | <150 | ≤115 | ≥155 | 700 ms | 400 ms |
Reversal tolerance 10° (noise guard). Incomplete cycles produce a "partial" event ("Go a little lower", throttled).

## Form-feedback rules (valid only if all *reliable* checks pass; guidance, not medical advice)
- **Squat:** depth (min knee ≤ 105°); torso lean at bottom ≤ 60° (side/diagonal views only); knee cave – knee gap ÷ ankle gap ≥ 0.75 (needs diagonal view, else "not checked").
- **Push-up:** depth (min elbow ≤ 95°); body line (shoulder–hip–ankle ≥ 160°, hip sag ≤ 6 % of line length; side-ish view only, else "not checked"). Elbow flare is **not** checked (not observable from a side camera).
- **Lunge:** front-knee depth ≤ 100°; torso lean ≤ 25°; steadiness (torso-lean range ≤ 20°); front knee ≤ 0.18 leg-lengths ahead of ankle (side view only).
- A rep with the key joint visible in < 80 % of its frames is **unverified**. Live cues need 6 consecutive frames; the same message is not repeated for 4 s; the feed holds the newest 4 entries.

## Tests performed and results
| Level | What | Result |
|---|---|---|
| **Automated unit/simulation** (`npm test`, Node) | 33 analysis tests (angles with known coordinates, smoother, rep machines incl. noise/holds/dropouts, recognition, form rules, cooldown) + 25 data tests (sets, rest timer, session end/idempotence, interrupted drafts, storage save/load/delete/clear/corrupt/unavailable/full, analytics maths, CSV/JSON export incl. escaping and empty input, threshold overrides) | **58 / 58 pass** on a fresh `npm ci` copy |
| **Build** | `npm run build` (3 pages) | passes; no external URLs in `dist` |
| **Browser E2E, scripted landmarks** (headless Chromium, fake cameras, synthetic skeletons injected via a dev-only seam; `tests/e2e/ui.e2e.mjs`) | two sets + rest (pause/resume/skip, reps ignored while resting), pause/resume keeps data, End Session summary + save, exactly one stored record, no draft left, metrics-only storage, history list/detail/CSV+JSON download/delete (cancel + confirm)/clear all, interrupted-workout recovery without duplicates, camera selector with 2 cameras + switching, empty session not saved | **32 / 32 pass** |
| **Session 1–2 regression** (production build, real MediaPipe on a person video through a fake camera) | webcam start/permission, skeleton drawn + aligned, framing messages, pause/resume, toggle, End Session releases tracks, restart, pagehide cleanup, simulated camera errors, 390 px layout, no console errors | **28 / 28 pass** |
| **Deployment check** | production `dist/` served from a nested sub-path (`/some/sub/path/`): pages navigate, model + WASM load, camera pipeline reaches “Live Pose Tracking”, 0 failed/404 requests, no third-party requests | pass |
| **Layout** | screenshots of all three pages at 1280 px and 390 px, no horizontal overflow | pass (visual review of screenshots only) |

**What these are NOT:** they are not real-person validation. All pose-logic tests use *synthetic* skeletons built from the same assumptions as the rules, and the browser tests use a fake camera.

## Known limitations / unverified real-world behaviour
- **No real person was recorded or tested.** Recognition accuracy, rep counts, depth/torso/knee/hip verdicts and all thresholds are **unverified on real bodies**; live calibration remains to be done (record real sets, compare with ground truth, adjust `config.js` or the override key). No accuracy figures are claimed.
- Needs a side or ~45° view with the whole body visible; front-on views cannot measure knee/elbow flexion in 2D (the UI says so). Plank ≈ push-up position; single person; only squat/push-up/lunge; push-up elbow-flare and heel lift are not checked.
- Performance on real hardware was not measured (the sandbox had no GPU; inference ~2 s/frame there). The on-screen ms/frame and fps show real values on your device.
- Browsers tested: headless Chromium only (no Safari/Firefox/real phones). Camera selector and rear-camera mirroring were exercised only with Chromium's fake devices.
- History is per browser/profile (`localStorage` limit ~5 MB; capped at 500 sessions); private mode may disable it (the UI says so).
- No service worker/PWA: offline use requires the files to be served locally; nothing external is required once loaded.
- A recovered *interrupted* session uses the draft's last saved state (≤ a few seconds old).
- `npm audit` reports advisories in the dev-server toolchain (Vite/esbuild); production output is static files.
- Only the first draft/History recovery of an interrupted workout is automatic; there is no UI to resume an interrupted workout.
