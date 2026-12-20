# Browser end-to-end tests (optional, not part of `npm test`)

These drive the real pages in headless Chromium with a **fake camera** and **scripted synthetic landmarks**
(injected through a dev-only seam that is stripped from production builds). They check the UI wiring, NOT
real-person pose accuracy.

```bash
npm i --no-save playwright            # not a project dependency
npx playwright install chromium       # or set CHROME_PATH to an existing Chromium
npm run dev &                         # serves http://localhost:5173
node tests/e2e/ui.e2e.mjs             # env: BASE_URL, CHROME_PATH
```
