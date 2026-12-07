// Tes logika gestur pakai landmark sintetis (headless tidak punya kamera).
// Jalankan: node test-gesture.mjs
import {
  classifySpellGesture, classifyCombo, classifyTwoHandTechnique,
  fingersUp, makePose, makeTwoHandPose,
  GESTURE_TO_SPELL, COMBO_KEY_TO_SPELL, TECHNIQUE_KEY_TO_SPELL,
  TECHNIQUE_HOLD_MS, SPELL_LABELS,
  HoldTrigger, GestureCastController, drawSpellFx,
} from './gesture.js';

let pass = 0;
let fail = 0;
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else {
    fail++;
    console.log(`GAGAL ${name}: dapat ${JSON.stringify(got)}, mau ${JSON.stringify(want)}`);
  }
}

// ------------------------------------------------ klasifikasi pose dasar
const cases = [
  ['point', 'point'],
  ['pointloose', 'point'],   // jari tengah setengah menekuk tetap tunjuk
  ['palm', 'palm'],
  ['palm4', 'palm'],         // 4 jari tegak, jempol diselipkan
  ['peace', 'peace'],
  ['three', 'three'],        // telunjuk+tengah+manis
  ['fist', 'fist'],          // kepalan -> Petir (M3)
  ['thumbsup', 'thumbsup'],  // jempol ke atas -> Tumbuh (M3)
  ['rock', 'rock'],          // metal -> Es (M3)
  ['ok', 'ok'],              // OK -> Gravitasi (M3), bukan telapak
  ['heart', ''],             // finger heart bukan tunjuk, bukan OK
  ['claw', 'claw'],          // cakar -> Sabit Petir (M4)
  ['clawtight', 'fist'],     // cakar terlalu rapat terbaca kepalan
  ['clawopen', 'palm'],      // telapak hampir lurus terbaca telapak
  ['pistol', 'pistol'],      // pistol -> Api Hitam (M4)
  ['pointthumbmid', 'point'], // jempol setengah keluar tetap tunjuk
  ['shaka', 'shaka'],        // shaka -> Seribu Bayangan (M4)
  ['pinkyonly', ''],         // kelingking saja bukan shaka
];
for (const [kind, want] of cases) {
  check(`pose ${kind}`, classifySpellGesture(makePose(kind, 0.5, 0.75)), want);
}

// variasi posisi, skala, kemiringan, tangan kiri/kanan (mirror)
for (const [kind, want] of [
  ['point', 'point'], ['palm', 'palm'], ['peace', 'peace'],
  ['three', 'three'], ['fist', 'fist'], ['thumbsup', 'thumbsup'],
  ['rock', 'rock'], ['ok', 'ok'],
  ['claw', 'claw'], ['pistol', 'pistol'], ['shaka', 'shaka'],
]) {
  for (const tilt of [-35, -15, 20, 40]) {
    check(`${kind} miring ${tilt}`,
      classifySpellGesture(makePose(kind, 0.45, 0.8, 1, tilt)), want);
  }
  for (const s of [0.55, 1.6]) {
    check(`${kind} skala ${s}`,
      classifySpellGesture(makePose(kind, 0.5, 0.85, s)), want);
  }
  check(`${kind} mirror`,
    classifySpellGesture(makePose(kind, 0.55, 0.75, 1, 10, true)), want);
  check(`${kind} mirror miring`,
    classifySpellGesture(makePose(kind, 0.55, 0.8, 1, 40, true)), want);
  check(`${kind} pojok`,
    classifySpellGesture(makePose(kind, 0.2, 0.95, 0.8)), want);
}

// fingersUp sanity
check('fingersUp palm', fingersUp(makePose('palm', 0.5, 0.75)),
  [true, true, true, true, true]);
check('fingersUp peace jari 1-4',
  fingersUp(makePose('peace', 0.5, 0.75)).slice(1),
  [true, true, false, false]);
check('fingersUp fist jari 1-4',
  fingersUp(makePose('fist', 0.5, 0.75)).slice(1),
  [false, false, false, false]);
check('fingersUp three jari 1-4',
  fingersUp(makePose('three', 0.5, 0.75)).slice(1),
  [true, true, true, false]);
check('fingersUp rock jari 1-4',
  fingersUp(makePose('rock', 0.5, 0.75)).slice(1),
  [true, false, false, true]);

// ------------------------------------------------ mapping gestur -> spell
check('mapping point', GESTURE_TO_SPELL.point, 'fire');
check('mapping palm', GESTURE_TO_SPELL.palm, 'explosion');
check('mapping peace', GESTURE_TO_SPELL.peace, 'tornado');
check('mapping fist', GESTURE_TO_SPELL.fist, 'lightning');
check('mapping rock', GESTURE_TO_SPELL.rock, 'ice');
check('mapping three', GESTURE_TO_SPELL.three, 'wind');
check('mapping ok', GESTURE_TO_SPELL.ok, 'gravity');
check('mapping thumbsup', GESTURE_TO_SPELL.thumbsup, 'grow');
check('mapping claw', GESTURE_TO_SPELL.claw, 'clawBolt');
check('mapping pistol', GESTURE_TO_SPELL.pistol, 'blackFlame');
check('mapping shaka', GESTURE_TO_SPELL.shaka, 'shadowClones');
// semua spell hasil mapping punya label
for (const spell of Object.values(GESTURE_TO_SPELL)) {
  check(`label ${spell}`, typeof SPELL_LABELS[spell], 'string');
}

// ------------------------------------------------ combo dua tangan
check('combo dua telapak', classifyCombo('palm', 'palm'), 'bigExplosion');
check('combo dua kepalan', classifyCombo('fist', 'fist'), 'quake');
check('combo telapak+peace', classifyCombo('palm', 'peace'), 'firestorm');
check('combo peace+telapak (urutan balik)',
  classifyCombo('peace', 'palm'), 'firestorm');
check('combo dua peace', classifyCombo('peace', 'peace'), 'twinTornado');
check('bukan combo point+point', classifyCombo('point', 'point'), '');
check('bukan combo palm+fist', classifyCombo('palm', 'fist'), '');
check('bukan combo kosong', classifyCombo('palm', ''), '');
check('bukan combo dua kosong', classifyCombo('', ''), '');
for (const spell of Object.values(COMBO_KEY_TO_SPELL)) {
  check(`label combo ${spell}`, typeof SPELL_LABELS[spell], 'string');
}

// ------------------------------------------------ HoldTrigger: tahan 0,4 dtk
{
  const t = new HoldTrigger({ holdMs: 400, graceMs: 120 });
  check('tahan 0ms', t.feed('point', 0), null);
  check('tahan 200ms', t.feed('point', 200), null);
  check('tahan 399ms', t.feed('point', 399), null);
  check('tahan 400ms cast', t.feed('point', 400), 'fire');
  check('terus tahan tidak spam', t.feed('point', 800), null);
  check('terus tahan 2dtk tidak spam', t.feed('point', 2400), null);
  check('progres setelah cast', t.progress(2400), 1);
  check('lepas', t.feed('', 2500), null);
  check('lepas lama', t.feed('', 2700), null);
  check('tahan lagi awal', t.feed('point', 2800), null);
  check('tahan lagi 400ms cast', t.feed('point', 3200), 'fire');
}
{
  const t = new HoldTrigger({ holdMs: 400, graceMs: 120 });
  t.feed('point', 0);
  t.feed('point', 300);
  check('ganti gestur', t.feed('palm', 320), null);
  check('gestur baru 399ms', t.feed('palm', 719), null);
  check('gestur baru 400ms cast', t.feed('palm', 720), 'explosion');
}
{
  const t = new HoldTrigger({ holdMs: 400, graceMs: 120 });
  t.feed('peace', 0);
  t.feed('peace', 200);
  check('kedipan kosong 80ms', t.feed('', 280), null);
  check('balik setelah kedipan, total 400ms', t.feed('peace', 400), 'tornado');

  const t2 = new HoldTrigger({ holdMs: 400, graceMs: 120 });
  t2.feed('peace', 0);
  t2.feed('peace', 200);
  check('kosong lama', t2.feed('', 400), null);
  check('tahan ulang dari nol', t2.feed('peace', 450), null);
  check('tahan ulang 399ms', t2.feed('peace', 849), null);
  check('tahan ulang 400ms cast', t2.feed('peace', 850), 'tornado');
}
{
  const t = new HoldTrigger({ holdMs: 400, graceMs: 120 });
  check('progres kosong', t.progress(0), 0);
  t.feed('point', 1000);
  check('progres awal', t.progress(1000), 0);
  check('progres tengah', t.progress(1200), 0.5);
  check('progres penuh', t.progress(1400), 1);
}
{
  const t = new HoldTrigger({ holdMs: 400, graceMs: 120 });
  check('kosong terus', t.feed('', 0), null);
  check('kosong lama sekali', t.feed('', 5000), null);
}
{
  // HoldTrigger juga memetakan kunci combo
  const t = new HoldTrigger({ holdMs: 600, graceMs: 120 });
  check('combo tahan 599ms', t.feed('palm+palm', 0), null);
  check('combo tahan 600ms cast', t.feed('palm+palm', 600), 'bigExplosion');
}

// ------------------------------------------------ GestureCastController
const mk = () => new GestureCastController({
  singleHoldMs: 400, comboHoldMs: 600, graceMs: 120,
});
{
  // satu tangan seperti M2
  const c = mk();
  check('ctrl single awal', c.feed(['point'], 0), null);
  check('ctrl single 399ms', c.feed(['point'], 399), null);
  check('ctrl single cast', c.feed(['point'], 400),
    { spell: 'fire', combo: false });
  check('ctrl single tidak spam', c.feed(['point'], 900), null);
  check('ctrl mode single', c.mode, 'single');
  check('ctrl spell ditahan', c.currentSpell(), 'fire');
}
{
  // tangan kedua tidak dikenal tidak menghalangi single
  const c = mk();
  c.feed(['palm', ''], 0);
  check('ctrl single + tangan tak dikenal cast',
    c.feed(['palm', ''], 400), { spell: 'explosion', combo: false });
}
{
  // dua gestur sama bukan combo -> single
  const c = mk();
  c.feed(['point', 'point'], 0);
  check('ctrl point+point cast single',
    c.feed(['point', 'point'], 400), { spell: 'fire', combo: false });
}
{
  // dua gestur beda bukan combo -> tidak cast
  const c = mk();
  check('ctrl palm+fist awal', c.feed(['palm', 'fist'], 0), null);
  check('ctrl palm+fist 400ms tidak cast', c.feed(['palm', 'fist'], 400), null);
  check('ctrl palm+fist 2dtk tidak cast', c.feed(['palm', 'fist'], 2000), null);
  check('ctrl mode kosong', c.mode, '');
  check('ctrl spell kosong', c.currentSpell(), null);
}
{
  // combo mengalahkan single: dua telapak TIDAK meledak biasa di 400 ms,
  // Ledakan Besar di 600 ms, lalu tidak spam, dan single tidak ikut cast.
  const c = mk();
  check('combo awal', c.feed(['palm', 'palm'], 0), null);
  check('combo 400ms belum cast (single kalah)',
    c.feed(['palm', 'palm'], 400), null);
  check('combo 599ms belum cast', c.feed(['palm', 'palm'], 599), null);
  check('combo 600ms cast besar', c.feed(['palm', 'palm'], 600),
    { spell: 'bigExplosion', combo: true });
  check('combo terus tahan tidak spam', c.feed(['palm', 'palm'], 1500), null);
  check('ctrl mode combo', c.mode, 'combo');
  check('ctrl spell combo', c.currentSpell(), 'bigExplosion');
  check('progres combo penuh', c.progress(1500), 1);
  // lepas satu tangan: grace combo 120 ms, lalu single mulai dari nol,
  // tidak langsung cast (anti cast ganda)
  check('combo lepas satu tangan (grace)', c.feed(['palm'], 1600), null);
  check('single mulai setelah grace', c.feed(['palm'], 1750), null);
  check('single setelah combo 399ms', c.feed(['palm'], 2149), null);
  check('single setelah combo cast di 400ms', c.feed(['palm'], 2150),
    { spell: 'explosion', combo: false });
}
{
  // single 300 ms lalu tangan kedua datang membentuk combo:
  // hitungan single dibuang, combo butuh 600 ms penuh.
  const c = mk();
  c.feed(['palm'], 0);
  check('single 300ms', c.feed(['palm'], 300), null);
  check('combo mulai', c.feed(['palm', 'peace'], 320), null);
  check('combo 400ms dari awal single tidak cast',
    c.feed(['palm', 'peace'], 720), null);
  check('combo cast 600ms setelah combo mulai',
    c.feed(['palm', 'peace'], 920), { spell: 'firestorm', combo: true });
}
{
  // kedipan satu tangan di tengah combo tidak mereset
  const c = mk();
  c.feed(['fist', 'fist'], 0);
  c.feed(['fist', 'fist'], 300);
  check('combo kedipan satu tangan', c.feed(['fist'], 380), null);
  check('combo balik, cast di 600ms total',
    c.feed(['fist', 'fist'], 600), { spell: 'quake', combo: true });
}
{
  // combo bubar lama -> hitungan ulang dari nol
  const c = mk();
  c.feed(['peace', 'peace'], 0);
  c.feed(['peace', 'peace'], 300);
  check('combo bubar', c.feed([], 500), null);
  check('combo mulai lagi', c.feed(['peace', 'peace'], 600), null);
  check('combo ulang 599ms', c.feed(['peace', 'peace'], 1199), null);
  check('combo ulang cast', c.feed(['peace', 'peace'], 1200),
    { spell: 'twinTornado', combo: true });
}
{
  // progres combo di tengah
  const c = mk();
  c.feed(['palm', 'palm'], 1000);
  check('progres combo tengah', c.progress(1300), 0.5);
  check('progres combo awal', (() => { const c2 = mk(); c2.feed(['palm', 'palm'], 0); return c2.progress(0); })(), 0);
}

// ------------------------------------------------ teknik anime dua tangan
const handsOf = (kind, cx, cy, s) => makeTwoHandPose(kind, cx, cy, s)
  .map((lm) => ({ lm, gesture: classifySpellGesture(lm) }));
const techOf = (kind, cx, cy, s) =>
  classifyTwoHandTechnique(handsOf(kind, cx, cy, s));

check('teknik telapak berhadapan', techOf('palmsClose'), 'orbVortex');
check('teknik telapak berjauhan bukan teknik', techOf('palmsApart'), '');
check('teknik telapak terangkat', techOf('palmsHigh'), 'skyOrb');
check('teknik terangkat+dekat: Bola Langit menang',
  techOf('palmsHighClose'), 'skyOrb');
check('teknik telapak tidak sejajar bukan teknik', techOf('palmsUneven'), '');
check('teknik segitiga', techOf('triangle'), 'kiBeam');
check('teknik segitiga tanpa jempol bukan teknik',
  techOf('triangleIndexOnly'), '');
check('teknik menyilang X', techOf('crossX'), 'voidDome');
check('teknik menyamping berjauhan bukan X', techOf('crossFar'), '');
// variasi skala + posisi
for (const s of [0.7, 1.35]) {
  check(`teknik palmsClose skala ${s}`, techOf('palmsClose', 0.5, 0.55, s),
    'orbVortex');
  check(`teknik triangle skala ${s}`, techOf('triangle', 0.5, 0.55, s),
    'kiBeam');
  check(`teknik crossX skala ${s}`, techOf('crossX', 0.5, 0.55, s),
    'voidDome');
}
check('teknik palmsClose geser kiri', techOf('palmsClose', 0.32, 0.5),
  'orbVortex');
check('teknik triangle geser kanan', techOf('triangle', 0.66, 0.48), 'kiBeam');
check('teknik satu tangan saja',
  classifyTwoHandTechnique(handsOf('palmsClose').slice(0, 1)), '');
check('teknik landmark kosong',
  classifyTwoHandTechnique([{ lm: null, gesture: 'palm' },
    { lm: null, gesture: 'palm' }]), '');
for (const spell of Object.values(TECHNIQUE_KEY_TO_SPELL)) {
  check(`label teknik ${spell}`, typeof SPELL_LABELS[spell], 'string');
  check(`hold teknik ${spell}`, TECHNIQUE_HOLD_MS[spell] >= 600, true);
}

// ------------------------------------------------ controller: teknik anime
const feedHands = (c, kind, now) => {
  const hands = handsOf(kind);
  return c.feed(hands.map((h) => h.gesture), now, hands.map((h) => h.lm));
};
{
  // Bola Pusaran mengalahkan Ledakan Besar: di 600 ms belum cast,
  // cast di 900 ms, lalu tidak spam dan single tidak ikut cast.
  const c = mk();
  check('orb awal', feedHands(c, 'palmsClose', 0), null);
  check('orb 600ms belum cast (combo kalah)',
    feedHands(c, 'palmsClose', 600), null);
  check('orb 899ms belum cast', feedHands(c, 'palmsClose', 899), null);
  check('orb 900ms cast', feedHands(c, 'palmsClose', 900),
    { spell: 'orbVortex', combo: false, technique: true });
  check('orb terus tahan tidak spam', feedHands(c, 'palmsClose', 1800), null);
  check('ctrl mode technique', c.mode, 'technique');
  check('ctrl spell teknik', c.currentSpell(), 'orbVortex');
  // lepas satu tangan: single mulai dari nol setelah grace
  check('orb lepas satu tangan (grace)', c.feed(['palm'], 1900), null);
  check('single setelah orb mulai', c.feed(['palm'], 2050), null);
  check('single setelah orb 399ms', c.feed(['palm'], 2449), null);
  check('single setelah orb cast', c.feed(['palm'], 2450),
    { spell: 'explosion', combo: false });
}
{
  // Bola Langit mengalahkan Ledakan Besar juga
  const c = mk();
  feedHands(c, 'palmsHigh', 0);
  check('sky 600ms belum cast', feedHands(c, 'palmsHigh', 600), null);
  check('sky 900ms cast', feedHands(c, 'palmsHigh', 900),
    { spell: 'skyOrb', combo: false, technique: true });
}
{
  // segitiga Gelombang Ki (tahan 700 ms); dua pistol tanpa geometri
  // segitiga tidak cast apa pun (bukan Api Hitam)
  const c = mk();
  feedHands(c, 'triangle', 0);
  check('ki 699ms belum cast', feedHands(c, 'triangle', 699), null);
  check('ki 700ms cast', feedHands(c, 'triangle', 700),
    { spell: 'kiBeam', combo: false, technique: true });
  const c2 = mk();
  check('dua pistol awal', c2.feed(['pistol', 'pistol'], 0), null);
  check('dua pistol 400ms tidak cast',
    c2.feed(['pistol', 'pistol'], 400), null);
  check('dua pistol 2dtk tidak cast',
    c2.feed(['pistol', 'pistol'], 2000), null);
  check('dua pistol mode kosong', c2.mode, '');
}
{
  // menyilang X Ruang Hampa mengalahkan combo dua telapak
  const c = mk();
  feedHands(c, 'crossX', 0);
  check('void 600ms belum cast (combo kalah)',
    feedHands(c, 'crossX', 600), null);
  check('void 700ms cast', feedHands(c, 'crossX', 700),
    { spell: 'voidDome', combo: false, technique: true });
}
{
  // kedipan satu tangan di tengah teknik tidak mereset
  const c = mk();
  feedHands(c, 'palmsClose', 0);
  feedHands(c, 'palmsClose', 400);
  const one = handsOf('palmsClose')[0];
  check('orb kedipan satu tangan',
    c.feed([one.gesture], 480, [one.lm]), null);
  check('orb balik, cast di 900ms total', feedHands(c, 'palmsClose', 900),
    { spell: 'orbVortex', combo: false, technique: true });
}
{
  // teknik bubar lama -> hitungan ulang dari nol; progres teknik
  const c = mk();
  feedHands(c, 'triangle', 0);
  feedHands(c, 'triangle', 300);
  check('ki bubar', c.feed([], 600), null);
  check('ki mulai lagi', feedHands(c, 'triangle', 700), null);
  check('progres ki tengah', c.progress(1050), 0.5);
  check('ki ulang 699ms', feedHands(c, 'triangle', 1399), null);
  check('ki ulang cast', feedHands(c, 'triangle', 1400),
    { spell: 'kiBeam', combo: false, technique: true });
}
{
  // gestur anime satu tangan lewat jalur single
  for (const [g, spell] of [['claw', 'clawBolt'],
                            ['pistol', 'blackFlame'],
                            ['shaka', 'shadowClones']]) {
    const c = mk();
    c.feed([g], 0);
    check(`single ${g} 399ms`, c.feed([g], 399), null);
    check(`single ${g} cast`, c.feed([g], 400), { spell, combo: false });
  }
  // dua gestur anime beda bukan combo/teknik -> tidak cast
  const c = mk();
  check('claw+palm tidak cast', c.feed(['claw', 'palm'], 0), null);
  check('claw+palm 1dtk tidak cast', c.feed(['claw', 'palm'], 1000), null);
  const c2 = mk();
  check('pistol+point tidak cast', c2.feed(['pistol', 'point'], 0), null);
  check('pistol+point 1dtk tidak cast',
    c2.feed(['pistol', 'point'], 1000), null);
  // dua cakar sama -> single Sabit Petir
  const c3 = mk();
  c3.feed(['claw', 'claw'], 0);
  check('claw+claw cast single', c3.feed(['claw', 'claw'], 400),
    { spell: 'clawBolt', combo: false });
}

// ------------------------------------------------ drawSpellFx (ctx stub)
{
  let ops = 0;
  const grad = { addColorStop() { ops++; } };
  const stub = new Proxy({}, {
    get(_, prop) {
      if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
        return () => { ops++; return grad; };
      }
      return (...args) => { ops++; return undefined; };
    },
    set() { ops++; return true; },
  });
  const spells = ['fire', 'explosion', 'tornado', 'lightning', 'ice', 'wind',
    'gravity', 'grow', 'time', 'bigExplosion', 'quake', 'firestorm',
    'twinTornado', 'orbVortex', 'kiBeam', 'clawBolt', 'blackFlame',
    'skyOrb', 'voidDome', 'shadowClones'];
  for (const spell of spells) {
    ops = 0;
    let threw = false;
    try {
      drawSpellFx(stub, spell, 100, 100, 40, 0.8, 123456, 0.5);
      drawSpellFx(stub, spell, 100, 100, 40, 1, 123999, 0);
    } catch (e) {
      threw = true;
      console.log(`drawSpellFx ${spell} error:`, e.message);
    }
    check(`fx ${spell} menggambar`, !threw && ops > 20, true);
  }
  ops = 0;
  drawSpellFx(stub, null, 0, 0, 10, 1, 0);
  check('fx spell kosong tidak menggambar', ops, 0);
}

console.log(`\n${pass} lulus, ${fail} gagal`);
console.log(fail === 0 ? 'TES GESTUR LULUS' : 'TES GESTUR GAGAL');
process.exit(fail === 0 ? 0 : 1);
