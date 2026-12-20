# FITZA – AI Fitness Coach

On-device pose tracking for **squats, push-ups and lunges**: automatic exercise recognition, joint angles, rep counting,
rule-based form feedback, sets with a rest timer, and a local workout history with CSV/JSON export.
Everything runs in the browser. **No video is recorded or uploaded, no backend, no paid services.**

> Form feedback is guidance from 2D camera landmarks, not medical advice. See *Limitations* below: accuracy on real people has **not** been validated.

## Requirements
Node.js 18+ (20 recommended), a webcam, a modern Chromium/Firefox/Safari. Camera access needs **HTTPS or `http://localhost`**.

## Install, run, test, build
```bash
npm ci               # installs dependencies and copies the MediaPipe WASM runtime into public/mediapipe/wasm
npm run dev          # http://localhost:5173  (landing) · /workout.html · /history.html
npm test             # 58 automated unit/simulation tests (angles, reps, recognition, form, sets, rest, storage, analytics, export)
npm run build        # production build in dist/
npm run preview      # serve dist/ at http://localhost:4173
```
Optional browser E2E tests (need Playwright, not a dependency): see `tests/e2e/README.md`.

## Pages
- `index.html` – landing page · `workout.html` – Live Studio (camera, recognition, reps, sets & rest) · `history.html` – saved sessions, progress charts, export, delete.

## Using it
1. Open **Live Studio**, press **Start Camera**, allow access. Stand **side-on or ~45°** to the camera with your **whole body** in frame.
2. Start moving. FITZA recognises the exercise, counts reps and gives cues. **Finish Set** starts a rest timer (configurable; pause / resume / skip); reps made while resting are not counted.
3. **End Session** saves a summary to History (sessions with no counted reps are not saved).
4. **History**: open a session, delete one, clear all (with confirmation), export CSV / JSON.
5. Several cameras? A camera selector appears in the bar under the video.

## Data & privacy
Only workout metrics (reps, verdicts, scores, set/session timestamps and durations) and small settings (rest length, chosen camera id) are stored in this browser's `localStorage` (`fitza.history.v1`, `fitza.draft.v1`, `fitza.settings.v1`). Webcam frames never leave the video element and the local model. An unfinished workout is kept as a draft and recovered into History as *interrupted* the next time a page opens. Clearing site data removes everything; use Export to keep a copy.

## Deployment (free, static, HTTPS)
The build uses relative paths (`base: './'`), so the same `dist/` works at a domain root **and** under a sub-path; the pose model and WASM are served from `dist/models` and `dist/mediapipe/wasm`.

**Option A – Netlify drag-and-drop (simplest, no account setup beyond a free login)**
```bash
npm ci && npm run build
```
Open https://app.netlify.com/drop and drop the `dist/` folder. Netlify serves it over HTTPS automatically.

**Option B – Netlify from Git:** push the `Fitza/` folder as a repository root and import it; `netlify.toml` (base `project`, command `npm ci && npm run build`, publish `dist`) is already configured. If your repo root is the `project/` folder instead, set *Base directory* empty and *Publish directory* `dist`.

**Option C – GitHub Pages:** push `Fitza/` as the repository root (so `.github/workflows/deploy-pages.yml` sits at the root), then *Settings → Pages → Source: GitHub Actions*. Each push to `main` runs tests, builds and publishes `https://<user>.github.io/<repo>/` (HTTPS). If you push only the `project/` folder as the repo, move `.github/` into it and delete the `working-directory: project` / `project/` path prefixes in the workflow.

Any other static host works too: upload `dist/`.

## Calibration & thresholds
All thresholds live in `src/modules/analysis/config.js`, each with a comment describing what it controls. They can be overridden without editing code via `localStorage['fitza.thresholds.v1']`, e.g.
```js
localStorage.setItem('fitza.thresholds.v1', JSON.stringify({ FORM: { squat: { depthKnee: 110 } }, REPS: { squat: { bottomAngle: 120 } } }));
```
(only existing numeric keys are accepted; remove the key to restore defaults). **The defaults are unvalidated rules of thumb** that were exercised only with simulated skeletons; calibrate them against recordings of real people before relying on them.

## Offline behaviour
Fonts and icons are self-hosted (`@fontsource/*`) and the landing page has no remote images, so no page requests any third-party asset. After the first load the app does not need the network, but there is no service worker, so opening it *offline from scratch* requires it to be served locally (e.g. `npm run preview`).

## Limitations (summary)
See `PROJECT_STATUS.md`. Key points: not validated on real people; needs side/diagonal camera view; one person; recognises only squat / push-up / lunge; form rules are 2D heuristics; history is per browser.
