// E2E: sets, rest timer, history, export, interrupted recovery, camera selector — scripted landmarks, fake camera.
import * as S from '../synth.js';
import fs from 'node:fs';
const BASE = process.env.BASE_URL || 'http://localhost:5173';
const CHROME = process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const PW = process.env.PLAYWRIGHT_MODULE || '/opt/npm-tools/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);

// ---- scripted frames ------------------------------------------------------------------------------
const frames = []; const mark = {};
const stand = (n) => { for (let i = 0; i < n; i++) frames.push(S.squat(172, 5)); };
const rep = (bottom = 88) => S.cycle(172, bottom, 40).forEach((k) => frames.push(S.squat(k, 10 + (172 - k) * 0.25)));
stand(25); mark.a0 = 0; rep(); stand(6); rep(); stand(6); rep(); stand(10); mark.afterSet1 = frames.length - 1;
stand(20); mark.restStart = frames.length; rep(); stand(6); rep(); stand(10); mark.restEnd = frames.length - 1;   // reps while resting
mark.set2Start = frames.length; stand(10); rep(); stand(6); rep(); stand(15); mark.end = frames.length - 1;
const data = frames.map((lm) => lm.map((p) => [+p.x.toFixed(5), +p.y.toFixed(5), +p.visibility.toFixed(2)]));

const res = []; const check = (n, ok, x = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${x ? '  — ' + x : ''}`); };
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-fake-device-for-media-stream=device-count=2', '--use-fake-ui-for-media-stream', '--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 }, permissions: ['camera'], acceptDownloads: true });
const txt = (p, id) => p.locator('#' + id).innerText();

async function newWorkoutPage() {
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|ERR_INTERNET/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript((fr) => {
    window.__fi = 0;
    window.__fitzaDetectOverride = () => fr[Math.min(window.__fi, fr.length - 1)].map(([x, y, v]) => ({ x, y, z: 0, visibility: v }));
    window.__play = (a, b) => new Promise((res) => { let i = a; const id = setInterval(() => { window.__fi = i++; if (i > b) { clearInterval(id); res(); } }, 33); });
  }, data);
  page.errors = errors;
  await page.goto(`${BASE}/workout.html`);
  return page;
}
const live = (page) => page.waitForFunction(() => document.getElementById('session-status-text').textContent === 'Live Pose Tracking', null, { timeout: 90000 });

// ===== 1. Workout with two sets and a rest ===========================================================
let page = await newWorkoutPage();
check('1 idle: Sets card present, Finish Set disabled', await page.locator('#btn-finish-set').isDisabled() && /WAITING/.test(await txt(page, 'set-current-label')));
await page.click('#btn-camera-action'); await live(page);
const cams = await page.locator('#camera-select option').count();
check('1 camera selector shown with 2 cameras', (await page.locator('#camera-select-wrap').isVisible()) && cams === 2, `${cams} options`);
await page.evaluate((m) => window.__play(0, m.afterSet1), mark);
check('1 set 1: 3 reps counted in "SET 1"', (await txt(page, 'rep-total')) === '3' && /SET 1/.test(await txt(page, 'set-summary')), `${await txt(page, 'rep-total')} | ${await txt(page, 'set-summary')}`);
await page.click('#btn-finish-set');
check('1 Finish Set → rest panel, set list item, button disabled', await page.locator('#rest-panel').isVisible() && (await page.locator('#set-list li').count()) === 1 && await page.locator('#btn-finish-set').isDisabled(), await txt(page, 'rest-time'));
const r0 = await txt(page, 'rest-time');
await page.waitForTimeout(2300);
const r1 = await txt(page, 'rest-time');
check('1 rest timer counts down', r1 < r0, `${r0} → ${r1}`);
await page.click('#btn-rest-pause'); const rp = await txt(page, 'rest-time'); await page.waitForTimeout(1800);
check('1 pause rest freezes timer; label switches', rp === (await txt(page, 'rest-time')) && (await txt(page, 'btn-rest-pause-label')) === 'Resume Rest');
await page.click('#btn-rest-pause'); await page.waitForTimeout(1500);
check('1 resume rest continues', (await txt(page, 'rest-time')) < rp);
await page.evaluate((m) => window.__play(m.afterSet1, m.restEnd), mark);
check('1 reps made while resting are NOT counted', (await page.locator('#set-list li').count()) === 1 && (await txt(page, 'rep-total')) === '3', await txt(page, 'rep-total'));
await page.click('#btn-rest-skip');
check('1 skip rest hides panel', !(await page.locator('#rest-panel').isVisible()));
await page.evaluate((m) => window.__play(m.set2Start, m.end), mark);
await page.waitForTimeout(500);
check('1 set 2 starts automatically with the next counted reps', /SET 2/.test(await txt(page, 'set-summary')) && (await txt(page, 'rep-total')) === '2', `${await txt(page, 'set-summary')} / ${await txt(page, 'rep-total')}`);
// refresh-free pause/resume keeps sets
await page.click('#btn-start-pause'); await page.waitForTimeout(300); await page.click('#btn-start-pause'); await page.waitForTimeout(500);
check('1 pause/resume keeps set data', (await txt(page, 'rep-total')) === '2' && (await page.locator('#set-list li').count()) === 1);
await page.click('#btn-end-session'); await page.waitForTimeout(500);
const sets = await page.locator('#summary-sets li').count();
check('1 End Session: summary lists 2 sets, 5 reps, saved note', sets === 2 && (await txt(page, 'summary-total')) === '5' && /Saved to History/.test(await txt(page, 'summary-note')), `${sets} sets, total ${await txt(page, 'summary-total')}`);
check('1 camera released at end', (await page.evaluate(() => document.getElementById('webcam-video').srcObject)) === null);
let stored = await page.evaluate(() => JSON.parse(localStorage.getItem('fitza.history.v1') || '[]'));
check('1 exactly one session stored, no draft left', stored.length === 1 && (await page.evaluate(() => localStorage.getItem('fitza.draft.v1'))) === null && stored[0].sets.length === 2);
check('1 stored data is metrics only (no video/frames)', !/video|frame|data:/i.test(JSON.stringify(stored)));
await page.click('#btn-end-session').catch(() => {}); // modal open: ignore
check('1 no app errors', page.errors.length === 0, page.errors.join('|').slice(0, 300));
await page.screenshot({ path: '/tmp/t/20_summary.png' });
await page.close();

// ===== 2. History page ===============================================================================
page = await ctx.newPage(); const herr = []; page.on('pageerror', (e) => herr.push(String(e)));
await page.goto(`${BASE}/history.html`);
check('2 history lists the saved session with totals', (await page.locator('#session-list li').count()) === 1 && (await txt(page, 'stat-reps')) === '5' && (await txt(page, 'stat-sessions')) === '1');
await page.screenshot({ path: '/tmp/t/21_history.png', fullPage: true });
await page.locator('#session-list button', { hasText: 'View' }).click();
check('2 detail dialog shows per-set table (2 rows)', (await page.locator('#detail-sets tr').count()) === 2 && /Squat/.test(await txt(page, 'detail-sets')));
await page.screenshot({ path: '/tmp/t/22_detail.png' });
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#detail-csv')]);
const csv = fs.readFileSync(await dl.path(), 'utf8');
check('2 CSV download: BOM, header, 2 set rows, filename', csv.startsWith('\uFEFFsession_id,') && csv.trim().split('\r\n').length === 3 && /^fitza-session-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
await page.keyboard.press('Escape'); await page.waitForTimeout(150);
const [dj] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export-json')]);
const js = JSON.parse(fs.readFileSync(await dj.path(), 'utf8'));
check('2 JSON export: 1 session, timestamps, rep records', js.sessions.length === 1 && js.sessions[0].sets[0].reps.length === 3 && js.exportedAtUtc.endsWith('Z'));
await page.locator('#session-list button', { hasText: 'Delete' }).click();
check('2 delete asks for confirmation (cancel keeps data)', await page.locator('#confirm-modal').isVisible());
await page.click('#confirm-cancel'); check('2 cancel keeps session', (await page.locator('#session-list li').count()) === 1);
await page.locator('#session-list button', { hasText: 'Delete' }).click(); await page.click('#confirm-ok');
check('2 delete removes session → empty state, exports disabled', (await page.locator('#session-list li').count()) === 0 && await page.locator('#empty').isVisible() && await page.locator('#btn-export-csv').isDisabled());
check('2 history page no errors', herr.length === 0, herr.join('|'));
await page.close();

// ===== 3. Interrupted workout is recovered ===========================================================
page = await newWorkoutPage();
await page.click('#btn-camera-action'); await live(page);
await page.evaluate((m) => window.__play(0, m.afterSet1), mark);
await page.waitForTimeout(3500); // draft autosave
const draftBefore = await page.evaluate(() => !!localStorage.getItem('fitza.draft.v1'));
check('3 draft autosaved while workout in progress', draftBefore);
await page.goto(`${BASE}/history.html`); // leaving without ending = interrupted
check('3 interrupted session appears in history with badge + notice', (await page.locator('#session-list li').count()) === 1 && /interrupted/.test(await txt(page, 'session-list')) && await page.locator('#notice').isVisible());
check('3 draft cleared after recovery (reload does not duplicate)', (await page.evaluate(() => localStorage.getItem('fitza.draft.v1'))) === null);
await page.reload(); check('3 reload still exactly one entry', (await page.locator('#session-list li').count()) === 1);
// clear all
await page.click('#btn-clear-all'); check('3 clear all asks for confirmation', await page.locator('#confirm-modal').isVisible() && /Clear all/.test(await txt(page, 'confirm-title')));
await page.click('#confirm-ok'); check('3 clear all empties history', await page.locator('#empty').isVisible() && (await page.evaluate(() => localStorage.getItem('fitza.history.v1'))) === null);
await page.close();

// ===== 4. Empty session + camera switch ================================================================
page = await newWorkoutPage();
await page.click('#btn-camera-action'); await live(page);
const ids = await page.locator('#camera-select option').evaluateAll((o) => o.map((x) => x.value));
await page.selectOption('#camera-select', ids[1]); await page.waitForTimeout(1500);
check('4 switching camera keeps session live', (await txt(page, 'session-status-text')) === 'Live Pose Tracking' && (await page.evaluate(() => document.getElementById('webcam-video').videoWidth)) > 0);
await page.click('#btn-end-session'); await page.waitForTimeout(300);
check('4 empty session: nothing saved, clear message', /nothing was saved/.test(await txt(page, 'summary-note')) && (await page.evaluate(() => localStorage.getItem('fitza.history.v1'))) === null);
await page.close();

await browser.close();
const f = res.filter((x) => !x).length; console.log(`\n${res.length - f}/${res.length} passed`); process.exit(f ? 1 : 0);
