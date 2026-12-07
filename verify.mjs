// Verifikasi headless: serve lokal -> Chrome -> screenshot + uji spell.
// Render software (swiftshader) lambat, jadi simulasi dimajukan lewat
// window.__wizard.fastForward supaya hasil fisika deterministik.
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
await sleep(2000);

const stats = () => page.evaluate(() => window.__wizard.stats());
const ff = (s) => page.evaluate((sec) => window.__wizard.fastForward(sec), s);

const s0 = await stats();
console.log('awal:', JSON.stringify(s0));
await page.screenshot({ path: OUT + '/screenshot-m1.png' });
console.log('screenshot-m1.png tersimpan');

// ledakan di tengah rumah
await page.evaluate(() => window.__wizard.explodeAt(0, 2.2, 0));
await ff(0.35);
await sleep(600);
await page.screenshot({ path: OUT + '/screenshot-ledakan.png' });
await ff(2.2);
const s1 = await stats();
console.log('setelah ledakan (+2.55 dtk simulasi):', JSON.stringify(s1));

// reset lalu tornado
await page.evaluate(() => window.__wizard.reset());
await ff(0.5);
const s2 = await stats();
console.log('setelah reset:', JSON.stringify(s2));
await page.evaluate(() => window.__wizard.tornadoAt(0, 0));
await ff(2.2);
await sleep(600);
await page.screenshot({ path: OUT + '/screenshot-tornado.png' });
await ff(1.5);
const s3 = await stats();
console.log('setelah tornado (+3.7 dtk simulasi):', JSON.stringify(s3));

// bola api ke dinding depan (bagian padat, bukan lubang pintu/jendela)
await page.evaluate(() => window.__wizard.reset());
await ff(0.3);
await page.evaluate(() => window.__wizard.fireAt(-2.6, 1.0, 3));
await ff(2.0);
const s4 = await stats();
console.log('setelah bola api:', JSON.stringify(s4));

console.log('error konsol:', errors.length ? errors : '(tidak ada)');
await browser.close();

const ok = s0.total > 250 && s0.awake === 0 && s1.moved > 60 &&
           s2.moved < 10 && s3.moved > 30 && s4.moved > 5 &&
           errors.length === 0;
console.log(ok ? 'VERIFIKASI LULUS' : 'VERIFIKASI GAGAL');
process.exit(ok ? 0 : 1);
