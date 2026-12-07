// Verifikasi milestone 4 headless: teknik anime (Bola Pusaran,
// Gelombang Ki, Sabit Petir, Api Hitam, Bola Langit, Ruang Hampa,
// Seribu Bayangan) + spell bar baris anime Shift+1-7.
// Simulasi dimajukan lewat window.__wizard.fastForward.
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

const ev = (fn, ...args) => page.evaluate(fn, ...args);
const stats = () => ev(() => window.__wizard.stats());
const ff = (s) => ev((sec) => window.__wizard.fastForward(sec), s);
const reset = async () => {
  await ev(() => window.__wizard.reset());
  await ev(() => window.__wizard.setCamera(0, 1.7, 17.5, 0, -0.04, false));
  await ff(0.3);
};

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`  ok  ${name} ${detail}`); }
  else { fail++; console.log(`GAGAL ${name} ${detail}`); }
}

// ------------------------------------------------ spell bar anime
const bar = await ev(() => window.__wizard.spellBarState());
console.log('spell bar:', JSON.stringify(bar));
check('baris dasar tetap 9 slot', bar.slots === 9);
check('baris anime 7 slot', bar.animeSlots === 7);
check('label teknik anime lengkap',
  bar.animeLabels.join(',') ===
  'Bola Pusaran,Gelombang Ki,Sabit Petir,Api Hitam,Bola Langit,' +
  'Ruang Hampa,Seribu Bayangan');
await page.keyboard.down('ShiftLeft');
await page.keyboard.press('Digit2');
await page.keyboard.up('ShiftLeft');
await ff(0.3);
const barKi = await ev(() => ({
  bar: window.__wizard.spellBarState(),
  vm: window.__wizard.viewmodelState(),
}));
check('Shift+2 memilih Gelombang Ki', barKi.bar.active === 'kiBeam');
check('aura viewmodel ikut Gelombang Ki', barKi.vm.auraSpell === 'kiBeam',
  JSON.stringify(barKi.vm));
await page.keyboard.down('ShiftLeft');
await page.keyboard.press('Digit7');
await page.keyboard.up('ShiftLeft');
await ff(0.2);
check('Shift+7 memilih Seribu Bayangan',
  (await ev(() => window.__wizard.spellBarState())).active ===
  'shadowClones');
await page.keyboard.press('Digit1');
await ff(0.2);
check('tombol 1 kembali ke Api',
  (await ev(() => window.__wizard.spellBarState())).active === 'fire');

// ------------------------------------------------ Bola Pusaran
await reset();
await ev(() => window.__wizard.castAt('orbVortex', 0, 2, 0));
await ff(2.2);
let s = await stats();
check('Bola Pusaran menghancurkan jalur + meledak', s.moved > 30,
  `(moved=${s.moved})`);

// ------------------------------------------------ Gelombang Ki
await reset();
await ev(() => window.__wizard.castAt('kiBeam', 0, 2, 0));
await ff(0.35);
s = await stats();
check('Gelombang Ki aktif', s.beams === 1, `(beams=${s.beams})`);
await sleep(600);
await page.screenshot({ path: OUT + '/screenshot-m4-beam.png' });
console.log('screenshot-m4-beam.png tersimpan');
await ff(1.4);
s = await stats();
check('Gelombang Ki mendorong puing sepanjang garis', s.moved > 15,
  `(moved=${s.moved})`);
check('Gelombang Ki selesai', s.beams === 0, `(beams=${s.beams})`);

// ------------------------------------------------ Sabit Petir
await reset();
await ev(() => window.__wizard.setCamera(0, 1.7, 14.5, 0, -0.04, false));
await ev(() => window.__wizard.castAt('clawBolt', 0, 1.8, 0));
await ff(1.2);
s = await stats();
check('Sabit Petir menyapu kerucut', s.moved > 15, `(moved=${s.moved})`);

// ------------------------------------------------ Api Hitam
await reset();
await ev(() => window.__wizard.castAt('blackFlame', 0, 0.5, 0));
await ff(2.0);
s = await stats();
check('Api Hitam menghitamkan potongan', s.charred > 15,
  `(charred=${s.charred})`);
check('zona Api Hitam aktif', s.blackFlames === 1,
  `(blackFlames=${s.blackFlames})`);
await ff(2.5);
s = await stats();
check('Api Hitam melemahkan struktur', s.moved > 5, `(moved=${s.moved})`);
await ff(3.5);
s = await stats();
check('Api Hitam padam, hangus hilang',
  s.blackFlames === 0 && s.charred === 0,
  `(blackFlames=${s.blackFlames} charred=${s.charred})`);

// ------------------------------------------------ Bola Langit
await reset();
await ev(() => window.__wizard.castAt('skyOrb', 0, 0, 0));
await ff(0.9);
s = await stats();
check('Bola Langit terbentuk di langit', s.skyOrbs === 1,
  `(skyOrbs=${s.skyOrbs})`);
await ev(() => window.__wizard.setCamera(16, 3, 24, 0.588, 0.675, true));
await ff(0.2);
await sleep(600);
await page.screenshot({ path: OUT + '/screenshot-m4-bola-langit.png' });
console.log('screenshot-m4-bola-langit.png tersimpan');
await ev(() => window.__wizard.setCamera(0, 1.7, 17.5, 0, -0.04, false));
await ff(2.8);
s = await stats();
check('Bola Langit jatuh menghantam', s.skyOrbs === 0 && s.moved > 120,
  `(skyOrbs=${s.skyOrbs} moved=${s.moved})`);
await ev(() => window.__wizard.setCamera(40, 31, 54, 0.64, -0.42, true));
await sleep(700);
await page.screenshot({ path: OUT + '/screenshot-m4-desa-hancur.png' });
console.log('screenshot-m4-desa-hancur.png tersimpan');

// ------------------------------------------------ Ruang Hampa
await reset();
await ev(() => window.__wizard.castAt('voidDome', 0, 1, 0));
await ff(1.7);
s = await stats();
check('Ruang Hampa aktif + mengangkat puing',
  s.voidDomes === 1 && s.moved > 20,
  `(voidDomes=${s.voidDomes} moved=${s.moved})`);
const movedVoid = s.moved;
await ff(2.6);
s = await stats();
check('Ruang Hampa pecah menghantam',
  s.voidDomes === 0 && s.moved >= movedVoid,
  `(voidDomes=${s.voidDomes} moved=${s.moved})`);

// ------------------------------------------------ Seribu Bayangan
await reset();
await ev(() => window.__wizard.castAt('shadowClones', 0, 1.6, 0));
await ff(0.2);
s = await stats();
check('Seribu Bayangan memanggil 3 klon', s.clones === 3,
  `(clones=${s.clones})`);
await ev(() => window.__wizard.setCamera(0, 2.6, 23.5, 0, -0.08, true));
await ff(0.6);
await sleep(600);
await page.screenshot({ path: OUT + '/screenshot-m4-klon.png' });
console.log('screenshot-m4-klon.png tersimpan');
await ev(() => window.__wizard.setCamera(0, 1.7, 17.5, 0, -0.04, false));
await ff(3.2);
s = await stats();
check('klon ikut menembak Api', s.cloneShots >= 6,
  `(cloneShots=${s.cloneShots})`);
check('tembakan klon menggerakkan puing', s.moved > 3,
  `(moved=${s.moved})`);
await ff(3.2);
s = await stats();
check('klon menghilang setelah durasi', s.clones === 0,
  `(clones=${s.clones})`);

console.log('error konsol:', errors.length ? errors : '(tidak ada)');
check('nol error konsol', errors.length === 0);
await browser.close();

console.log(`\n${pass} lulus, ${fail} gagal`);
console.log(fail === 0 ? 'VERIFIKASI M4 LULUS' : 'VERIFIKASI M4 GAGAL');
process.exit(fail === 0 ? 0 : 1);
