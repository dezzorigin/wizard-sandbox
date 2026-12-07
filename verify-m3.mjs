// Verifikasi milestone 3 headless: desa + bangunan, minimap, spell bar,
// spell baru (petir/es/angin/gravitasi/tumbuh/waktu), combo dua tangan,
// tong merah berantai, viewmodel aura. Simulasi dimajukan lewat
// window.__wizard.fastForward supaya deterministik di swiftshader.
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
const reset = async () => { await ev(() => window.__wizard.reset()); await ff(0.3); };

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) { pass++; console.log(`  ok  ${name} ${detail}`); }
  else { fail++; console.log(`GAGAL ${name} ${detail}`); }
}

// ------------------------------------------------ desa & bangunan
const s0 = await stats();
console.log('awal:', JSON.stringify(s0));
check('total potongan 1400-2600', s0.total >= 1400 && s0.total <= 2600,
  `(${s0.total})`);
check('semua tidur di awal', s0.awake === 0, `(awake=${s0.awake})`);
for (const name of ['Rumah', 'Kincir angin', 'Menara batu', 'Lumbung',
                    'Sumur', 'Lapak pasar', 'Properti', 'Pagar']) {
  check(`bangunan ${name} ada`, (s0.buildings[name] || 0) > 0,
    `(${s0.buildings[name] || 0} potongan)`);
}

// ------------------------------------------------ minimap
const mapInfo = await ev(() => {
  const c = document.getElementById('minimap');
  const g = c.getContext('2d');
  const data = g.getImageData(0, 0, c.width, c.height).data;
  const colors = new Set();
  for (let i = 0; i < data.length; i += 4 * 97) {
    colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
  }
  return { visible: window.__wizard.minimapVisible(), colors: colors.size };
});
check('minimap tampil + ter-render', mapInfo.visible && mapInfo.colors > 6,
  JSON.stringify(mapInfo));
await page.keyboard.press('KeyM');
await sleep(250);
check('minimap sembunyi setelah M',
  await ev(() => window.__wizard.minimapVisible()) === false);
await page.keyboard.press('KeyM');
await sleep(250);
check('minimap tampil lagi setelah M',
  await ev(() => window.__wizard.minimapVisible()) === true);

// ------------------------------------------------ spell bar + viewmodel
const bar = await ev(() => window.__wizard.spellBarState());
console.log('spell bar:', JSON.stringify(bar));
check('spell bar 9 slot', bar.slots === 9);
check('label spell lengkap',
  bar.labels.join(',') === 'Api,Ledakan,Tornado,Petir,Es,Angin,Gravitasi,Tumbuh,Waktu');
await page.keyboard.press('Digit5');
await ff(0.3);
const barIce = await ev(() => ({
  bar: window.__wizard.spellBarState(),
  vm: window.__wizard.viewmodelState(),
}));
check('tombol 5 memilih Es', barIce.bar.active === 'ice');
check('aura viewmodel ikut Es', barIce.vm.auraSpell === 'ice',
  JSON.stringify(barIce.vm));
await page.keyboard.press('Digit1');
await ff(0.2);

// ------------------------------------------------ screenshot panorama desa
await ev(() => window.__wizard.setCamera(40, 31, 54, 0.64, -0.42, true));
await sleep(900);
await page.screenshot({ path: OUT + '/screenshot-m3-desa.png' });
console.log('screenshot-m3-desa.png tersimpan');
await ev(() => window.__wizard.setCamera(0, 1.7, 17.5, 0, -0.04, false));
await sleep(500);
await page.screenshot({ path: OUT + '/screenshot-m3-spell.png' });
console.log('screenshot-m3-spell.png tersimpan');

// ------------------------------------------------ spell baru
await reset();
await ev(() => window.__wizard.castAt('lightning', 0, 2.2, 0));
await ff(1.2);
let s = await stats();
check('Petir menghancurkan rumah', s.moved > 20, `(moved=${s.moved})`);

await reset();
await ev(() => window.__wizard.castAt('ice', 0, 1.6, 3));
await ff(1.0);
s = await stats();
check('Es membekukan potongan', s.frozen > 15, `(frozen=${s.frozen})`);
await ff(5.8);
s = await stats();
check('Es mencair lagi', s.frozen === 0, `(frozen=${s.frozen})`);

await reset();
await ev(() => window.__wizard.setCamera(0, 1.7, 17.5, 0, -0.04, false));
await ev(() => window.__wizard.castAt('wind', 0, 1.5, 0));
await ff(1.2);
s = await stats();
check('Angin mendorong potongan', s.moved > 8, `(moved=${s.moved})`);

await reset();
await ev(() => window.__wizard.castAt('gravity', 0, 2, 0));
await ff(1.4);
s = await stats();
check('Gravitasi menarik puing', s.moved > 40, `(moved=${s.moved})`);
const movedGravity = s.moved;
await ff(2.2);
s = await stats();
check('Gravitasi meledak lepas', s.moved >= movedGravity && s.moved > 60,
  `(moved=${s.moved})`);

await reset();
await ev(() => window.__wizard.castAt('grow', 0, 0, 0));
await ff(1.8);
s = await stats();
check('Tumbuh menumbuhkan pohon', s.trees === 1, `(trees=${s.trees})`);
check('Tumbuh mendorong potongan', s.moved > 3, `(moved=${s.moved})`);

// waktu: bandingkan ledakan normal vs melambat
await reset();
await ev(() => window.__wizard.explodeAt(0, 2.2, 0));
await ff(0.6);
const movedControl = (await stats()).moved;
await reset();
await ev(() => window.__wizard.castAt('time', 0, 0, 0));
s = await stats();
check('Waktu memperlambat fisika', s.timeScale === 0.25,
  `(timeScale=${s.timeScale})`);
await ev(() => window.__wizard.explodeAt(0, 2.2, 0));
await ff(0.6);
const movedSlow = (await stats()).moved;
check('puing bergerak lebih sedikit saat Waktu aktif',
  movedSlow < movedControl, `(normal=${movedControl} lambat=${movedSlow})`);
await ff(3.8);
s = await stats();
check('Waktu kembali normal', s.timeScale === 1, `(timeScale=${s.timeScale})`);

// ------------------------------------------------ combo dua tangan
await reset();
await ev(() => window.__wizard.castComboAt('bigExplosion', 0, 2.2, 0));
await ff(1.5);
s = await stats();
check('Ledakan Besar menghancurkan luas', s.moved > 150, `(moved=${s.moved})`);

await reset();
await ev(() => window.__wizard.castComboAt('quake', 0, 0, 0));
await ff(2.8);
s = await stats();
check('Gempa mengguncang desa', s.moved > 25, `(moved=${s.moved})`);

await reset();
await ev(() => window.__wizard.castComboAt('firestorm', 0, 0, 0));
await ff(2.5);
await sleep(500);
await page.screenshot({ path: OUT + '/screenshot-m3-efek.png' });
console.log('screenshot-m3-efek.png tersimpan');
await ff(1.0);
s = await stats();
check('Badai Api mengangkat puing', s.moved > 40, `(moved=${s.moved})`);

await reset();
await ev(() => window.__wizard.castComboAt('twinTornado', 0, 0, 0));
await ff(2.8);
s = await stats();
check('Tornado Kembar mengangkat puing', s.moved > 40, `(moved=${s.moved})`);

// ------------------------------------------------ tong merah berantai
await reset();
const barrels = await ev(() => window.__wizard.barrelPositions());
console.log('tong merah:', JSON.stringify(barrels));
check('tong merah tersebar', barrels.length >= 6, `(${barrels.length})`);
// dua tong merah berdekatan di depan menara batu -> harus berantai
await ev(() => window.__wizard.explodeAt(21.9, 0.7, -17.3));
await ff(1.6);
s = await stats();
check('tong merah meledak berantai', s.barrelsExploded >= 2,
  `(meledak=${s.barrelsExploded})`);

// ------------------------------------------------ bangunan lain bisa hancur
await reset();
await ev(() => window.__wizard.explodeAt(-27, 4, -20));
await ff(2.0);
s = await stats();
check('kincir angin bisa hancur', s.moved > 40, `(moved=${s.moved})`);
await reset();
await ev(() => window.__wizard.castComboAt('bigExplosion', 26, 3, -22));
await ff(2.0);
s = await stats();
check('menara batu bisa hancur', s.moved > 60, `(moved=${s.moved})`);
await reset();
await ev(() => window.__wizard.explodeAt(-25, 2.5, 16));
await ff(2.0);
s = await stats();
check('lumbung bisa hancur', s.moved > 40, `(moved=${s.moved})`);

console.log('error konsol:', errors.length ? errors : '(tidak ada)');
check('nol error konsol', errors.length === 0);
await browser.close();

console.log(`\n${pass} lulus, ${fail} gagal`);
console.log(fail === 0 ? 'VERIFIKASI M3 LULUS' : 'VERIFIKASI M3 GAGAL');
process.exit(fail === 0 ? 0 : 1);
