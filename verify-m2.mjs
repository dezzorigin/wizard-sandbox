// Verifikasi milestone 2 headless: panel kamera tampil rapi dalam state
// mati, klik toggle tanpa kamera menghasilkan pesan error yang sopan
// (bukan crash), dan tidak ada error konsol fatal.
// Klasifikasi gestur sendiri diuji test-gesture.mjs (landmark sintetis).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const puppeteer = require('/home/hatch/workspace/lokakos/node_modules/puppeteer-core');

const URL = 'http://127.0.0.1:8321/?shot=1';
const OUT = '/home/hatch/workspace/wizard-sandbox';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  executablePath: '/home/hatch/.cache/ms-playwright/chromium-1234/chrome-linux/chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage',
         '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
         '--window-size=1280,800'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text());
  else console.log('[page]', m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));

await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__wizard?.ready, { timeout: 60000 });
await sleep(1500);

const panel = await page.evaluate(() => ({
  state: document.getElementById('camPanel').dataset.state,
  gestureState: window.__wizard.gestureState(),
  button: document.getElementById('camToggle').textContent,
  status: document.getElementById('camStatus').textContent,
  privacy: document.getElementById('camPrivacy').textContent,
  gesture: document.getElementById('camGesture').textContent,
  panelVisible: document.getElementById('camPanel').offsetParent !== null ||
    getComputedStyle(document.getElementById('camPanel')).position === 'fixed',
}));
console.log('panel state mati:', JSON.stringify(panel, null, 1));
await page.screenshot({ path: OUT + '/screenshot-m2.png' });
console.log('screenshot-m2.png tersimpan');

// klik toggle: headless tidak punya kamera -> harus masuk state error
// dengan pesan bahasa Indonesia, game tetap jalan.
await page.click('#camToggle');
await page.waitForFunction(
  () => window.__wizard.gestureState() !== 'loading', { timeout: 20000 });
await sleep(500);
const after = await page.evaluate(() => ({
  state: document.getElementById('camPanel').dataset.state,
  gestureState: window.__wizard.gestureState(),
  button: document.getElementById('camToggle').textContent,
  status: document.getElementById('camStatus').textContent,
  gameStats: window.__wizard.stats(),
}));
console.log('setelah klik toggle (tanpa kamera):', JSON.stringify(after, null, 1));
await page.screenshot({ path: OUT + '/screenshot-m2-error.png' });

console.log('error konsol:', errors.length ? errors : '(tidak ada)');
await browser.close();

const ok = panel.state === 'off' && panel.gestureState === 'off' &&
  panel.button === 'Nyalakan' && panel.status.includes('Kamera mati') &&
  panel.privacy.includes('tidak pernah diunggah') && panel.panelVisible &&
  after.state === 'error' && after.button === 'Nyalakan' &&
  after.status.length > 10 && after.gameStats.total > 250 &&
  errors.length === 0;
console.log(ok ? 'VERIFIKASI M2 LULUS' : 'VERIFIKASI M2 GAGAL');
process.exit(ok ? 0 : 1);
