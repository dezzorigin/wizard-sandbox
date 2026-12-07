// gesture.js — cast pakai gerakan tangan (milestone 2 + 3 + 4).
//
// Milestone 4 menambah teknik ala anime: gestur satu tangan baru
// (cakar, pistol, shaka) dan teknik dua tangan yang dikenali dari
// geometri landmark (telapak berhadapan dekat, segitiga ujung jari,
// telapak terangkat tinggi, pergelangan menyilang X).
//
// Dua bagian:
// 1. Logika murni (klasifikasi gestur satu tangan + combo dua tangan +
//    GestureCastController + pose sintetis + gambar efek spell).
//    Tanpa DOM, diuji test-gesture.mjs di node. Pendekatan klasifikasi
//    sama dengan TanganAjaib (~/workspace/tangan-ajaib/gestures.js):
//    jari tegak diuji dari sudut sendi PIP, bukan jarak ke pergelangan.
// 2. Glue browser: kamera + MediaPipe HandLandmarker (2 tangan) + panel
//    HUD + overlay efek spell di posisi tangan pada preview kamera.
//    Library dimuat malas dari CDN yang sama persis dengan TanganAjaib
//    (terbukti jalan di sana) hanya saat kamera dinyalakan; game tanpa
//    kamera tetap jalan penuh offline. Video diproses lokal, tidak
//    pernah diunggah.
//
// Koordinat landmark: ternormalisasi {x, y}, y membesar ke bawah,
// dalam ruang CERMIN (x sudah dibalik supaya cocok dengan preview mirror).

// ------------------------------------------------------------ logika murni

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Jarak 3D (z dari MediaPipe; pose sintetis lama z=0).
export function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
}

export function handSize(lm) {
  return dist(lm[0], lm[9]) + 1e-6;
}

// Titik tengah telapak (ruang cermin ternormalisasi).
export function palmCenter(lm) {
  let x = 0;
  let y = 0;
  for (const i of [0, 5, 9, 13, 17]) { x += lm[i].x; y += lm[i].y; }
  return { x: x / 5, y: y / 5 };
}

// Sendi tiap jari (selain jempol): [pangkal, ruas tengah, ujung].
const FINGER_JOINTS = [null, [5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
// Jari terhitung tegak kalau sudut di ruas tengah di atas nilai ini
// (lurus penuh ~180 derajat, setengah menekuk ~90-130). Sama dengan
// TanganAjaib setelah perbaikan metal.
export const EXTENDED_ANGLE_DEG = 140;

export function fingerAngle(lm, i) {
  const [mcp, pip, tip] = FINGER_JOINTS[i];
  // 3D: z ikut dihitung supaya jari menekuk ke arah kamera (cakar)
  // terbaca sudut menengah, bukan lurus/terlipat di proyeksi 2D.
  const v1x = lm[mcp].x - lm[pip].x;
  const v1y = lm[mcp].y - lm[pip].y;
  const v1z = (lm[mcp].z || 0) - (lm[pip].z || 0);
  const v2x = lm[tip].x - lm[pip].x;
  const v2y = lm[tip].y - lm[pip].y;
  const v2z = (lm[tip].z || 0) - (lm[pip].z || 0);
  const n1 = Math.hypot(v1x, v1y, v1z);
  const n2 = Math.hypot(v2x, v2y, v2z);
  if (n1 < 1e-9 || n2 < 1e-9) return 0;
  const cos = Math.max(-1, Math.min(1,
    (v1x * v2x + v1y * v2y + v1z * v2z) / (n1 * n2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** List 5 boolean: [jempol, telunjuk, tengah, manis, kelingking]. */
export function fingersUp(lm) {
  const up = [dist(lm[4], lm[17]) > dist(lm[3], lm[17])];
  for (let i = 1; i < 5; i++) {
    up.push(fingerAngle(lm, i) > EXTENDED_ANGLE_DEG);
  }
  return up;
}

// Jempol menyentuh ujung telunjuk (pose OK / finger heart).
function thumbTouchesIndex(lm) {
  return dist(lm[4], lm[8]) < 0.45 * handSize(lm);
}

// Jempol ke atas: ujung jempol jauh dari pergelangan dan jelas di atas
// pangkal telunjuk. Kepalan biasa gagal di kedua syarat ini (ujung
// jempolnya dekat pergelangan dan sejajar pangkal jari).
function isThumbsUp(lm) {
  const hs = handSize(lm);
  return dist(lm[4], lm[0]) > 1.5 * hs &&
    lm[4].y < lm[5].y - 0.38 * hs &&
    dist(lm[4], lm[17]) > dist(lm[3], lm[17]);
}

// Jempol benar-benar menjulur keluar (pistol/shaka), bukan diselipkan
// menahan jari lain (tunjuk biasa). Uji fingersUp[0] terlalu lemah
// untuk membedakan ini, jadi pakai jarak ujung jempol ke pergelangan.
function thumbExtended(lm) {
  return dist(lm[4], lm[0]) > 1.65 * handSize(lm);
}

// Cakar: keempat jari setengah menekuk (sudut PIP 3D menengah),
// tidak ada yang lurus penuh, tidak ada yang terlipat rapat, dan
// ujung jari tidak menempel telapak (beda dari kepalan rapat).
// Telapak harus dibuka lebar; telapak setengah menekuk terbaca cakar.
function isClaw(lm) {
  const angles = [1, 2, 3, 4].map((i) => fingerAngle(lm, i));
  const inRange = angles.filter((a) => a >= 75 && a <= 138).length;
  if (inRange < 3) return false;
  if (angles.some((a) => a > 142 || a < 48)) return false;
  const pc = palmCenter(lm);
  const meanTip = [8, 12, 16, 20]
    .reduce((sum, i) => sum + dist3(lm[i], pc), 0) / 4;
  return meanTip > 0.8 * handSize(lm);
}

/**
 * Klasifikasi satu tangan untuk spell:
 * 'point' (tunjuk) | 'palm' (telapak) | 'peace' | 'fist' (kepalan) |
 * 'rock' (metal) | 'three' (tiga jari) | 'ok' | 'thumbsup' |
 * 'claw' (cakar) | 'pistol' | 'shaka' | ''.
 * Telapak diterima bila 4 jari tegak (jempol bebas). OK dicek duluan:
 * jempol menyentuh telunjuk + 3 jari lain tegak. Finger heart (sentuh,
 * jari lain menekuk) tetap '' supaya tidak ikut ter-cast.
 * Pistol = tunjuk + jempol menjulur; tunjuk biasa jempolnya diselipkan.
 * Shaka = jempol + kelingking menjulur, jari lain menekuk.
 */
export function classifySpellGesture(lm) {
  const up = fingersUp(lm);
  const [, index, middle, ring, pinky] = up;
  const touch = thumbTouchesIndex(lm);
  if (touch && middle && ring && pinky) return 'ok';
  if (index && middle && ring && pinky) return touch ? '' : 'palm';
  if (index && middle && ring && !pinky) return 'three';
  if (index && middle && !ring && !pinky) return 'peace';
  if (index && !middle && !ring && pinky) return 'rock';
  if (isClaw(lm)) return 'claw';
  if (index && !middle && !ring && !pinky) {
    if (touch) return '';
    return thumbExtended(lm) ? 'pistol' : 'point';
  }
  if (!index && !middle && !ring && pinky) {
    return thumbExtended(lm) ? 'shaka' : '';
  }
  if (!index && !middle && !ring && !pinky) {
    return isThumbsUp(lm) ? 'thumbsup' : 'fist';
  }
  return '';
}

export const GESTURE_TO_SPELL = {
  point: 'fire',
  palm: 'explosion',
  peace: 'tornado',
  fist: 'lightning',
  rock: 'ice',
  three: 'wind',
  ok: 'gravity',
  thumbsup: 'grow',
  // teknik anime satu tangan (M4)
  claw: 'clawBolt',
  pistol: 'blackFlame',
  shaka: 'shadowClones',
  // 'time' (Waktu) keyboard-only: gestur andal sudah habis.
};

// Combo dua tangan: kunci = dua gestur diurutkan, digabung '+'.
export const COMBO_KEY_TO_SPELL = {
  'palm+palm': 'bigExplosion',
  'fist+fist': 'quake',
  'palm+peace': 'firestorm',
  'peace+peace': 'twinTornado',
};

export function comboKeyOf(g1, g2) {
  if (!g1 || !g2) return '';
  const key = [g1, g2].sort().join('+');
  return COMBO_KEY_TO_SPELL[key] ? key : '';
}

/** Nama spell combo dari dua gestur, atau '' bila bukan combo. */
export function classifyCombo(g1, g2) {
  const key = comboKeyOf(g1, g2);
  return key ? COMBO_KEY_TO_SPELL[key] : '';
}

// Teknik anime dua tangan (M4): dikenali dari GEOMETRI landmark kedua
// tangan, bukan cuma label gestur. Kunci teknik = nama spell-nya.
// Presedensi (yang dicek duluan menang):
//   1. kiBeam    segitiga: ujung telunjuk bersentuhan DAN ujung jempol
//                bersentuhan, pergelangan berjauhan membentuk bingkai.
//   2. voidDome  menyilang X: pergelangan berdekatan, ujung jari tengah
//                kedua tangan menunjuk ke arah berlawanan (menyamping).
//   3. skyOrb    dua telapak terangkat tinggi (pergelangan di sepertiga
//                atas frame) — mengalahkan Ledakan Besar & Bola Pusaran.
//   4. orbVortex dua telapak berdekatan seperti memegang bola (jarak
//                pusat telapak < 2x ukuran tangan, tinggi sejajar) —
//                mengalahkan Ledakan Besar; telapak berjauhan tetap
//                Ledakan Besar.
// Teknik mengalahkan combo dan single selama posenya terlihat.
export const TECHNIQUE_KEY_TO_SPELL = {
  orbVortex: 'orbVortex',
  kiBeam: 'kiBeam',
  skyOrb: 'skyOrb',
  voidDome: 'voidDome',
};

// Lama tahan tiap teknik (ms): makin OP makin lama charging-nya.
export const TECHNIQUE_HOLD_MS = {
  orbVortex: 900,
  kiBeam: 700,
  skyOrb: 900,
  voidDome: 700,
};

export const TECHNIQUE_GESTURE_LABELS = {
  orbVortex: 'Dua telapak berhadapan',
  kiBeam: 'Segitiga dua tangan',
  skyOrb: 'Dua telapak terangkat',
  voidDome: 'Tangan menyilang X',
};

/**
 * Klasifikasi teknik dua tangan dari landmark.
 * hands: [{ lm, gesture }, { lm, gesture }] (ruang cermin).
 * Mengembalikan kunci teknik atau ''.
 */
export function classifyTwoHandTechnique(hands) {
  if (!hands || hands.length !== 2) return '';
  const [a, b] = hands;
  if (!a.lm || !b.lm) return '';
  const avgHs = (handSize(a.lm) + handSize(b.lm)) / 2;

  // 1. segitiga: kedua pasang ujung jari bersentuhan, bingkai terbuka
  if (dist(a.lm[8], b.lm[8]) < 0.6 * avgHs &&
      dist(a.lm[4], b.lm[4]) < 0.6 * avgHs &&
      dist(a.lm[0], b.lm[0]) > 1.1 * avgHs &&
      fingerAngle(a.lm, 1) > 115 && fingerAngle(b.lm, 1) > 115 &&
      thumbExtended(a.lm) && thumbExtended(b.lm)) {
    return 'kiBeam';
  }

  // 2. menyilang X: pergelangan dekat, jari menunjuk menyamping berlawanan
  const dxA = a.lm[12].x - a.lm[0].x;
  const dxB = b.lm[12].x - b.lm[0].x;
  const fingersOpen = (lm) =>
    fingersUp(lm).slice(1).filter(Boolean).length >= 3;
  if (dist(a.lm[0], b.lm[0]) < 1.7 * avgHs &&
      dxA * dxB < 0 &&
      Math.abs(dxA) > 0.6 * avgHs && Math.abs(dxB) > 0.6 * avgHs &&
      fingersOpen(a.lm) && fingersOpen(b.lm)) {
    return 'voidDome';
  }

  const bothPalm = a.gesture === 'palm' && b.gesture === 'palm';
  if (bothPalm) {
    // 3. dua telapak terangkat tinggi
    if (a.lm[0].y < 0.34 && b.lm[0].y < 0.34) return 'skyOrb';
    // 4. dua telapak berdekatan seperti memegang bola
    if (dist(palmCenter(a.lm), palmCenter(b.lm)) < 2.0 * avgHs &&
        Math.abs(a.lm[0].y - b.lm[0].y) < 1.3 * avgHs) {
      return 'orbVortex';
    }
  }
  return '';
}

export const GESTURE_LABELS = {
  point: 'Tunjuk',
  palm: 'Telapak terbuka',
  peace: 'Peace',
  fist: 'Kepalan',
  rock: 'Metal',
  three: 'Tiga jari',
  ok: 'OK',
  thumbsup: 'Jempol ke atas',
  claw: 'Cakar',
  pistol: 'Pistol',
  shaka: 'Shaka',
};

export const COMBO_GESTURE_LABELS = {
  'palm+palm': 'Dua telapak',
  'fist+fist': 'Dua kepalan',
  'palm+peace': 'Telapak + peace',
  'peace+peace': 'Dua peace',
};

export const SPELL_LABELS = {
  fire: 'Api',
  explosion: 'Ledakan',
  tornado: 'Tornado',
  lightning: 'Petir',
  ice: 'Es',
  wind: 'Angin',
  gravity: 'Gravitasi',
  grow: 'Tumbuh',
  time: 'Waktu',
  bigExplosion: 'Ledakan Besar',
  quake: 'Gempa',
  firestorm: 'Badai Api',
  twinTornado: 'Tornado Kembar',
  // teknik anime (M4), nama orisinal terinspirasi
  orbVortex: 'Bola Pusaran',
  kiBeam: 'Gelombang Ki',
  clawBolt: 'Sabit Petir',
  blackFlame: 'Api Hitam',
  skyOrb: 'Bola Langit',
  voidDome: 'Ruang Hampa',
  shadowClones: 'Seribu Bayangan',
};

// Warna aura/efek tiap spell (dipakai overlay kamera + viewmodel 3D).
export const SPELL_COLORS = {
  fire: '#ff8a30',
  explosion: '#ffb347',
  tornado: '#bfe3e0',
  lightning: '#ffe95e',
  ice: '#7fd4ff',
  wind: '#cfe8c8',
  gravity: '#b388eb',
  grow: '#7ed957',
  time: '#8ab6ff',
  bigExplosion: '#ff6a26',
  quake: '#d9a05b',
  firestorm: '#ff7a3c',
  twinTornado: '#a8d8e8',
  orbVortex: '#5ec8ff',
  kiBeam: '#7ef0d4',
  clawBolt: '#c9a0ff',
  blackFlame: '#8a4dff',
  skyOrb: '#ffd95e',
  voidDome: '#6a5adf',
  shadowClones: '#9ad1ff',
};

const KEY_TO_SPELL = {
  ...GESTURE_TO_SPELL, ...COMBO_KEY_TO_SPELL, ...TECHNIQUE_KEY_TO_SPELL,
};

/**
 * Pemicu tahan: kunci (gestur atau combo) yang sama ditahan stabil
 * selama holdMs akan memicu cast SEKALI. Untuk cast lagi, kunci harus
 * dilepas (kosong lebih lama dari graceMs) atau diganti. Frame kosong
 * singkat (kedipan deteksi) di bawah graceMs tidak mereset hitungan.
 *
 * feed(key, nowMs) -> nama spell bila cast terpanggil, selain itu null.
 */
export class HoldTrigger {
  constructor({ holdMs = 400, graceMs = 120 } = {}) {
    this.holdMs = holdMs;
    this.graceMs = graceMs;
    this.gesture = '';
    this.since = 0;
    this.lastSeen = 0;
    this.fired = false;
  }

  reset() {
    this.gesture = '';
    this.fired = false;
  }

  feed(gesture, nowMs) {
    if (gesture && gesture === this.gesture) {
      this.lastSeen = nowMs;
    } else if (!gesture && this.gesture &&
               nowMs - this.lastSeen <= this.graceMs) {
      // kedipan deteksi: anggap masih menahan kunci yang sama
    } else {
      this.gesture = gesture || '';
      this.since = nowMs;
      this.lastSeen = nowMs;
      this.fired = false;
    }
    if (this.gesture && !this.fired &&
        nowMs - this.since >= this.holdMs) {
      this.fired = true;
      return KEY_TO_SPELL[this.gesture] || null;
    }
    return null;
  }

  /** 0..1 untuk bar progres HUD. */
  progress(nowMs) {
    if (!this.gesture) return 0;
    if (this.fired) return 1;
    return Math.min(1, Math.max(0, (nowMs - this.since) / this.holdMs));
  }
}

/**
 * Pengendali cast gestur satu + dua tangan + teknik anime.
 *
 * feed(gestures, nowMs, landmarks): gestures = array gestur tiap tangan
 * terdeteksi ('' untuk tangan yang terlihat tapi gesturnya tidak
 * dikenal); landmarks = array landmark sejajar (boleh null, untuk
 * deteksi teknik dua tangan dari geometri).
 * Mengembalikan { spell, combo } saat cast terpanggil (teknik:
 * { spell, combo: false, technique: true }), selain itu null.
 *
 * Aturan:
 * - Pose teknik dua tangan (geometri) -> jalur teknik (tahan sesuai
 *   TECHNIQUE_HOLD_MS) dan jalur combo+single dimatikan selama pose
 *   terlihat: teknik selalu menang (dua telapak berdekatan tidak
 *   meledak besar dulu, dua telapak terangkat tidak meledak biasa).
 * - Dua gestur membentuk combo -> jalur combo (tahan 600 ms) dan jalur
 *   single dimatikan selama combo terlihat, jadi combo selalu
 *   mengalahkan single (dua telapak tidak meledak biasa di 400 ms).
 * - Satu gestur dikenal (tangan lain tidak ada / tidak dikenal), atau
 *   dua tangan gestur sama tapi bukan combo -> jalur single (400 ms).
 * - Dua gestur beda yang bukan combo/teknik -> tidak cast apa pun.
 * - Setelah combo/teknik cast, single harus ditahan ulang dari nol,
 *   jadi tidak ada cast ganda. Kedipan deteksi di bawah graceMs
 *   tidak mereset hitungan jalur mana pun.
 */
export class GestureCastController {
  constructor({ singleHoldMs = 400, comboHoldMs = 600, graceMs = 120 } = {}) {
    this.single = new HoldTrigger({ holdMs: singleHoldMs, graceMs });
    this.combo = new HoldTrigger({ holdMs: comboHoldMs, graceMs });
    this.technique = new HoldTrigger({ holdMs: 700, graceMs });
    this.graceMs = graceMs;
    this.mode = '';        // 'single' | 'combo' | 'technique' | ''
    this.key = '';         // gestur / kunci combo / kunci teknik ditahan
    this.lastComboKey = '';
    this.lastComboSeen = -Infinity;
    this.lastTechniqueKey = '';
    this.lastTechniqueSeen = -Infinity;
  }

  reset() {
    this.single.reset();
    this.combo.reset();
    this.technique.reset();
    this.mode = '';
    this.key = '';
    this.lastComboKey = '';
    this.lastComboSeen = -Infinity;
    this.lastTechniqueKey = '';
    this.lastTechniqueSeen = -Infinity;
  }

  feed(gestures, nowMs, landmarks = null) {
    const known = gestures.filter(Boolean);

    // --- jalur teknik dua tangan (geometri landmark) ---
    let techniqueKey = '';
    if (landmarks && landmarks.length === 2 &&
        landmarks[0] && landmarks[1]) {
      techniqueKey = classifyTwoHandTechnique([
        { lm: landmarks[0], gesture: gestures[0] || '' },
        { lm: landmarks[1], gesture: gestures[1] || '' },
      ]);
    }
    if (techniqueKey) {
      this.lastTechniqueKey = techniqueKey;
      this.lastTechniqueSeen = nowMs;
    } else if (this.lastTechniqueKey &&
               nowMs - this.lastTechniqueSeen <= this.graceMs) {
      // pose kedip hilang sesaat (satu tangan lepas / jarak goyang)
      techniqueKey = this.lastTechniqueKey;
    } else {
      this.lastTechniqueKey = '';
    }
    if (techniqueKey) {
      this.single.reset();
      this.combo.reset();
      this.lastComboKey = '';
      this.mode = 'technique';
      this.key = techniqueKey;
      this.technique.holdMs = TECHNIQUE_HOLD_MS[techniqueKey] || 700;
      const spell = this.technique.feed(techniqueKey, nowMs);
      return spell ? { spell, combo: false, technique: true } : null;
    }
    this.technique.reset();

    // --- jalur combo dua tangan ---
    let comboKey = known.length === 2 ? comboKeyOf(known[0], known[1]) : '';
    if (comboKey) {
      this.lastComboKey = comboKey;
      this.lastComboSeen = nowMs;
    } else if (this.lastComboKey &&
               nowMs - this.lastComboSeen <= this.graceMs &&
               known.length <= 1 &&
               (known.length === 0 ||
                this.lastComboKey.split('+').includes(known[0]))) {
      // satu tangan kedip hilang sesaat di tengah combo: combo lanjut
      comboKey = this.lastComboKey;
    } else {
      this.lastComboKey = '';
    }

    if (comboKey) {
      this.single.reset();
      this.mode = 'combo';
      this.key = comboKey;
      const spell = this.combo.feed(comboKey, nowMs);
      return spell ? { spell, combo: true } : null;
    }

    this.combo.reset();
    let g = '';
    if (known.length === 1) g = known[0];
    else if (known.length === 2 && known[0] === known[1] &&
             known[0] !== 'pistol') g = known[0];
    // dua pistol sengaja tidak cast: itu percobaan segitiga Gelombang
    // Ki yang geometrinya meleset, jangan berubah jadi Api Hitam.
    this.mode = g ? 'single' : '';
    this.key = g;
    const spell = this.single.feed(g, nowMs);
    return spell ? { spell, combo: false } : null;
  }

  progress(nowMs) {
    if (this.mode === 'technique') return this.technique.progress(nowMs);
    if (this.mode === 'combo') return this.combo.progress(nowMs);
    if (this.mode === 'single') return this.single.progress(nowMs);
    return 0;
  }

  /** Spell yang sedang ditahan (untuk label + aura), atau null. */
  currentSpell() {
    return this.key ? (KEY_TO_SPELL[this.key] || null) : null;
  }
}

// ---------------------------------------------------------- pose sintetis ---
// Fixture untuk tes (pola yang sama dengan TanganAjaib): pose dibangun
// dalam frame lokal (a = sepanjang jari, b = menyamping), lalu diputar
// dan diskalakan ke koordinat ternormalisasi.

function localPose(kind) {
  const open = [
    [0, 0],
    [0.05, -0.035], [0.10, -0.06], [0.14, -0.085], [0.18, -0.105],
    [0.10, -0.02], [0.16, -0.02], [0.215, -0.02], [0.27, -0.02],
    [0.105, 0], [0.175, 0], [0.235, 0], [0.295, 0],
    [0.10, 0.02], [0.165, 0.02], [0.22, 0.02], [0.275, 0.02],
    [0.095, 0.045], [0.15, 0.045], [0.20, 0.045], [0.245, 0.045],
  ];
  const folded = {
    6: [0.12, -0.02], 7: [0.09, -0.02], 8: [0.05, -0.02],
    10: [0.125, 0], 11: [0.095, 0], 12: [0.05, 0],
    14: [0.12, 0.02], 15: [0.09, 0.02], 16: [0.045, 0.02],
    18: [0.115, 0.045], 19: [0.085, 0.045], 20: [0.04, 0.045],
  };
  const pose = open.map((p) => [...p]);
  const thumbTucked = { 2: [0.07, -0.06], 3: [0.10, -0.075], 4: [0.12, -0.085] };
  const indexUp = { 6: [0.16, -0.02], 7: [0.215, -0.02], 8: [0.27, -0.02] };
  const middleUp = { 10: [0.175, 0], 11: [0.235, 0], 12: [0.295, 0] };
  const ringUp = { 14: [0.165, 0.02], 15: [0.22, 0.02], 16: [0.275, 0.02] };
  const pinkyUp = { 18: [0.15, 0.045], 19: [0.20, 0.045], 20: [0.245, 0.045] };

  if (kind === 'palm') return pose;
  if (kind === 'palm4') {
    // 4 jari tegak, jempol diselipkan melintang telapak
    Object.assign(pose, { 2: [0.06, -0.03], 3: [0.08, 0.005], 4: [0.09, 0.035] });
    return pose;
  }
  if (kind === 'point') {
    Object.assign(pose, folded, thumbTucked, indexUp);
    return pose;
  }
  if (kind === 'pointloose') {
    // tunjuk dengan jari tengah hanya setengah menekuk (sudut ~110 derajat)
    Object.assign(pose, folded, thumbTucked, indexUp, {
      10: [0.175, 0], 11: [0.205, 0.025], 12: [0.20, 0.06],
    });
    return pose;
  }
  if (kind === 'peace') {
    Object.assign(pose, folded, thumbTucked, indexUp, middleUp);
    return pose;
  }
  if (kind === 'three') {
    Object.assign(pose, folded, thumbTucked, indexUp, middleUp, ringUp);
    return pose;
  }
  if (kind === 'fist') {
    Object.assign(pose, folded, thumbTucked);
    return pose;
  }
  if (kind === 'thumbsup') {
    // jari menekuk, jempol tegak ke atas jauh dari pergelangan
    Object.assign(pose, folded, {
      2: [0.07, -0.055], 3: [0.13, -0.065], 4: [0.20, -0.07],
    });
    return pose;
  }
  if (kind === 'rock') {
    Object.assign(pose, folded, thumbTucked, indexUp, pinkyUp);
    return pose;
  }
  if (kind === 'ok') {
    // jempol & telunjuk bersentuhan, 3 jari lain tegak
    Object.assign(pose, folded, indexUp, middleUp, ringUp, pinkyUp, {
      2: [0.13, -0.06], 3: [0.19, -0.045], 4: [0.24, -0.03],
    });
    return pose;
  }
  if (kind === 'heart') {
    // finger heart: jempol & telunjuk bersentuhan, jari lain menekuk
    Object.assign(pose, folded, indexUp, {
      2: [0.13, -0.06], 3: [0.19, -0.045], 4: [0.24, -0.03],
    });
    return pose;
  }
  // --- teknik anime (M4); koordinat ketiga = z (negatif = ke kamera)
  const thumbOut = { 2: [0.07, -0.055], 3: [0.13, -0.065], 4: [0.20, -0.07] };
  if (kind === 'pistol') {
    // telunjuk tegak + jempol menjulur, jari lain menekuk
    Object.assign(pose, folded, thumbOut, indexUp);
    return pose;
  }
  if (kind === 'pointthumbmid') {
    // tunjuk dengan jempol setengah keluar: tetap tunjuk, bukan pistol
    Object.assign(pose, folded, indexUp, {
      2: [0.065, -0.05], 3: [0.105, -0.065], 4: [0.145, -0.075],
    });
    return pose;
  }
  if (kind === 'shaka') {
    // jempol + kelingking menjulur, jari tengah menekuk
    Object.assign(pose, folded, thumbOut, pinkyUp);
    return pose;
  }
  if (kind === 'pinkyonly') {
    // kelingking saja, jempol diselipkan: bukan shaka, bukan apa-apa
    Object.assign(pose, folded, thumbTucked, pinkyUp);
    return pose;
  }
  if (kind === 'claw') {
    // cakar: empat jari setengah menekuk ke arah kamera (sudut ~118)
    Object.assign(pose, {
      2: [0.06, -0.045, 0], 3: [0.10, -0.065, -0.01], 4: [0.13, -0.08, -0.02],
      6: [0.155, -0.02, 0], 7: [0.195, -0.02, -0.028], 8: [0.19, -0.02, -0.065],
      10: [0.17, 0, 0], 11: [0.215, 0, -0.03], 12: [0.21, 0, -0.068],
      14: [0.16, 0.02, 0], 15: [0.20, 0.02, -0.028], 16: [0.195, 0.02, -0.062],
      18: [0.145, 0.045, 0], 19: [0.18, 0.045, -0.024], 20: [0.175, 0.045, -0.055],
    });
    return pose;
  }
  if (kind === 'clawtight') {
    // cakar terlalu rapat (sudut ~52): terbaca kepalan
    Object.assign(pose, folded, thumbTucked, {
      6: [0.15, -0.02, 0], 7: [0.17, -0.02, -0.035], 8: [0.115, -0.02, -0.045],
      10: [0.16, 0, 0], 11: [0.185, 0, -0.035], 12: [0.125, 0, -0.045],
      14: [0.155, 0.02, 0], 15: [0.175, 0.02, -0.035], 16: [0.12, 0.02, -0.045],
      18: [0.14, 0.045, 0], 19: [0.16, 0.045, -0.03], 20: [0.11, 0.045, -0.04],
    });
    return pose;
  }
  if (kind === 'clawopen') {
    // telapak hampir lurus penuh (sudut ~152): terbaca telapak
    Object.assign(pose, {
      6: [0.16, -0.02, 0], 7: [0.215, -0.02, -0.014], 8: [0.265, -0.02, -0.055],
      10: [0.175, 0, 0], 11: [0.235, 0, -0.014], 12: [0.29, 0, -0.055],
      14: [0.165, 0.02, 0], 15: [0.22, 0.02, -0.014], 16: [0.27, 0.02, -0.052],
      18: [0.15, 0.045, 0], 19: [0.20, 0.045, -0.012], 20: [0.24, 0.045, -0.048],
    });
    return pose;
  }
  throw new Error(`pose tidak dikenal: ${kind}`);
}

export function makePose(kind, cx, cy, s = 1, tiltDeg = 0, mirror = false) {
  const phi = (tiltDeg * Math.PI) / 180;
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  return localPose(kind).map(([a, b, c]) => {
    const bb = mirror ? -b : b;
    return {
      x: cx + s * (a * sin + bb * cos),
      y: cy + s * (-a * cos + bb * sin),
      z: s * (c || 0),
    };
  });
}

// Fixture dua tangan untuk teknik anime: mengembalikan [lmA, lmB]
// dalam ruang cermin di sekitar pusat (cx, cy).
export function makeTwoHandPose(kind, cx = 0.5, cy = 0.55, s = 1) {
  const mirrorX = (lm) => lm.map((p) => ({ x: 2 * cx - p.x, y: p.y, z: p.z }));
  const shiftTo = (lm, idx, tx, ty) => {
    const dx = tx - lm[idx].x;
    const dy = ty - lm[idx].y;
    return lm.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));
  };
  switch (kind) {
    case 'palmsClose': {
      // dua telapak berdekatan seperti memegang bola
      const a = makePose('palm', cx - 0.06 * s, cy + 0.12 * s, s, 12);
      const b = makePose('palm', cx + 0.06 * s, cy + 0.12 * s, s, -12, true);
      return [a, b];
    }
    case 'palmsApart': {
      const a = makePose('palm', cx - 0.20 * s, cy + 0.12 * s, s, 0);
      const b = makePose('palm', cx + 0.20 * s, cy + 0.12 * s, s, 0, true);
      return [a, b];
    }
    case 'palmsHigh': {
      const a = makePose('palm', cx - 0.16 * s, 0.30, s, 0);
      const b = makePose('palm', cx + 0.16 * s, 0.30, s, 0, true);
      return [a, b];
    }
    case 'palmsHighClose': {
      const a = makePose('palm', cx - 0.05 * s, 0.28, s, 10);
      const b = makePose('palm', cx + 0.05 * s, 0.28, s, -10, true);
      return [a, b];
    }
    case 'palmsUneven': {
      // satu telapak tinggi, satu rendah: bukan teknik, jatuh ke combo
      const a = makePose('palm', cx - 0.05 * s, 0.30, s, 0);
      const b = makePose('palm', cx + 0.05 * s, cy + 0.12 * s, s, 0, true);
      return [a, b];
    }
    case 'triangle': {
      // segitiga: ujung telunjuk bertemu di atas, ujung jempol di bawah.
      // Kemiringan dipilih supaya kedua ujung tepat di garis tengah,
      // lalu tangan kedua adalah cerminnya.
      const a = shiftTo(makePose('pistol', 0, 0, 1.15 * s, -35.5),
        8, cx, cy - 0.055 * s);
      return [a, mirrorX(a)];
    }
    case 'triangleIndexOnly': {
      // ujung telunjuk bertemu tapi jempol diselipkan: bukan segitiga
      const a = shiftTo(makePose('point', 0, 0, 1.15 * s, -20),
        8, cx, cy - 0.05 * s);
      return [a, mirrorX(a)];
    }
    case 'crossX': {
      // pergelangan berdekatan, jari menunjuk menyamping berlawanan
      const a = makePose('palm', cx - 0.035 * s, cy + 0.07 * s, s, 72);
      const b = makePose('palm', cx + 0.035 * s, cy + 0.07 * s, s, -72, true);
      return [a, b];
    }
    case 'crossFar': {
      // jari menyamping tapi pergelangan berjauhan: bukan X
      const a = makePose('palm', cx - 0.22 * s, cy + 0.07 * s, s, 72);
      const b = makePose('palm', cx + 0.22 * s, cy + 0.07 * s, s, -72, true);
      return [a, b];
    }
    default:
      throw new Error(`pose dua tangan tidak dikenal: ${kind}`);
  }
}

// ------------------------------------------------- efek spell di tangan ---
// Digambar di canvas preview kamera, di sekitar telapak. Intensitas
// 0..1 mengikuti progres tahan; flash 0..1 kilatan saat cast.
// Murni canvas 2D (tanpa DOM) supaya bisa diuji dengan ctx stub.

function seeded(i) {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

function glow(ctx, cx, cy, r, color, alpha) {
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function risingParticles(ctx, cx, cy, r, color, intensity, nowMs, count, spread) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const phase = (nowMs * 0.00045 * (0.7 + seeded(i) * 0.7) + seeded(i + 50)) % 1;
    const x = cx + (seeded(i + 100) - 0.5) * 2 * r * spread * (1 - phase * 0.45)
      + Math.sin(nowMs * 0.006 + i * 2.1) * r * 0.08;
    const y = cy + r * 0.25 - phase * r * 1.7;
    const rad = Math.max(0.6, r * 0.13 * (1 - phase) * (0.5 + intensity));
    ctx.globalAlpha = (1 - phase) * 0.85 * intensity;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function rings(ctx, cx, cy, r, color, intensity, nowMs, count, shrink) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  for (let i = 0; i < count; i++) {
    const phase = (nowMs * 0.0009 + i / count) % 1;
    const rad = shrink
      ? r * (1.25 - phase * 0.95)
      : r * (0.3 + phase * 1.05);
    ctx.globalAlpha = (shrink ? phase : 1 - phase) * 0.8 * intensity;
    ctx.lineWidth = 2 + 3 * intensity;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1, rad), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function swirlArcs(ctx, cx, cy, r, color, intensity, nowMs, layers) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (let i = 0; i < layers; i++) {
    const rad = r * (0.45 + i * 0.34);
    const start = nowMs * 0.011 * (i % 2 ? -1 : 1) + i * 2.1;
    ctx.globalAlpha = (0.95 - i * 0.22) * intensity;
    ctx.lineWidth = 3.5 - i * 0.7;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, start, start + Math.PI * 1.25);
    ctx.stroke();
  }
  ctx.restore();
}

function lightningBolt(ctx, cx, cy, r, intensity, nowMs,
                       stroke = '#fff7b0', shadow = '#ffe95e', bolts = 2) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = stroke;
  ctx.shadowColor = shadow;
  ctx.shadowBlur = 14 * intensity;
  ctx.lineCap = 'round';
  // ganti bentuk retakan tiap ~70 ms supaya terasa menyambar
  const tick = Math.floor(nowMs / 70);
  for (let bolt = 0; bolt < bolts; bolt++) {
    let x = cx + (seeded(tick * 7 + bolt) - 0.5) * r * 0.7;
    let y = cy - r * 1.9;
    ctx.lineWidth = bolt === 0 ? 3.2 : 1.6;
    ctx.globalAlpha = (bolt === 0 ? 0.95 : 0.6) * intensity;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 6;
    for (let s = 1; s <= segs; s++) {
      const t = s / segs;
      x = cx + (seeded(tick * 13 + bolt * 31 + s) - 0.5) * r * 0.85 * (1 - t * 0.6);
      y = cy - r * 1.9 + t * r * 1.9;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function sparkles(ctx, cx, cy, r, color, intensity, nowMs, count) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = seeded(i + 7) * Math.PI * 2 + nowMs * 0.0006;
    const d = r * (0.35 + seeded(i + 21) * 0.85);
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d - r * 0.15;
    const s = r * 0.16 * (0.6 + 0.4 * Math.sin(nowMs * 0.008 + i * 1.7));
    ctx.globalAlpha = 0.9 * intensity;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - s, y); ctx.lineTo(x + s, y);
    ctx.moveTo(x, y - s); ctx.lineTo(x, y + s);
    ctx.moveTo(x - s * 0.7, y - s * 0.7); ctx.lineTo(x + s * 0.7, y + s * 0.7);
    ctx.moveTo(x + s * 0.7, y - s * 0.7); ctx.lineTo(x - s * 0.7, y + s * 0.7);
    ctx.stroke();
  }
  ctx.restore();
}

function streamLines(ctx, cx, cy, r, color, intensity, nowMs) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 5; i++) {
    const yBase = cy + (i - 2) * r * 0.34;
    const off = (nowMs * 0.25 + i * 37) % (r * 1.4);
    ctx.globalAlpha = 0.75 * intensity;
    ctx.beginPath();
    for (let x = -r * 1.3; x <= r * 1.3; x += r * 0.16) {
      const y = yBase + Math.sin((x + off) * 0.09 + i) * r * 0.1;
      if (x === -r * 1.3) ctx.moveTo(cx + x, y);
      else ctx.lineTo(cx + x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function leaves(ctx, cx, cy, r, intensity, nowMs) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 9; i++) {
    const phase = (nowMs * 0.00035 + seeded(i + 3)) % 1;
    const a = seeded(i + 11) * Math.PI * 2 + nowMs * 0.0012;
    const d = r * (0.3 + seeded(i + 31) * 0.8);
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d * 0.8 - phase * r * 0.5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + nowMs * 0.002);
    ctx.globalAlpha = 0.9 * intensity * (1 - phase * 0.5);
    ctx.fillStyle = i % 2 ? '#7ed957' : '#4caf50';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.17, r * 0.085, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Inti gelap (api hitam / kubah hampa): digambar normal, bukan aditif,
// supaya benar-benar terlihat hitam di atas video.
function darkCore(ctx, cx, cy, r, intensity, rimColor) {
  ctx.save();
  ctx.globalAlpha = 0.82 * intensity;
  ctx.fillStyle = '#0d0618';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 2.5;
  ctx.globalAlpha = 0.9 * intensity;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Garis sinar menyebar dari pusat (Gelombang Ki).
function beamStreaks(ctx, cx, cy, r, color, intensity, nowMs) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + nowMs * 0.002;
    const wob = 0.75 + seeded(i + Math.floor(nowMs / 90)) * 0.55;
    ctx.globalAlpha = 0.8 * intensity;
    ctx.lineWidth = 2 + 2.5 * intensity;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
    ctx.lineTo(cx + Math.cos(a) * r * 1.7 * wob,
      cy + Math.sin(a) * r * 1.7 * wob);
    ctx.stroke();
  }
  ctx.restore();
}

// Bayangan tembus pandang berlipat (Seribu Bayangan).
function ghostOrbs(ctx, cx, cy, r, intensity, nowMs) {
  for (const [off, scale, alpha] of [[-1.05, 0.72, 0.4], [1.05, 0.72, 0.4],
                                     [-0.55, 0.88, 0.55], [0.55, 0.88, 0.55]]) {
    const bob = Math.sin(nowMs * 0.005 + off * 4) * r * 0.12;
    glow(ctx, cx + off * r, cy + bob, r * scale, '#9ad1ff',
      alpha * intensity);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#cfe8ff';
    ctx.globalAlpha = alpha * intensity;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx + off * r, cy + bob, r * 0.42 * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawSpellFx(ctx, spell, cx, cy, r, intensity, nowMs, flash = 0) {
  if (!spell || intensity <= 0) return;
  const color = SPELL_COLORS[spell] || '#ffffff';
  const I = Math.max(0, Math.min(1, intensity));
  glow(ctx, cx, cy, r * (1.5 + I * 0.7), color, 0.34 * I);
  switch (spell) {
    case 'fire':
      risingParticles(ctx, cx, cy, r, '#ffb347', I, nowMs, 22, 0.55);
      risingParticles(ctx, cx, cy, r, '#ff6a26', I, nowMs + 400, 14, 0.35);
      break;
    case 'explosion':
      rings(ctx, cx, cy, r, '#ffb347', I, nowMs, 3, false);
      risingParticles(ctx, cx, cy, r, '#ffd27a', I, nowMs, 12, 0.8);
      break;
    case 'bigExplosion':
      rings(ctx, cx, cy, r * 1.25, '#ff6a26', I, nowMs, 4, false);
      rings(ctx, cx, cy, r * 0.8, '#ffd27a', I, nowMs + 200, 3, false);
      risingParticles(ctx, cx, cy, r, '#ffb347', I, nowMs, 26, 0.9);
      break;
    case 'tornado':
      swirlArcs(ctx, cx, cy, r, '#dff2ef', I, nowMs, 3);
      break;
    case 'twinTornado':
      swirlArcs(ctx, cx - r * 0.32, cy, r * 0.8, '#dff2ef', I, nowMs, 3);
      swirlArcs(ctx, cx + r * 0.32, cy, r * 0.8, '#a8d8e8', I, nowMs + 300, 3);
      break;
    case 'firestorm':
      swirlArcs(ctx, cx, cy, r, '#ff9a3c', I, nowMs, 3);
      risingParticles(ctx, cx, cy, r, '#ff7a3c', I, nowMs, 26, 0.85);
      break;
    case 'lightning':
      lightningBolt(ctx, cx, cy, r, I, nowMs);
      sparkles(ctx, cx, cy, r, '#ffe95e', I * 0.8, nowMs, 5);
      break;
    case 'ice':
      sparkles(ctx, cx, cy, r, '#bfe9ff', I, nowMs, 9);
      rings(ctx, cx, cy, r * 0.85, '#7fd4ff', I * 0.55, nowMs, 2, false);
      break;
    case 'wind':
      streamLines(ctx, cx, cy, r, '#e6f5df', I, nowMs);
      swirlArcs(ctx, cx, cy, r * 0.8, '#cfe8c8', I * 0.7, nowMs, 2);
      break;
    case 'gravity':
      rings(ctx, cx, cy, r, '#b388eb', I, nowMs, 3, true);
      ctx.save();
      ctx.globalAlpha = 0.85 * I;
      ctx.fillStyle = '#2a1a4a';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.22 * (0.7 + I * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    case 'grow':
      leaves(ctx, cx, cy, r, I, nowMs);
      risingParticles(ctx, cx, cy, r, '#a5e88a', I * 0.8, nowMs, 10, 0.6);
      break;
    case 'quake':
      rings(ctx, cx, cy + r * 0.5, r * 1.1, '#d9a05b', I, nowMs, 3, false);
      risingParticles(ctx, cx, cy + r * 0.4, r, '#c9a877', I, nowMs, 14, 0.95);
      break;
    case 'time':
      rings(ctx, cx, cy, r * 0.9, '#8ab6ff', I * 0.8, nowMs, 2, false);
      swirlArcs(ctx, cx, cy, r * 0.7, '#cfe0ff', I, nowMs, 2);
      break;
    // --- teknik anime (M4) ---
    case 'orbVortex':
      swirlArcs(ctx, cx, cy, r, '#a8e2ff', I, nowMs, 3);
      swirlArcs(ctx, cx, cy, r * 0.62, '#ffffff', I, nowMs + 250, 2);
      risingParticles(ctx, cx, cy, r, '#5ec8ff', I, nowMs, 16, 0.7);
      glow(ctx, cx, cy, r * 0.85, '#dff4ff', 0.55 * I);
      break;
    case 'kiBeam':
      beamStreaks(ctx, cx, cy, r, '#7ef0d4', I, nowMs);
      rings(ctx, cx, cy, r * 0.8, '#c8fff2', I, nowMs, 2, true);
      sparkles(ctx, cx, cy, r, '#7ef0d4', I, nowMs, 6);
      glow(ctx, cx, cy, r, '#eafffa', 0.6 * I);
      break;
    case 'clawBolt':
      lightningBolt(ctx, cx - r * 0.45, cy, r, I, nowMs,
        '#e6d4ff', '#a06ae0', 1);
      lightningBolt(ctx, cx, cy, r * 1.1, I, nowMs + 130,
        '#f2e8ff', '#c9a0ff', 1);
      lightningBolt(ctx, cx + r * 0.45, cy, r, I, nowMs + 260,
        '#e6d4ff', '#a06ae0', 1);
      sparkles(ctx, cx, cy, r, '#c9a0ff', I * 0.85, nowMs, 6);
      break;
    case 'blackFlame':
      risingParticles(ctx, cx, cy, r, '#8a4dff', I, nowMs, 24, 0.5);
      risingParticles(ctx, cx, cy, r, '#c9a0ff', I * 0.8, nowMs + 300, 12, 0.32);
      darkCore(ctx, cx, cy + r * 0.1, r * 0.42 * (0.7 + I * 0.5), I, '#8a4dff');
      break;
    case 'skyOrb':
      glow(ctx, cx, cy, r * 1.5, '#ffe9a8', 0.6 * I);
      glow(ctx, cx, cy, r * 0.8, '#ffffff', 0.65 * I);
      rings(ctx, cx, cy, r * 1.05, '#ffd95e', I, nowMs, 3, true);
      swirlArcs(ctx, cx, cy, r * 0.9, '#fff3c4', I, nowMs, 2);
      sparkles(ctx, cx, cy, r * 1.2, '#ffd95e', I, nowMs, 8);
      break;
    case 'voidDome':
      darkCore(ctx, cx, cy, r * (0.75 + I * 0.35), I * 0.9, '#6a5adf');
      rings(ctx, cx, cy, r * 1.15, '#8a7ae0', I, nowMs, 3, true);
      swirlArcs(ctx, cx, cy, r * 0.85, '#b8a8ff', I * 0.8, nowMs, 2);
      break;
    case 'shadowClones':
      ghostOrbs(ctx, cx, cy, r, I, nowMs);
      sparkles(ctx, cx, cy, r * 1.1, '#9ad1ff', I * 0.8, nowMs, 7);
      glow(ctx, cx, cy, r * 0.8, '#cfe8ff', 0.45 * I);
      break;
    default:
      rings(ctx, cx, cy, r, color, I, nowMs, 2, false);
  }
  if (flash > 0) {
    glow(ctx, cx, cy, r * 2.3, '#ffffff', Math.min(1, flash) * 0.85);
    rings(ctx, cx, cy, r * 1.4, '#ffffff', Math.min(1, flash), nowMs, 2, false);
  }
}

// ------------------------------------------------------------ glue browser

const TASKS_VISION_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
const WASM_URL =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/**
 * Pasang panel kamera tangan ke HUD (markup ada di index.html).
 * onCast(spell, { combo }) dipanggil saat gestur/combo tertahan cukup lama.
 * onPreview(spell, progress, combo) dipanggil tiap frame untuk aura
 * viewmodel (spell null bila tidak ada yang ditahan).
 * Mengembalikan { toggle, state } untuk wiring + verifikasi.
 */
export function initGestureCast({ onCast, onPreview }) {
  const panel = document.getElementById('camPanel');
  const btn = document.getElementById('camToggle');
  const canvas = document.getElementById('camCanvas');
  const labelEl = document.getElementById('camGesture');
  const barEl = document.getElementById('camBarFill');
  const statusEl = document.getElementById('camStatus');
  const ctx = canvas.getContext('2d');

  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;

  // state: 'off' | 'loading' | 'on' | 'error'
  let state = 'off';
  let stream = null;
  let landmarker = null;
  let rafId = 0;
  let lastVideoTime = -1;
  let flashStart = -Infinity;
  const controller = new GestureCastController({
    singleHoldMs: 400, comboHoldMs: 600, graceMs: 120,
  });
  let shownLabel = '';

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function setLabel(text) {
    if (text === shownLabel) return;
    shownLabel = text;
    labelEl.textContent = text;
  }

  function drawPlaceholder(text) {
    const { width: w, height: h } = canvas;
    ctx.fillStyle = 'rgba(12,18,14,.85)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.font = '28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, h / 2 + 10);
  }

  function setState(next, statusText) {
    state = next;
    panel.dataset.state = next;
    btn.textContent = next === 'on' || next === 'loading'
      ? 'Matikan' : 'Nyalakan';
    btn.disabled = next === 'loading';
    if (statusText) setStatus(statusText);
    if (next === 'off') {
      drawPlaceholder('Kamera mati');
      setLabel('Gestur: —');
      barEl.style.width = '0%';
      if (onPreview) onPreview(null, 0, false);
    }
  }

  async function ensureLandmarker() {
    if (landmarker) return landmarker;
    const vision = await import(TASKS_VISION_URL);
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
    let lastErr = null;
    for (const delegate of ['GPU', 'CPU']) {
      try {
        landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        return landmarker;
      } catch (err) {
        lastErr = err;
        console.warn(`HandLandmarker delegate ${delegate} gagal:`,
          err.message || err);
      }
    }
    throw lastErr || new Error('HandLandmarker gagal dibuat');
  }

  // Efek charging teknik dua tangan di preview: bola di antara telapak,
  // segitiga bercahaya, bola di atas telapak terangkat, X bercahaya.
  function drawTechniqueFx(hands, px, py, dw, progress, now, flash) {
    const [a, b] = hands;
    const ca = palmCenter(a.lm);
    const cb = palmCenter(b.lm);
    const mid = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
    const handR = Math.max(18,
      ((handSize(a.lm) + handSize(b.lm)) / 2) * dw * 0.95);
    const intensity = 0.45 + progress * 0.55;
    const key = controller.key;
    if (key === 'orbVortex') {
      // bola pusaran tumbuh di antara kedua telapak selama ditahan
      drawSpellFx(ctx, 'orbVortex', px(mid), py(mid),
        handR * (0.5 + progress * 0.85), intensity, now, flash);
    } else if (key === 'kiBeam') {
      const pts = [a.lm[8], b.lm[8], b.lm[4], a.lm[4]];
      const center = {
        x: pts.reduce((s, p) => s + p.x, 0) / 4,
        y: pts.reduce((s, p) => s + p.y, 0) / 4,
      };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#7ef0d4';
      ctx.shadowColor = '#7ef0d4';
      ctx.shadowBlur = 16 * intensity;
      ctx.lineWidth = 3 + progress * 4;
      ctx.globalAlpha = 0.65 + progress * 0.35;
      ctx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) ctx.moveTo(px(p), py(p));
        else ctx.lineTo(px(p), py(p));
      });
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
      drawSpellFx(ctx, 'kiBeam', px(center), py(center),
        handR * (0.75 + progress * 0.5), intensity, now, flash);
    } else if (key === 'skyOrb') {
      // bola energi terbentuk di atas kedua telapak terangkat
      const anchor = {
        x: mid.x,
        y: Math.min(ca.y, cb.y) - ((handSize(a.lm) + handSize(b.lm)) / 2) * 1.45,
      };
      drawSpellFx(ctx, 'skyOrb', px(anchor), py(anchor),
        handR * 1.55 * (0.55 + progress * 0.65), intensity, now, flash);
    } else if (key === 'voidDome') {
      const wristMid = {
        x: (a.lm[0].x + b.lm[0].x) / 2,
        y: (a.lm[0].y + b.lm[0].y) / 2,
      };
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#8a7ae0';
      ctx.shadowColor = '#6a5adf';
      ctx.shadowBlur = 14 * intensity;
      ctx.lineWidth = 3 + progress * 3;
      ctx.globalAlpha = 0.6 + progress * 0.4;
      ctx.beginPath();
      ctx.moveTo(px(a.lm[0]), py(a.lm[0]));
      ctx.lineTo(px(b.lm[12]), py(b.lm[12]));
      ctx.moveTo(px(b.lm[0]), py(b.lm[0]));
      ctx.lineTo(px(a.lm[12]), py(a.lm[12]));
      ctx.stroke();
      ctx.restore();
      drawSpellFx(ctx, 'voidDome', px(wristMid), py(wristMid),
        handR * 1.45, intensity, now, flash);
    }
  }

  function drawFrame(hands, now) {
    const { width: w, height: h } = canvas;
    // video mirror, cover-fit ke canvas 4:3
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const scale = Math.max(w / vw, h / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
    // landmark sudah dalam ruang cermin; petakan cover-fit yang sama.
    // x cermin terhadap frame video, lalu offset cover di sumbu x ikut
    // tercermin: px = w - ((1-x)*dw + (w-dw)/2) = x*dw + (w-dw)/2.
    const px = (p) => p.x * dw + (w - dw) / 2;
    const py = (p) => p.y * dh + (h - dh) / 2;

    const progress = controller.progress(now);
    const flash = Math.max(0, 1 - (now - flashStart) / 280);
    const currentSpell = controller.currentSpell();

    // efek charging teknik dua tangan (digambar sekali, bukan per tangan)
    if (controller.mode === 'technique' && hands.length === 2) {
      drawTechniqueFx(hands, px, py, dw, progress, now, flash);
    }

    // garis penghubung dua tangan saat combo
    if (controller.mode === 'combo' && hands.length === 2) {
      const a = palmCenter(hands[0].lm);
      const b = palmCenter(hands[1].lm);
      const grad = ctx.createLinearGradient(px(a), py(a), px(b), py(b));
      grad.addColorStop(0, SPELL_COLORS[currentSpell] || '#ffb347');
      grad.addColorStop(1, '#ffffff');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3 + progress * 4;
      ctx.setLineDash([12, 14]);
      ctx.lineDashOffset = -now / 18;
      ctx.globalAlpha = 0.55 + progress * 0.45;
      ctx.beginPath();
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
      ctx.stroke();
      ctx.restore();
    }

    for (const hand of hands) {
      const { lm, gesture } = hand;
      // efek spell di tangan: teknik digambar terpisah di atas;
      // combo -> efek combo di kedua tangan; single -> efek gestur itu.
      let fxSpell = null;
      let intensity = 0.35;
      if (controller.mode === 'technique') {
        fxSpell = null;
      } else if (controller.mode === 'combo') {
        fxSpell = currentSpell;
        intensity = 0.4 + progress * 0.6;
      } else if (gesture) {
        fxSpell = GESTURE_TO_SPELL[gesture];
        intensity = controller.mode === 'single' &&
          GESTURE_TO_SPELL[gesture] === currentSpell
          ? 0.4 + progress * 0.6
          : 0.35;
      }
      if (fxSpell) {
        // pistol: api hitam menyala di ujung telunjuk; lain di telapak
        const c = gesture === 'pistol' && controller.mode !== 'combo'
          ? lm[8] : palmCenter(lm);
        const r = Math.max(18, handSize(lm) * dw * 0.95) *
          (gesture === 'pistol' && controller.mode !== 'combo' ? 0.55 : 1);
        drawSpellFx(ctx, fxSpell, px(c), py(c), r, intensity, now, flash);
      }
      // skeleton di atas efek
      ctx.lineWidth = 4;
      ctx.strokeStyle = controller.mode === 'technique' ? '#ffd95e'
        : gesture ? '#ffb347' : 'rgba(255,255,255,.85)';
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(px(lm[a]), py(lm[a]));
        ctx.lineTo(px(lm[b]), py(lm[b]));
      }
      ctx.stroke();
      ctx.fillStyle = gesture ? '#ff8a30' : '#fff';
      for (const p of lm) {
        ctx.beginPath();
        ctx.arc(px(p), py(p), 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function loop() {
    if (state !== 'on') return;
    rafId = requestAnimationFrame(loop);
    if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;
    const now = performance.now();
    const hands = [];
    try {
      const res = landmarker.detectForVideo(video, now);
      if (res.landmarks) {
        for (const raw of res.landmarks.slice(0, 2)) {
          const lm = raw.map((p) => ({ x: 1 - p.x, y: p.y, z: p.z || 0 }));
          hands.push({ lm, gesture: classifySpellGesture(lm) });
        }
      }
    } catch (err) {
      console.warn('detectForVideo gagal:', err.message || err);
    }
    const cast = controller.feed(
      hands.map((h) => h.gesture), now, hands.map((h) => h.lm));
    drawFrame(hands, now);

    const known = hands.map((h) => h.gesture).filter(Boolean);
    if (controller.mode === 'technique') {
      setLabel(`Teknik ${TECHNIQUE_GESTURE_LABELS[controller.key]} → ` +
        SPELL_LABELS[controller.currentSpell()]);
    } else if (controller.mode === 'combo') {
      setLabel(`Combo ${COMBO_GESTURE_LABELS[controller.key]} → ` +
        SPELL_LABELS[controller.currentSpell()]);
    } else if (controller.mode === 'single') {
      setLabel(`${GESTURE_LABELS[controller.key]} → ` +
        SPELL_LABELS[controller.currentSpell()]);
    } else if (known.length === 2) {
      setLabel(`${GESTURE_LABELS[known[0]]} + ${GESTURE_LABELS[known[1]]}` +
        ' — bukan combo');
    } else if (hands.length) {
      setLabel('Gestur tidak dikenal');
    } else {
      setLabel('Tangan tidak terlihat');
    }
    barEl.style.width = `${Math.round(controller.progress(now) * 100)}%`;
    barEl.style.background = controller.mode === 'technique' ? '#ffd95e'
      : controller.mode === 'combo' ? '#b388eb' : '#ffb347';
    if (onPreview) {
      onPreview(controller.currentSpell(), controller.progress(now),
        controller.mode === 'combo' || controller.mode === 'technique');
    }
    if (cast) {
      flashStart = now;
      onCast(cast.spell, { combo: cast.combo, technique: !!cast.technique });
    }
  }

  async function start() {
    if (state === 'loading' || state === 'on') return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setState('error',
        'Kamera butuh koneksi aman (https atau localhost). Main pakai keyboard saja.');
      return;
    }
    setState('loading', 'Meminta izin kamera…');
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 },
                 facingMode: 'user' },
        audio: false,
      });
    } catch (err) {
      console.warn('getUserMedia gagal:', err.name || err);
      if (err.name === 'NotAllowedError') {
        setState('error',
          'Izin kamera ditolak. Izinkan kamera di browser, atau main pakai keyboard.');
      } else if (err.name === 'NotFoundError' ||
                 err.name === 'OverconstrainedError') {
        setState('error',
          'Kamera tidak ditemukan di perangkat ini. Main pakai keyboard saja.');
      } else {
        setState('error',
          'Kamera gagal dibuka. Main pakai keyboard saja.');
      }
      return;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch (err) {
      console.warn('video.play gagal:', err.message || err);
    }
    setState('loading', 'Menyiapkan deteksi tangan…');
    try {
      await ensureLandmarker();
    } catch (err) {
      console.warn('Gagal memuat deteksi tangan:', err.message || err);
      stopTracks();
      setState('error',
        'Deteksi tangan gagal dimuat. Periksa internet, lalu coba lagi. Keyboard tetap bisa dipakai.');
      return;
    }
    controller.reset();
    lastVideoTime = -1;
    setState('on',
      'Tahan gestur untuk cast. Satu tangan: tunjuk Api, telapak Ledakan, ' +
      'peace Tornado, kepalan Petir, metal Es, tiga jari Angin, OK Gravitasi, ' +
      'jempol Tumbuh, cakar Sabit Petir, pistol Api Hitam, shaka Seribu ' +
      'Bayangan. Dua tangan: dua telapak Ledakan Besar (berdekatan Bola ' +
      'Pusaran, terangkat tinggi Bola Langit), dua kepalan Gempa, ' +
      'telapak + peace Badai Api, dua peace Tornado Kembar, segitiga ' +
      'ujung jari Gelombang Ki, tangan menyilang X Ruang Hampa.');
    rafId = requestAnimationFrame(loop);
  }

  function stopTracks() {
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    video.srcObject = null;
  }

  function stop() {
    cancelAnimationFrame(rafId);
    stopTracks();
    controller.reset();
    setState('off', 'Kamera mati. Nyalakan untuk cast pakai gestur tangan.');
  }

  function toggle() {
    if (state === 'on' || state === 'loading') stop();
    else start();
  }

  btn.addEventListener('click', toggle);
  document.addEventListener('keydown', (e) => {
    if (e.code === 'KeyC' && !e.repeat) toggle();
  });

  setState('off', 'Kamera mati. Nyalakan untuk cast pakai gestur tangan.');

  return { toggle, state: () => state };
}
