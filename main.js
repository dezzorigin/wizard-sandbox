// Sandbox Sihir — milestone 4: desa destruktif + 9 spell + combo dua
// tangan + 7 teknik anime (Shift+1-7 / gestur tangan).
// Three.js untuk render, Rapier3D untuk fisika. Semua dunia digambar dari kode.
import * as THREE from './vendor/three.module.js';
import * as RAPIER from './vendor/rapier.es.js';
import {
  initGestureCast, SPELL_LABELS, SPELL_COLORS,
} from './gesture.js';

await RAPIER.init();

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xa8cbe4, 75, 240);

const camera = new THREE.PerspectiveCamera(
  72, window.innerWidth / window.innerHeight, 0.1, 700);
scene.add(camera);   // viewmodel tangan menempel di kamera

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- cahaya & langit
const sun = new THREE.DirectionalLight(0xfff2d8, 2.9);
sun.position.set(48, 68, 32);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -74; sun.shadow.camera.right = 74;
sun.shadow.camera.top = 74; sun.shadow.camera.bottom = -74;
sun.shadow.camera.near = 5; sun.shadow.camera.far = 200;
sun.shadow.bias = -0.0006;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xbfe0ff, 0x5d8a4a, 0.85));

// kubah langit gradasi
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(430, 24, 14),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x3d7dc4) },
      mid: { value: new THREE.Color(0x9fc9e8) },
      bot: { value: new THREE.Color(0xe8f2e4) },
    },
    vertexShader: `varying vec3 vP;
      void main(){ vP = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vP;
      uniform vec3 top; uniform vec3 mid; uniform vec3 bot;
      void main(){ float h = normalize(vP).y;
        vec3 c = h > 0.12 ? mix(mid, top, smoothstep(0.12, 0.65, h))
                          : mix(bot, mid, smoothstep(-0.08, 0.12, h));
        gl_FragColor = vec4(c, 1.0); }`,
  }));
scene.add(sky);

// ---------------------------------------------------------------- fisika
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
world.timestep = 1 / 60;
try { world.integrationParameters.numSolverIterations = 8; } catch (e) { /* versi lama */ }

// tanah fisik (desa 220x220)
const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
world.createCollider(
  RAPIER.ColliderDesc.cuboid(112, 0.5, 112).setTranslation(0, -0.5, 0).setFriction(1.0),
  groundBody);

// ---------------------------------------------------------------- material & geometri bersama
const matCache = new Map();
function mat(color, rough = 0.9) {
  const key = color + '/' + rough;
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough }));
  }
  return matCache.get(key);
}
const geoCache = new Map();
function boxGeo(w, h, d) {
  const key = `b${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}`;
  if (!geoCache.has(key)) geoCache.set(key, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(key);
}
function cylGeo(r, h) {
  const key = `c${r.toFixed(2)},${h.toFixed(2)}`;
  if (!geoCache.has(key)) {
    geoCache.set(key, new THREE.CylinderGeometry(r, r, h, 14));
  }
  return geoCache.get(key);
}
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
// RNG berbenih untuk penempatan lingkungan (stabil antar muat)
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261206);

// palet
const WALL = [0xe8dcc3, 0xe2d2b2, 0xeee2ca, 0xdcc9a4];
const ROOF = [0xb0523a, 0xa84a34, 0xba5c40, 0x9c4430];
const WOOD = [0x8a6238, 0x7c5630, 0x966e40];
const WOOD_DARK = [0x6e4a2a, 0x7a5230, 0x654326];
const STONE = [0x9a9a94, 0x8c8c86, 0xa6a69e];
const BRICK = [0xa85a44, 0x9c5040, 0xb2644c];
const CANVAS = [0xe8e0cc, 0xded2b8, 0xefe6d2];

// ---------------------------------------------------------------- potongan destruktif
const pieces = [];       // { mesh, body, home, building, dead, explosive, ... }
const pieceGroup = new THREE.Group();
scene.add(pieceGroup);
let currentBuilding = 'Lainnya';

function registerPiece(mesh, body, x, y, z, opts) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const size = mesh.geometry.boundingBox.getSize(new THREE.Vector3());
  const piece = {
    mesh, body,
    home: new THREE.Vector3(x, y, z),
    // radius efektif untuk tabrakan proyektil (rata-rata setengah
    // ukuran; bola pembatas penuh terlalu gemuk untuk potongan panjang)
    radius: (size.x + size.y + size.z) / 6,
    building: opts.building || currentBuilding,
    dead: false,
    explosive: !!opts.explosive,
    exploded: false,
    detonateAt: 0,
    frozenUntil: 0,
    origMat: null,
    baseMat: mesh.material,
    charred: false,
    burnedUntil: 0,
    burnSince: 0,
  };
  pieces.push(piece);
  return piece;
}

function addPiece(w, h, d, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(boxGeo(w, h, d), mat(opts.color ?? 0xcccccc));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const quat = opts.quat || new THREE.Quaternion().setFromEuler(
    new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0));
  mesh.position.set(x, y, z);
  mesh.quaternion.copy(quat);
  pieceGroup.add(mesh);

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setCanSleep(true)
      .setLinearDamping(0.02)
      .setAngularDamping(0.08));
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
      .setFriction(opts.friction ?? 0.95)
      .setRestitution(0.04)
      .setDensity(opts.density ?? 1.0),
    body);
  return registerPiece(mesh, body, x, y, z, opts);
}

function addCylinderPiece(r, h, x, y, z, opts = {}) {
  const mesh = new THREE.Mesh(cylGeo(r, h), mat(opts.color ?? 0xcccccc));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const quat = opts.quat || new THREE.Quaternion().setFromEuler(
    new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0));
  mesh.position.set(x, y, z);
  mesh.quaternion.copy(quat);
  pieceGroup.add(mesh);

  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
      .setCanSleep(true)
      .setLinearDamping(0.02)
      .setAngularDamping(0.08));
  world.createCollider(
    RAPIER.ColliderDesc.cylinder(h / 2, r)
      .setFriction(opts.friction ?? 0.9)
      .setRestitution(0.04)
      .setDensity(opts.density ?? 1.0),
    body);
  return registerPiece(mesh, body, x, y, z, opts);
}

// Builder lokal: koordinat (x,z) relatif terhadap asal + putaran yaw,
// supaya bangunan bisa ditaruh/diputar bebas. Depan bangunan = +z lokal.
function makeBuilder(ox, oz, yaw, building) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const qYaw = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0));
  const toWorld = (x, z) => [ox + x * cos + z * sin, oz - x * sin + z * cos];
  const quatOf = (opts) => qYaw.clone().multiply(
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(opts.rx || 0, opts.ry || 0, opts.rz || 0)));
  return {
    box(w, h, d, x, y, z, opts = {}) {
      const [wx, wz] = toWorld(x, z);
      return addPiece(w, h, d, wx, y, wz,
        { ...opts, quat: quatOf(opts), building });
    },
    cyl(r, h, x, y, z, opts = {}) {
      const [wx, wz] = toWorld(x, z);
      return addCylinderPiece(r, h, wx, y, wz,
        { ...opts, quat: quatOf(opts), building });
    },
  };
}

// ---------------------------------------------------------------- rumah (cottage, M1)
// Denah: lebar x -4..4, dalam z -3..3, dinding setinggi 3.2 di atas lantai 0.2.
function buildCottage() {
  const b = makeBuilder(0, 0, 0, 'Rumah');
  const BW = 0.78, BH = 0.38, BD = 0.38;
  const PX = 0.8, PY = 0.4;
  const baseY = 0.2;
  const rows = 8;

  for (let ix = 0; ix < 9; ix++) {
    for (let iz = 0; iz < 7; iz++) {
      b.box(0.96, 0.2, 0.96, -4 + ix, 0.1, -3 + iz,
        { color: pick(STONE), density: 2.2, friction: 1.0 });
    }
  }

  const inHole = (holes, x, row) =>
    holes.some(([x0, x1, r0, r1]) => x > x0 && x < x1 && row >= r0 && row <= r1);

  const frontHoles = [
    [-0.85, 0.85, 0, 5],
    [-3.3, -1.9, 3, 5],
    [1.9, 3.3, 3, 5],
  ];
  const backHoles = [[-0.85, 0.85, 3, 5]];
  for (const [z, holes] of [[3, frontHoles], [-3, backHoles]]) {
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? PX / 2 : 0;
      for (let x = -4 + PX / 2 - off; x < 4; x += PX) {
        if (x < -3.95 || x > 3.95) continue;
        if (inHole(holes, x, row)) continue;
        b.box(BW, BH, BD, x, baseY + BH / 2 + row * PY, z, { color: pick(WALL) });
      }
    }
  }

  for (const x of [-4, 4]) {
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? PX / 2 : 0;
      for (let z = -2.4 - off; z <= 2.41; z += PX) {
        if (z < -2.75 || z > 2.75) continue;
        if (Math.abs(z) < 0.85 && row >= 3 && row <= 5) continue;
        b.box(BD, BH, BW, x, baseY + BH / 2 + row * PY, z, { color: pick(WALL) });
      }
    }
    const gableRows = [6, 5, 4, 3, 2];
    gableRows.forEach((count, i) => {
      const y = baseY + rows * PY + BH / 2 + i * PY;
      for (let k = 0; k < count; k++) {
        const z = (k - (count - 1) / 2) * PX;
        b.box(BD, BH, BW, x, y, z, { color: pick(WALL) });
      }
    });
  }

  for (const z of [-3, 3]) {
    for (let x = -4; x <= 4.01; x += 1.0) {
      b.box(0.98, 0.18, 0.44, x, baseY + rows * PY + 0.09, z,
        { color: pick(WOOD), density: 0.7 });
    }
  }

  const ridgeY = 5.55, eaveY = 3.35, eaveZ = 3.7;
  const slopeLen = Math.hypot(eaveZ, ridgeY - eaveY);
  const ang = Math.atan2(ridgeY - eaveY, eaveZ);
  const roofRows = 6;
  for (const side of [1, -1]) {
    for (let r = 0; r < roofRows; r++) {
      const t = (r + 0.5) / roofRows;
      const y = ridgeY + (eaveY - ridgeY) * t;
      const z = side * eaveZ * t;
      for (let x = -4.55; x <= 4.56; x += 0.95) {
        b.box(0.92, 0.11, slopeLen / roofRows - 0.03, x, y, z,
          { color: pick(ROOF), density: 0.55, rx: side * ang, friction: 0.85 });
      }
    }
  }
  for (let x = -4.55; x <= 4.56; x += 0.95) {
    b.box(0.92, 0.16, 0.5, x, ridgeY + 0.06, 0, { color: pick(ROOF), density: 0.6 });
  }

  for (let i = 0; i < 16; i++) {
    b.box(0.72, 0.36, 0.72, 4.75, 0.18 + i * 0.38, 0,
      { color: pick(BRICK), density: 1.4 });
  }
  b.box(0.95, 0.16, 0.95, 4.75, 0.18 + 16 * 0.38 + 0.06, 0,
    { color: pick(STONE), density: 1.6 });

  b.box(1.7, 0.1, 0.95, -1.6, 1.0, -0.6, { color: pick(WOOD), density: 0.7 });
  for (const [lx, lz] of [[-2.3, -1.0], [-0.9, -1.0], [-2.3, -0.2], [-0.9, -0.2]]) {
    b.box(0.12, 0.8, 0.12, lx, 0.6, lz, { color: pick(WOOD), density: 0.7 });
  }
  b.box(0.75, 0.75, 0.75, 2.4, 0.58, -1.8, { color: pick(WOOD), density: 0.8 });
  b.box(0.65, 0.65, 0.65, 2.45, 1.28, -1.75, { color: pick(WOOD), density: 0.8, ry: 0.3 });
  b.box(0.7, 0.7, 0.7, 3.2, 0.55, 1.6, { color: pick(WOOD), density: 0.8 });
  b.cyl(0.3, 0.9, -3.1, 0.65, 1.9, { color: 0x7a4a28, density: 0.9 });
  b.cyl(0.3, 0.9, -2.45, 0.65, 2.1, { color: 0x84522e, density: 0.9 });

  for (const sx of [-1.7, 1.7]) {
    for (let z = 4.6; z <= 12.4; z += 1.95) {
      b.box(0.14, 0.95, 0.14, sx, 0.48, z, { color: pick(WOOD), density: 0.7 });
    }
    for (let z = 5.55; z <= 11.5; z += 1.95) {
      b.box(0.07, 0.16, 1.9, sx, 0.78, z, { color: pick(WOOD), density: 0.6 });
      b.box(0.07, 0.16, 1.9, sx, 0.42, z, { color: pick(WOOD), density: 0.6 });
    }
  }
}

// ---------------------------------------------------------------- kincir angin
function buildWindmill(ox, oz) {
  const b = makeBuilder(ox, oz, 0, 'Kincir angin');
  const rows = 15;
  const rowH = 0.62;
  for (let row = 0; row < rows; row++) {
    const t = row / (rows - 1);
    const r = 2.7 + (1.95 - 2.7) * t;
    const n = Math.max(10, Math.round((2 * Math.PI * r) / 0.95));
    const w = (2 * Math.PI * r) / n - 0.045;
    const y = rowH / 2 + row * rowH;
    const off = row % 2 ? Math.PI / n : 0;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + off;
      // pintu menghadap +z (a = PI/2), jendela kecil di atasnya
      const dFront = Math.abs(Math.atan2(Math.sin(a - Math.PI / 2),
        Math.cos(a - Math.PI / 2)));
      if (row < 4 && dFront < 0.3) continue;
      if ((row === 8 || row === 9) && dFront < 0.22) continue;
      if ((row === 11) && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.22) {
        continue;
      }
      b.box(w, rowH - 0.05, 0.44, Math.cos(a) * r, y, Math.sin(a) * r,
        { color: pick(STONE), ry: -(a + Math.PI / 2), density: 1.5 });
    }
  }
  // lantai batu + undakan pintu
  b.cyl(3.1, 0.18, 0, 0.09, 0, { color: pick(STONE), density: 2.0 });
  b.box(1.3, 0.18, 0.8, 0, 0.09, 3.2, { color: pick(STONE), density: 1.8 });
  // tudung kerucut
  const capBase = rows * rowH;
  for (let row = 0; row < 4; row++) {
    const r = 2.25 - row * 0.52;
    const n = Math.max(6, Math.round((2 * Math.PI * r) / 0.9));
    const w = (2 * Math.PI * r) / n - 0.04;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + row * 0.2;
      b.box(w, 0.52, 0.4, Math.cos(a) * r, capBase + 0.28 + row * 0.52,
        Math.sin(a) * r,
        { color: pick(ROOF), ry: -(a + Math.PI / 2), density: 0.8 });
    }
  }
  b.box(0.42, 0.5, 0.42, 0, capBase + 2.3, 0, { color: pick(WOOD_DARK), density: 0.8 });

  // baling-baling: hub + 4 bilah (tiang + bilah kain), bentuk X
  const hubY = 8.55;
  const hubZ = 2.5;
  b.cyl(0.34, 0.7, 0, hubY, hubZ, { color: pick(WOOD_DARK), rx: Math.PI / 2, density: 0.9 });
  b.box(0.22, 0.22, 1.6, 0, hubY, 1.8, { color: pick(WOOD_DARK), density: 0.8 });
  for (let blade = 0; blade < 4; blade++) {
    const a = Math.PI / 4 + blade * Math.PI / 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    // tiang utama sepanjang arah bilah
    b.box(0.16, 4.9, 0.12, dx * 2.45, hubY + dy * 2.45, hubZ,
      { color: pick(WOOD), rz: a - Math.PI / 2, density: 0.65 });
    // bilah kain di satu sisi tiang
    const px = -dy;
    const py = dx;
    for (let s = 0; s < 5; s++) {
      const along = 1.35 + s * 0.78;
      b.box(1.05, 0.68, 0.06,
        dx * along + px * 0.62, hubY + dy * along + py * 0.62, hubZ - 0.05,
        { color: pick(CANVAS), rz: a - Math.PI / 2, density: 0.4, friction: 0.7 });
    }
  }
}

// ---------------------------------------------------------------- menara batu (keep)
function buildKeep(ox, oz) {
  const b = makeBuilder(ox, oz, 0, 'Menara batu');
  const rows = 13;
  const rowH = 0.56;
  const half = 3.06;             // dinding di x/z = +-3.06
  const step = 1.02;
  for (let row = 0; row < rows; row++) {
    const y = rowH / 2 + row * rowH;
    const off = row % 2 ? step / 2 : 0;
    // dinding depan (+z) & belakang (-z)
    for (const z of [half, -half]) {
      for (let x = -2.55 - off; x <= 2.56; x += step) {
        if (x < -3.0 || x > 3.0) continue;
        if (z > 0 && row < 4 && Math.abs(x) < 0.6) continue;          // pintu
        if (z > 0 && (row === 7 || row === 8) && Math.abs(x) < 0.6) continue;
        if (z < 0 && row === 9 && Math.abs(Math.abs(x) - 1.53) < 0.6) continue;
        b.box(0.98, rowH - 0.05, 0.52, x, y, z,
          { color: pick(STONE), density: 1.7 });
      }
    }
    // dinding samping
    for (const x of [half, -half]) {
      for (let z = -2.04 - off; z <= 2.05; z += step) {
        if (z < -2.5 || z > 2.5) continue;
        if (row === 6 && Math.abs(z) < 0.6) continue;                  // jendela
        b.box(0.52, rowH - 0.05, 0.98, x, y, z,
          { color: pick(STONE), density: 1.7 });
      }
    }
  }
  const topY = rows * rowH;
  // lantai atas papan kayu
  for (let z = -2.85; z <= 2.86; z += 0.95) {
    b.box(6.7, 0.16, 0.9, 0, topY + 0.08, z, { color: pick(WOOD), density: 0.8 });
  }
  // benteng kecil (crenellation) keliling tepi atap
  for (let x = -3.06; x <= 3.07; x += 1.02) {
    b.box(0.62, 0.58, 0.4, x, topY + 0.45, half, { color: pick(STONE), density: 1.5 });
    b.box(0.62, 0.58, 0.4, x, topY + 0.45, -half, { color: pick(STONE), density: 1.5 });
  }
  for (let z = -2.04; z <= 2.05; z += 1.02) {
    b.box(0.4, 0.58, 0.62, half, topY + 0.45, z, { color: pick(STONE), density: 1.5 });
    b.box(0.4, 0.58, 0.62, -half, topY + 0.45, z, { color: pick(STONE), density: 1.5 });
  }
  // isi: peti + tong (satu merah)
  b.box(0.8, 0.8, 0.8, -1.8, 0.4, -1.6, { color: pick(WOOD), density: 0.8 });
  b.box(0.7, 0.7, 0.7, -1.75, 1.15, -1.55, { color: pick(WOOD), density: 0.8, ry: 0.4 });
  b.cyl(0.32, 0.95, 1.9, 0.48, -1.8, { color: 0x7a4a28, density: 0.9 });
  b.cyl(0.32, 0.95, 2.55, 0.48, -1.2, { color: 0xb03a2e, density: 0.9, explosive: true });
  b.box(1.4, 0.18, 0.9, 0, 0.09, 3.9, { color: pick(STONE), density: 1.8 });
}

// ---------------------------------------------------------------- lumbung (barn)
function buildBarn(ox, oz) {
  const b = makeBuilder(ox, oz, 0, 'Lumbung');
  // denah: lebar x -3.75..3.75, panjang z -5.5..5.5, pintu besar di +x
  const rows = 8;
  const rowH = 0.45;
  for (let row = 0; row < rows; row++) {
    const y = rowH / 2 + row * rowH;
    // dinding panjang x=+-3.75, papan horizontal segmen 1.86
    for (const x of [3.75, -3.75]) {
      for (let z = -4.65; z <= 4.66; z += 1.86) {
        if (x > 0 && row < 6 && Math.abs(z) < 1.9) continue;   // pintu besar
        b.box(0.16, rowH - 0.04, 1.82, x, y, z,
          { color: pick(WOOD), density: 0.65 });
      }
    }
    // dinding pendek z=+-5.5
    for (const z of [5.5, -5.5]) {
      for (let x = -2.8; x <= 2.81; x += 1.86) {
        if (row >= 4 && row <= 5 && Math.abs(x) < 0.95) continue;  // jendela
        b.box(1.82, rowH - 0.04, 0.16, x, y, z,
          { color: pick(WOOD), density: 0.65 });
      }
    }
  }
  // tiang sudut
  for (const [x, z] of [[3.75, 5.5], [3.75, -5.5], [-3.75, 5.5], [-3.75, -5.5]]) {
    b.box(0.24, 3.7, 0.24, x, 1.85, z, { color: pick(WOOD_DARK), density: 0.8 });
  }
  // gable di z=+-5.5
  for (const z of [5.5, -5.5]) {
    const counts = [5, 4, 3, 2, 1];
    counts.forEach((count, i) => {
      const y = rows * rowH + 0.22 + i * 0.45;
      for (let k = 0; k < count; k++) {
        const x = (k - (count - 1) / 2) * 1.35;
        b.box(1.3, 0.42, 0.16, x, y, z, { color: pick(WOOD), density: 0.65 });
      }
    });
  }
  // atap dua lereng, bubungan sepanjang z
  const ridgeY = 6.35, eaveY = 3.75, eaveX = 4.35;
  const slopeLen = Math.hypot(eaveX, ridgeY - eaveY);
  const ang = Math.atan2(ridgeY - eaveY, eaveX);
  const roofRows = 5;
  for (const side of [1, -1]) {
    for (let r = 0; r < roofRows; r++) {
      const t = (r + 0.5) / roofRows;
      const y = ridgeY + (eaveY - ridgeY) * t;
      const x = side * eaveX * t;
      for (let z = -5.6; z <= 5.61; z += 1.14) {
        b.box(slopeLen / roofRows - 0.03, 0.1, 1.1, x, y, z,
          { color: pick(ROOF), density: 0.55, rz: -side * ang, friction: 0.85 });
      }
    }
  }
  for (let z = -5.6; z <= 5.61; z += 1.14) {
    b.box(0.5, 0.16, 1.1, 0, ridgeY + 0.05, z, { color: pick(ROOF), density: 0.6 });
  }
  // isi: bal jerami, peti, tong
  for (const [x, z] of [[-2.2, -3.4], [-2.2, -1.9], [-2.2, 2.6], [0.4, -3.8]]) {
    b.cyl(0.55, 1.05, x, 0.56, z,
      { color: 0xd9b95c, rz: Math.PI / 2, density: 0.45, friction: 0.9 });
  }
  b.box(0.85, 0.85, 0.85, 2.2, 0.43, 3.9, { color: pick(WOOD), density: 0.8 });
  b.box(0.75, 0.75, 0.75, 2.25, 1.23, 3.85, { color: pick(WOOD), density: 0.8, ry: 0.35 });
  b.cyl(0.32, 0.95, -3.0, 0.48, 4.4, { color: 0x7a4a28, density: 0.9 });
  b.cyl(0.32, 0.95, -2.3, 0.48, 4.55, { color: 0xb03a2e, density: 0.9, explosive: true });
}

// ---------------------------------------------------------------- sumur
function buildWell(ox, oz) {
  const b = makeBuilder(ox, oz, 0, 'Sumur');
  for (let row = 0; row < 2; row++) {
    const n = 10;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + row * (Math.PI / n);
      b.box(0.62, 0.42, 0.34, Math.cos(a) * 1.05, 0.21 + row * 0.44,
        Math.sin(a) * 1.05,
        { color: pick(STONE), ry: -(a + Math.PI / 2), density: 1.6 });
    }
  }
  b.box(0.15, 2.3, 0.15, -1.15, 1.15, 0, { color: pick(WOOD_DARK), density: 0.8 });
  b.box(0.15, 2.3, 0.15, 1.15, 1.15, 0, { color: pick(WOOD_DARK), density: 0.8 });
  b.cyl(0.09, 2.5, 0, 2.05, 0, { color: pick(WOOD), rz: Math.PI / 2, density: 0.7 });
  // atap kecil dua lereng
  for (const side of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      b.box(0.95, 0.07, 0.62, (k - 1) * 0.98, 2.62, side * 0.42,
        { color: pick(ROOF), rx: side * 0.62, density: 0.5 });
    }
  }
  b.box(0.42, 0.42, 0.42, 0, 1.35, 0, { color: pick(WOOD), density: 0.7 });
  b.box(0.07, 0.7, 0.07, 0, 1.85, 0, { color: 0x8a7a5c, density: 0.5 });
}

// ---------------------------------------------------------------- lapak pasar
function buildStall(ox, oz, yaw, stripeColor) {
  const b = makeBuilder(ox, oz, yaw, 'Lapak pasar');
  for (const [x, z] of [[-1.35, 0.85], [1.35, 0.85], [-1.35, -0.85], [1.35, -0.85]]) {
    b.box(0.13, 2.35, 0.13, x, 1.18, z, { color: pick(WOOD_DARK), density: 0.75 });
  }
  // meja lapak
  b.box(2.85, 0.09, 1.15, 0, 1.02, 0.3, { color: pick(WOOD), density: 0.65 });
  b.box(2.85, 0.75, 0.1, 0, 0.6, 0.85, { color: pick(WOOD), density: 0.65 });
  b.box(0.1, 0.75, 1.15, -1.38, 0.6, 0.3, { color: pick(WOOD), density: 0.65 });
  b.box(0.1, 0.75, 1.15, 1.38, 0.6, 0.3, { color: pick(WOOD), density: 0.65 });
  // kanopi bergaris miring
  for (let k = 0; k < 6; k++) {
    b.box(0.52, 0.06, 2.3, -1.32 + k * 0.53, 2.52, 0.05,
      { color: k % 2 ? stripeColor : 0xf2ead8, rx: -0.3, density: 0.4, friction: 0.7 });
  }
  // barang dagangan: kotak kecil warna-warni di meja
  const goods = [0xe86a92, 0xf2c94c, 0x7ed957, 0xf2994a, 0xb388eb];
  for (let k = 0; k < 5; k++) {
    b.box(0.34, 0.3, 0.34, -1.05 + k * 0.52, 1.22, 0.42,
      { color: goods[k % goods.length], density: 0.5, ry: k * 0.2 });
  }
  b.box(0.68, 0.68, 0.68, -1.75, 0.34, 0.9, { color: pick(WOOD), density: 0.8 });
  b.box(0.58, 0.58, 0.58, -1.7, 0.97, 0.85, { color: pick(WOOD), density: 0.8, ry: 0.3 });
  b.cyl(0.3, 0.88, 1.8, 0.44, 0.75, { color: 0x7a4a28, density: 0.9 });
}

// ---------------------------------------------------------------- properti tersebar
function barrel(x, z, explosive = false, building = 'Properti') {
  return addCylinderPiece(0.32, 0.95, x, 0.48, z, {
    color: explosive ? 0xb03a2e : pick([0x7a4a28, 0x84522e, 0x6e4426]),
    density: 0.9, explosive, building,
  });
}
function crate(x, z, s = 0.75, y = null, building = 'Properti') {
  return addPiece(s, s, s, x, y ?? s / 2, z,
    { color: pick(WOOD), density: 0.8, ry: rng() * 0.6, building });
}
function hayBale(x, z, building = 'Properti') {
  return addCylinderPiece(0.55, 1.05, x, 0.56, z, {
    color: 0xd9b95c, rz: Math.PI / 2, ry: rng() * Math.PI,
    density: 0.45, friction: 0.9, building,
  });
}
function fenceRun(x1, z1, x2, z2, building = 'Pagar') {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const yaw = Math.atan2(x2 - x1, z2 - z1);   // arah run = +z lokal
  const b = makeBuilder(x1, z1, yaw, building);
  const spans = Math.max(1, Math.round(len / 1.95));
  const spanLen = len / spans;
  for (let i = 0; i <= spans; i++) {
    b.box(0.14, 0.95, 0.14, 0, 0.48, i * spanLen,
      { color: pick(WOOD), density: 0.7 });
  }
  for (let i = 0; i < spans; i++) {
    const z = (i + 0.5) * spanLen;
    b.box(0.07, 0.16, spanLen - 0.05, 0, 0.78, z, { color: pick(WOOD), density: 0.6 });
    b.box(0.07, 0.16, spanLen - 0.05, 0, 0.42, z, { color: pick(WOOD), density: 0.6 });
  }
}

function buildProps() {
  // kelompok tong (merah = meledak)
  barrel(-20.6, 11.6); barrel(-19.9, 12.3, true); barrel(-20.4, 12.9);
  barrel(-19.7, 11.4);
  barrel(21.2, -16.6); barrel(21.9, -17.3, true); barrel(20.5, -17.4, true);
  barrel(21.6, -15.9);
  barrel(14.2, 4.6); barrel(14.9, 5.3, true); barrel(14.1, 5.6);
  barrel(5.9, 4.6, true); barrel(6.6, 5.2);
  barrel(-22.8, -15.6); barrel(-22.1, -16.3, true); barrel(-23.4, -16.5);
  barrel(14.3, 15.8); barrel(13.6, 16.5);
  barrel(-8.5, -3.5); barrel(8.8, -6.2, true);
  // peti
  crate(-6.2, 5.8); crate(-6.15, 5.75, 0.62, 1.06); crate(-5.4, 6.4, 0.68);
  crate(12.6, -3.2); crate(13.4, -2.6, 0.66);
  crate(-13.2, 10.5); crate(-12.5, 11.2, 0.64);
  crate(18.5, 12.8); crate(-18.8, -9.5); crate(6.8, 13.5, 0.7);
  crate(-9.8, 18.5); crate(24.5, -14.5); crate(-30.5, -13.5);
  crate(3.4, -10.5, 0.7); crate(-3.8, -12.5, 0.66);
  // bal jerami
  hayBale(-19.5, 18.5); hayBale(-18.3, 19.3); hayBale(-19.2, 20.4);
  hayBale(-11.5, -8.5); hayBale(-10.2, -9.3); hayBale(-11, -10.4);
  hayBale(11.5, -12.5); hayBale(12.8, -13.2); hayBale(16.5, -9.5);
  hayBale(-16.5, 24.5);
  // pagar
  fenceRun(2.3, 8, 2.3, 20);
  fenceRun(-2.3, -13, -2.3, -3);
  fenceRun(-16, -5.5, -6, -5.5);
  fenceRun(-16, -13.5, -16, -5.5);
  fenceRun(12.8, 13.5, 12.8, 24);
  fenceRun(-14.5, 1.2, -14.5, 7);
  fenceRun(19, -13, 19, -6);
}

// Titik bangunan untuk minimap + pengecualian pohon/rumput.
const BUILDING_SPOTS = [
  { name: 'Rumah', x: 0, z: 0, r: 8, color: '#ffb347', dot: 7 },
  { name: 'Kincir angin', x: -27, z: -20, r: 6.5, color: '#f2ead8', dot: 6 },
  { name: 'Menara batu', x: 26, z: -22, r: 7, color: '#c9c9c2', dot: 6.5 },
  { name: 'Lumbung', x: -25, z: 16, r: 9, color: '#c98d54', dot: 6.5 },
  { name: 'Sumur', x: 9, z: 9, r: 3, color: '#7fd4ff', dot: 4 },
  { name: 'Lapak pasar', x: 16, z: 0, r: 4, color: '#f2c94c', dot: 4.5 },
  { name: 'Lapak pasar', x: 16, z: 8, r: 4, color: '#f2c94c', dot: 4.5 },
  { name: 'Lapak pasar', x: -15, z: 4, r: 4, color: '#f2c94c', dot: 4.5 },
];
const POND = { x: 20, z: 20, r: 6 };

function buildVillage() {
  buildCottage();
  buildWindmill(-27, -20);
  buildKeep(26, -22);
  buildBarn(-25, 16);
  buildWell(9, 9);
  buildStall(16, 0, -Math.PI / 2, 0xc0392b);
  buildStall(16, 8, -Math.PI / 2, 0x2e6fb0);
  buildStall(-15, 4, Math.PI / 2, 0x3d9950);
  buildProps();
  // semua tidur sampai terganggu
  for (const p of pieces) p.body.sleep();
}

function clearPieces() {
  for (const p of pieces) {
    if (!p.dead) world.removeRigidBody(p.body);
    pieceGroup.remove(p.mesh);
  }
  pieces.length = 0;
}

function buildingCounts() {
  const counts = {};
  for (const p of pieces) {
    if (p.dead) continue;
    counts[p.building] = (counts[p.building] || 0) + 1;
  }
  return counts;
}

// ---------------------------------------------------------------- lingkungan (statis)
// Jalan setapak: [x1, z1, x2, z2, lebar]
const PATHS = [
  [0, 27, 0, -16, 2.4],
  [0, 4, 17.5, 4, 2.0],
  [0, 4, -14.5, 4, 2.0],
  [0, 16, -20.5, 16, 2.0],
  [0, -16, -13, -18, 2.0],
  [-13, -18, -24, -19.5, 2.0],
  [0, -16, 13, -19, 2.0],
  [13, -19, 22.5, -20.5, 2.0],
  [0, 20, 14.5, 20, 1.8],
  [9, 4, 9, 7.6, 1.6],
];

function distToSegment(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz || 1;
  let t = ((px - x1) * dx + (pz - z1) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function clearOfVillage(x, z, margin = 0) {
  for (const s of BUILDING_SPOTS) {
    if (Math.hypot(x - s.x, z - s.z) < s.r + margin) return false;
  }
  if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.6 + margin) return false;
  for (const [x1, z1, x2, z2, w] of PATHS) {
    if (distToSegment(x, z, x1, z1, x2, z2) < w / 2 + 0.7 + margin) return false;
  }
  if (Math.hypot(x, z - 17.5) < 3.5) return false;   // titik spawn
  return true;
}

function grassTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#69a84f';
  g.fillRect(0, 0, 256, 256);
  const shades = ['#5d9c44', '#74b558', '#639f49', '#7dbc60', '#58923f'];
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = shades[(rng() * shades.length) | 0];
    g.fillRect(rng() * 256, rng() * 256, 2 + rng() * 3, 3 + rng() * 5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const groundMesh = new THREE.Mesh(
  new THREE.CircleGeometry(112, 56),
  new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 }));
groundMesh.rotation.x = -Math.PI / 2;
groundMesh.receiveShadow = true;
scene.add(groundMesh);

// jalan setapak tanah
PATHS.forEach(([x1, z1, x2, z2, w], i) => {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, len), mat(0xc2a878, 1));
  const theta = Math.atan2(-(x2 - x1), -(z2 - z1));
  mesh.quaternion.setFromEuler(new THREE.Euler(0, theta, 0))
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
  mesh.position.set((x1 + x2) / 2, 0.02 + i * 0.0012, (z1 + z2) / 2);
  mesh.receiveShadow = true;
  scene.add(mesh);
});

// kolam kecil
{
  const sand = new THREE.Mesh(new THREE.CircleGeometry(POND.r + 0.9, 36),
    mat(0xd8c49a, 1));
  sand.rotation.x = -Math.PI / 2;
  sand.position.set(POND.x, 0.015, POND.z);
  sand.receiveShadow = true;
  scene.add(sand);
  const water = new THREE.Mesh(new THREE.CircleGeometry(POND.r, 36),
    new THREE.MeshStandardMaterial({
      color: 0x4a90c2, roughness: 0.18, metalness: 0.05,
      transparent: true, opacity: 0.92 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(POND.x, 0.045, POND.z);
  scene.add(water);
  const shallow = new THREE.Mesh(new THREE.CircleGeometry(POND.r * 0.62, 30),
    new THREE.MeshStandardMaterial({
      color: 0x7ab8d8, roughness: 0.25, transparent: true, opacity: 0.55 }));
  shallow.rotation.x = -Math.PI / 2;
  shallow.position.set(POND.x - 1, 0.055, POND.z - 0.8);
  scene.add(shallow);
  // ilalang di tepi kolam
  const reed = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.09, 1.15, 5), mat(0x4e8f3c), 90);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 90; i++) {
    const a = rng() * Math.PI * 2;
    const r = POND.r + 0.25 + rng() * 0.9;
    dummy.position.set(POND.x + Math.cos(a) * r, 0.55, POND.z + Math.sin(a) * r);
    dummy.rotation.set((rng() - 0.5) * 0.3, rng() * 3, (rng() - 0.5) * 0.3);
    const sc = 0.8 + rng() * 0.7;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    reed.setMatrixAt(i, dummy.matrix);
  }
  scene.add(reed);
}

// pagar batas dunia: tiang instanced + dua pita rel melingkar
{
  const R = 104;
  const n = 220;
  const posts = new THREE.InstancedMesh(boxGeo(0.16, 1.05, 0.16), mat(0x7c5630), n);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * R, 0.52, Math.sin(a) * R);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    posts.setMatrixAt(i, dummy.matrix);
  }
  scene.add(posts);
  for (const y of [0.45, 0.82]) {
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, 0.13, 140, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x8a6238, roughness: 0.95, side: THREE.DoubleSide }));
    band.position.y = y;
    scene.add(band);
  }
}

// bukit jauh
for (const [x, z, r, h] of [[-120, -130, 80, 26], [90, -150, 95, 32],
                            [-165, -30, 70, 20], [160, -55, 78, 24],
                            [0, -195, 120, 38], [-150, 80, 85, 22],
                            [150, 95, 90, 25], [30, 185, 110, 30]]) {
  const hill = new THREE.Mesh(new THREE.ConeGeometry(r, h, 24), mat(0x5c9450, 1));
  hill.position.set(x, h / 2 - 2, z);
  scene.add(hill);
}

// awan: gumpalan bola pipih yang melayang pelan
const clouds = [];
const cloudMat = new THREE.MeshStandardMaterial({
  color: 0xffffff, roughness: 1, flatShading: true,
  transparent: true, opacity: 0.92 });
for (let i = 0; i < 14; i++) {
  const cloud = new THREE.Group();
  const puffs = 3 + ((rng() * 3) | 0);
  for (let k = 0; k < puffs; k++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(2.6 + rng() * 3, 10, 8),
      cloudMat);
    s.position.set(k * 3.1 - puffs * 1.2, rng() * 0.9, rng() * 2.4 - 1.2);
    s.scale.y = 0.45;
    cloud.add(s);
  }
  cloud.position.set(rng() * 320 - 160, 44 + rng() * 18, rng() * 280 - 190);
  scene.add(cloud);
  clouds.push(cloud);
}

// pohon + batu (statis, punya collider)
function makeTreeVisual(s = 1) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22 * s, 0.34 * s, 2.4 * s, 8), mat(0x6e4a2a));
  trunk.position.y = 1.2 * s;
  trunk.castShadow = true;
  tree.add(trunk);
  const greens = [0x3f7d33, 0x4a8a3a, 0x35702c];
  for (let i = 0; i < 3; i++) {
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry((1.7 - i * 0.38) * s, 12, 10),
      mat(greens[(rng() * greens.length) | 0]));
    ball.position.set((rng() - 0.5) * 0.7 * s, (3.0 + i * 1.05) * s,
      (rng() - 0.5) * 0.7 * s);
    ball.castShadow = true;
    tree.add(ball);
  }
  return tree;
}
function addTree(x, z, s = 1) {
  const tree = makeTreeVisual(s);
  tree.position.set(x, 0, z);
  tree.rotation.y = rng() * Math.PI * 2;
  scene.add(tree);
  const b = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(x, 1.2 * s, z));
  world.createCollider(RAPIER.ColliderDesc.cylinder(1.2 * s, 0.36 * s), b);
}
{
  let placed = 0;
  let guard = 0;
  while (placed < 46 && guard++ < 900) {
    const a = rng() * Math.PI * 2;
    const r = 13 + rng() * 84;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!clearOfVillage(x, z, 1.2)) continue;
    addTree(x, z, 0.85 + rng() * 0.75);
    placed++;
  }
  // beberapa pohon peneduh dekat desa
  for (const [x, z, s] of [[-8.5, -7, 1.25], [11, -9, 1.35], [-12, 12.5, 1.0],
                           [12.5, 15, 1.1], [-7, 23, 1.15], [7.5, 24.5, 1.0]]) {
    addTree(x, z, s);
  }
}

function addRock(x, z, s) {
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0),
    mat(STONE[(rng() * STONE.length) | 0]));
  rock.position.set(x, s * 0.45, z);
  rock.rotation.set(rng() * 3, rng() * 3, rng() * 3);
  rock.castShadow = true;
  rock.receiveShadow = true;
  scene.add(rock);
  const b = world.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(x, s * 0.45, z));
  world.createCollider(RAPIER.ColliderDesc.ball(s * 0.85), b);
}
{
  let placed = 0;
  let guard = 0;
  while (placed < 20 && guard++ < 500) {
    const a = rng() * Math.PI * 2;
    const r = 10 + rng() * 88;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!clearOfVillage(x, z, 0.4)) continue;
    addRock(x, z, 0.5 + rng() * 0.8);
    placed++;
  }
  // batu tepi kolam
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    addRock(POND.x + Math.cos(a) * (POND.r + 1.1),
      POND.z + Math.sin(a) * (POND.r + 1.1), 0.45 + rng() * 0.5);
  }
}

// rumput & bunga hias (instanced, tanpa fisika)
{
  const tuft = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.14, 0.42, 5), mat(0x4e8f3c), 1700);
  const dummy = new THREE.Object3D();
  let placed = 0;
  let guard = 0;
  while (placed < 1700 && guard++ < 9000) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 104;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!clearOfVillage(x, z, -0.6)) continue;
    dummy.position.set(x, 0.2, z);
    dummy.rotation.set((rng() - 0.5) * 0.35, rng() * 3, (rng() - 0.5) * 0.35);
    const sc = 0.8 + rng() * 0.9;
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    tuft.setMatrixAt(placed++, dummy.matrix);
  }
  tuft.count = placed;
  scene.add(tuft);

  const flower = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.09, 8, 6),
    new THREE.MeshStandardMaterial({ roughness: 0.7 }), 340);
  const colors = [0xe86a92, 0xf2c94c, 0xffffff, 0xb388eb, 0xf2994a];
  placed = 0;
  guard = 0;
  while (placed < 340 && guard++ < 4000) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 95;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (!clearOfVillage(x, z, -0.4)) continue;
    dummy.position.set(x, 0.32, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    flower.setMatrixAt(placed, dummy.matrix);
    flower.setColorAt(placed,
      new THREE.Color(colors[(rng() * colors.length) | 0]));
    placed++;
  }
  flower.count = placed;
  scene.add(flower);
}

// ---------------------------------------------------------------- partikel
const P_MAX = 6000;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(P_MAX * 3);
const pCol = new Float32Array(P_MAX * 3);
const pSize = new Float32Array(P_MAX);
const pAlpha = new Float32Array(P_MAX);
for (let i = 0; i < P_MAX; i++) pPos[i * 3 + 1] = -999;
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 3));
pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
const pMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
    varying vec3 vC; varying float vA;
    void main(){ vC = aColor; vA = aAlpha;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = min(aSize * (240.0 / max(1.0, -mv.z)), 64.0);
      gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; varying float vA;
    void main(){ vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      float a = smoothstep(0.5, 0.05, d) * vA;
      if (a < 0.003) discard;
      gl_FragColor = vec4(vC, a); }`,
});
const pPoints = new THREE.Points(pGeo, pMat);
pPoints.frustumCulled = false;
scene.add(pPoints);

const particles = [];
let pCursor = 0;
const tmpColor = new THREE.Color();
function spawnParticle(x, y, z, vx, vy, vz, life, color, size, grav = 0, drag = 0) {
  tmpColor.set(color);
  particles[pCursor] = {
    x, y, z, vx, vy, vz, life, maxLife: life,
    r: tmpColor.r, g: tmpColor.g, b: tmpColor.b, size, grav, drag,
  };
  pCursor = (pCursor + 1) % P_MAX;
}
function burst(center, count, speed, life, colors, size, upBias = 0.4, grav = -2) {
  for (let i = 0; i < count; i++) {
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    const sp = speed * (0.25 + Math.random() * 0.95);
    spawnParticle(
      center.x, center.y, center.z,
      Math.sin(ph) * Math.cos(th) * sp,
      Math.cos(ph) * sp + speed * upBias,
      Math.sin(ph) * Math.sin(th) * sp,
      life * (0.5 + Math.random() * 0.8),
      pick(colors), size * (0.6 + Math.random() * 0.9), grav, 1.4);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < P_MAX; i++) {
    const p = particles[i];
    if (!p || p.life <= 0) { pAlpha[i] = 0; continue; }
    p.life -= dt;
    if (p.life <= 0) { pAlpha[i] = 0; pPos[i * 3 + 1] = -999; continue; }
    p.vy += p.grav * dt;
    const dr = Math.max(0, 1 - p.drag * dt);
    p.vx *= dr; p.vy *= dr; p.vz *= dr;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.y < 0.05) { p.y = 0.05; p.vy = Math.abs(p.vy) * 0.35; }
    pPos[i * 3] = p.x; pPos[i * 3 + 1] = p.y; pPos[i * 3 + 2] = p.z;
    pCol[i * 3] = p.r; pCol[i * 3 + 1] = p.g; pCol[i * 3 + 2] = p.b;
    pSize[i] = p.size;
    pAlpha[i] = Math.min(1, (p.life / p.maxLife) * 1.6);
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.aColor.needsUpdate = true;
  pGeo.attributes.aSize.needsUpdate = true;
  pGeo.attributes.aAlpha.needsUpdate = true;
}

// kilatan cahaya (pool)
const flashes = [];
for (let i = 0; i < 4; i++) {
  const l = new THREE.PointLight(0xffa040, 0, 30, 1.6);
  scene.add(l);
  flashes.push({ light: l, t: 0 });
}
function flash(pos, color, intensity) {
  const f = flashes.find((f) => f.t <= 0) || flashes[0];
  f.light.position.copy(pos);
  f.light.color.set(color);
  f.light.intensity = intensity;
  f.t = 0.28;
}

// ---------------------------------------------------------------- suara (sintesis, tanpa file)
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch (e) { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function noiseBurst({ dur = 0.5, freq0 = 1200, freq1 = 60, gain = 0.6,
                      type = 'lowpass' } = {}) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * dur,
    audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 2.2);
  }
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filter = audioCtx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq0, t);
  filter.frequency.exponentialRampToValueAtTime(Math.max(freq1, 1), t + dur);
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(filter).connect(g).connect(audioCtx.destination);
  src.start();
}
function tone({ type = 'sine', f0 = 440, f1 = null, dur = 0.3, gain = 0.15,
                delay = 0 } = {}) {
  if (!audioCtx) return;
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (f1) osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}
const boomSound = (big) => noiseBurst({
  dur: big ? 0.95 : 0.45, freq0: big ? 850 : 1400, freq1: 55,
  gain: big ? 0.9 : 0.5 });
const whooshSound = () => tone({
  type: 'sawtooth', f0: 620, f1: 140, dur: 0.28, gain: 0.1 });
const thunderSound = () => {
  noiseBurst({ dur: 0.9, freq0: 3200, freq1: 70, gain: 0.75 });
  tone({ type: 'square', f0: 1800, f1: 300, dur: 0.16, gain: 0.06 });
};
const iceSound = () => {
  tone({ type: 'sine', f0: 1560, f1: 2340, dur: 0.35, gain: 0.12 });
  tone({ type: 'sine', f0: 2090, f1: 3130, dur: 0.3, gain: 0.08, delay: 0.07 });
  noiseBurst({ dur: 0.4, freq0: 5200, freq1: 2600, gain: 0.12, type: 'highpass' });
};
const windSound = () => noiseBurst({
  dur: 0.85, freq0: 500, freq1: 1900, gain: 0.34, type: 'bandpass' });
const gravitySound = () => {
  tone({ type: 'sine', f0: 160, f1: 55, dur: 1.6, gain: 0.22 });
  tone({ type: 'triangle', f0: 320, f1: 110, dur: 1.6, gain: 0.1 });
};
const growSound = () => {
  [523, 659, 784, 1047].forEach((f, i) =>
    tone({ type: 'triangle', f0: f, dur: 0.32, gain: 0.11, delay: i * 0.09 }));
};
const timeSound = () => {
  tone({ type: 'sine', f0: 880, f1: 220, dur: 1.1, gain: 0.16 });
  tone({ type: 'sine', f0: 1320, f1: 330, dur: 1.1, gain: 0.08 });
};
const quakeSound = () => noiseBurst({
  dur: 2.3, freq0: 220, freq1: 38, gain: 0.85 });
// teknik anime (M4)
const orbSound = () => {
  tone({ type: 'sawtooth', f0: 170, f1: 760, dur: 0.55, gain: 0.1 });
  tone({ type: 'sine', f0: 340, f1: 1180, dur: 0.55, gain: 0.08 });
  noiseBurst({ dur: 0.5, freq0: 700, freq1: 2400, gain: 0.14, type: 'bandpass' });
};
const beamSound = () => {
  tone({ type: 'sawtooth', f0: 95, f1: 62, dur: 1.25, gain: 0.16 });
  tone({ type: 'square', f0: 1240, f1: 880, dur: 0.22, gain: 0.05 });
  noiseBurst({ dur: 1.2, freq0: 2600, freq1: 900, gain: 0.2, type: 'bandpass' });
};
const clawSound = () => {
  noiseBurst({ dur: 0.55, freq0: 4600, freq1: 500, gain: 0.4, type: 'highpass' });
  tone({ type: 'square', f0: 2400, f1: 420, dur: 0.2, gain: 0.06 });
  tone({ type: 'square', f0: 1900, f1: 360, dur: 0.18, gain: 0.05, delay: 0.09 });
};
const blackFlameSound = () => {
  noiseBurst({ dur: 1.5, freq0: 850, freq1: 110, gain: 0.32 });
  tone({ type: 'sine', f0: 112, f1: 52, dur: 1.5, gain: 0.18 });
};
const skyOrbSound = () => {
  [392, 523, 659, 784].forEach((f, i) =>
    tone({ type: 'triangle', f0: f, dur: 0.9, gain: 0.09, delay: i * 0.16 }));
  tone({ type: 'sine', f0: 196, f1: 392, dur: 1.3, gain: 0.12 });
};
const voidSound = () => {
  tone({ type: 'sine', f0: 620, f1: 74, dur: 1.9, gain: 0.2 });
  tone({ type: 'triangle', f0: 930, f1: 118, dur: 1.9, gain: 0.09 });
};
const cloneSound = () => {
  [659, 880, 1109].forEach((f, i) =>
    tone({ type: 'triangle', f0: f, dur: 0.22, gain: 0.12, delay: i * 0.08 }));
};

// ---------------------------------------------------------------- pemain
const player = {
  pos: new THREE.Vector3(0, 1.7, 17.5),
  vel: new THREE.Vector3(),
  yaw: 0, pitch: -0.04,
  onGround: true,
  frozen: false,     // untuk screenshot panorama verifikasi
};
const keys = {};
let pointerLocked = false;
const overlay = document.getElementById('overlay');
const shotMode = new URLSearchParams(location.search).has('shot');
if (shotMode) overlay.classList.add('hidden');

overlay.addEventListener('click', () => {
  ensureAudio();
  canvas.requestPointerLock();
});
canvas.addEventListener('click', () => {
  ensureAudio();
  if (!pointerLocked) canvas.requestPointerLock();
});
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  overlay.classList.toggle('hidden', pointerLocked || shotMode);
  overlay.querySelector('p').textContent =
    pointerLocked ? 'Klik untuk bermain' : 'Klik untuk lanjut';
});
document.addEventListener('mousemove', (e) => {
  if (!pointerLocked) return;
  player.yaw -= e.movementX * 0.0021;
  player.pitch -= e.movementY * 0.0021;
  player.pitch = Math.max(-1.45, Math.min(1.45, player.pitch));
});
document.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (digit) {
    const order = e.shiftKey ? ANIME_ORDER : SPELL_ORDER;
    const spell = order[Number(digit[1]) - 1];
    if (spell) setSpell(spell);
  }
  if (e.code === 'KeyR') resetWorld();
  if (e.code === 'KeyM' && !e.repeat) toggleMinimap();
  if (e.code === 'Space') e.preventDefault();
});
document.addEventListener('keyup', (e) => { keys[e.code] = false; });
document.addEventListener('mousedown', (e) => {
  if (pointerLocked && e.button === 0) castSpell();
});

function lookDir() {
  const cp = Math.cos(player.pitch);
  return new THREE.Vector3(
    -Math.sin(player.yaw) * cp, Math.sin(player.pitch), -Math.cos(player.yaw) * cp);
}

let shake = 0;
function updatePlayer(dt) {
  if (!player.frozen) {
    const fwd = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    const right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
    const wish = new THREE.Vector3();
    if (keys.KeyW) wish.add(fwd);
    if (keys.KeyS) wish.sub(fwd);
    if (keys.KeyD) wish.add(right);
    if (keys.KeyA) wish.sub(right);
    const speed = (keys.ShiftLeft || keys.ShiftRight) ? 12.5 : 7.5;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(speed);
    const accel = player.onGround ? 14 : 3.5;
    player.vel.x += (wish.x - player.vel.x) * Math.min(1, accel * dt);
    player.vel.z += (wish.z - player.vel.z) * Math.min(1, accel * dt);
    if (keys.Space && player.onGround) {
      player.vel.y = 5.6;
      player.onGround = false;
    }
    player.vel.y -= 15 * dt;
    player.pos.addScaledVector(player.vel, dt);
    if (player.pos.y <= 1.7) {
      player.pos.y = 1.7;
      player.vel.y = 0;
      player.onGround = true;
    }
    const distXZ = Math.hypot(player.pos.x, player.pos.z);
    if (distXZ > 101) {
      player.pos.x *= 101 / distXZ;
      player.pos.z *= 101 / distXZ;
    }
  }
  camera.position.copy(player.pos);
  if (shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    shake *= Math.pow(0.0018, dt);
  }
  camera.quaternion.setFromEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'));
}

// ---------------------------------------------------------------- spell registry
const SPELL_ORDER = ['fire', 'explosion', 'tornado', 'lightning', 'ice',
  'wind', 'gravity', 'grow', 'time'];
// teknik anime (M4), tombol Shift+1..7; cooldown lebih panjang,
// makin OP makin lama.
const ANIME_ORDER = ['orbVortex', 'kiBeam', 'clawBolt', 'blackFlame',
  'skyOrb', 'voidDome', 'shadowClones'];
const SPELL_CD = {
  fire: 0.28, explosion: 0.85, tornado: 1.0, lightning: 0.9, ice: 0.8,
  wind: 0.6, gravity: 2.2, grow: 1.2, time: 6,
  bigExplosion: 2.5, quake: 3, firestorm: 3, twinTornado: 2.5,
  orbVortex: 4, kiBeam: 6, clawBolt: 3, blackFlame: 5,
  skyOrb: 10, voidDome: 8, shadowClones: 12,
};
const SPELL_ICONS = {
  fire: '<path d="M12 3c2 3.5 5 5.5 5 9a5 5 0 0 1-10 0c0-2 1-3.5 2-5 .3 1.2 1 2 2 2.5C10.7 7 11 5 12 3z"/>',
  explosion: '<path d="M12 2l1.8 5.2L19 5l-2.2 4.8L22 12l-5.2 2.2L19 19l-5.2-2.2L12 22l-1.8-5.2L5 19l2.2-4.8L2 12l5.2-2.2L5 5l5.2 2.2z"/><circle cx="12" cy="12" r="1.7"/>',
  tornado: '<path d="M4 4h16M6 8h12M8 12h9M10 16h6M11.5 20h3"/>',
  lightning: '<path d="M13 2L5 13h5l-1.5 9L17 10h-5z"/>',
  ice: '<path d="M12 3v18M5 7l14 10M19 7L5 17M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5"/>',
  wind: '<path d="M3 8h10a3 3 0 1 0-3-3M2 12h14a3 3 0 1 1-3 3M4 16h7"/>',
  gravity: '<circle cx="12" cy="12" r="2.6"/><circle cx="12" cy="12" r="8" stroke-dasharray="3 3"/>',
  grow: '<path d="M12 21v-8M12 13c0-3.5-2.5-5.5-6.5-5.5 0 4 2 6 5 6M12 11c0-3.5 2.5-5.5 6.5-5.5 0 4-2 6-5 6"/>',
  time: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  orbVortex: '<path d="M12 12m-1.6 0a1.6 1.6 0 1 1 3.2 0a3.6 3.6 0 1 1-7.2 0a6.2 6.2 0 1 1 12.4 0a8.8 8.8 0 1 1-17.6 0"/>',
  kiBeam: '<path d="M12 3.5l7 11.5H5z"/><path d="M12 15v6.5M8.5 15L7 21.5M15.5 15l1.5 6.5"/>',
  clawBolt: '<path d="M6 3c1.2 6 .8 12-1.6 18M12 3c1.2 6 .8 12-1.6 18M18 3c1.2 6 .8 12-1.6 18"/>',
  blackFlame: '<path d="M12 3c2 3.5 5 5.5 5 9a5 5 0 0 1-10 0c0-2 1-3.5 2-5 .3 1.2 1 2 2 2.5C10.7 7 11 5 12 3z"/><circle cx="12" cy="14.5" r="2"/>',
  skyOrb: '<circle cx="12" cy="9.5" r="5"/><path d="M12 1.5v2M4.5 4.5L6 6M19.5 4.5L18 6M3 20.5h18M7 16.8h10"/>',
  voidDome: '<path d="M4 20a8 8 0 0 1 16 0z"/><path d="M9.2 10.2l5.6 5.6M14.8 10.2l-5.6 5.6"/>',
  shadowClones: '<circle cx="12" cy="6" r="2.4"/><path d="M8 21c0-4 1.8-6.5 4-6.5s4 2.5 4 6.5M4.6 8.6a2 2 0 1 1 .1 0M19.4 8.6a2 2 0 1 1 .1 0M2.6 21c.2-3 1.2-5 2.8-5.6M21.4 21c-.2-3-1.2-5-2.8-5.6"/>',
};

let activeSpell = 'fire';
const cooldowns = {};
for (const name of Object.keys(SPELL_CD)) cooldowns[name] = 0;

// spell bar HUD bawah: baris dasar 1-9, baris teknik anime Shift+1-7
const spellBarEl = document.getElementById('spellBar');
const slotEls = {};
function buildSpellRow(order, keyLabel, anime) {
  const row = document.createElement('div');
  row.className = 'spellRow';
  order.forEach((name, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot' + (anime ? ' anime' : '') +
      (name === activeSpell ? ' active' : '');
    slot.dataset.spell = name;
    slot.innerHTML =
      `<div class="cd"></div><span class="key">${keyLabel(i)}</span>` +
      `<svg viewBox="0 0 24 24">${SPELL_ICONS[name]}</svg>` +
      `<div class="name">${SPELL_LABELS[name]}</div>`;
    row.appendChild(slot);
    slotEls[name] = slot;
  });
  spellBarEl.appendChild(row);
}
buildSpellRow(SPELL_ORDER, (i) => `${i + 1}`, false);
buildSpellRow(ANIME_ORDER, (i) => `⇧${i + 1}`, true);
function setSpell(name) {
  if (!SPELL_CD[name]) return;
  activeSpell = name;
  for (const key of [...SPELL_ORDER, ...ANIME_ORDER]) {
    slotEls[key].classList.toggle('active', key === name);
  }
}
let spellBarTimer = 0;
function updateSpellBar(dt) {
  spellBarTimer -= dt;
  if (spellBarTimer > 0) return;
  spellBarTimer = 0.05;
  for (const name of [...SPELL_ORDER, ...ANIME_ORDER]) {
    const frac = cooldowns[name] > 0
      ? Math.min(1, cooldowns[name] / SPELL_CD[name]) : 0;
    slotEls[name].querySelector('.cd').style.height = `${frac * 100}%`;
  }
}

// ---------------------------------------------------------------- jam simulasi
let simTime = 0;        // waktu fisika (melambat saat spell Waktu)
let realTime = 0;       // waktu nyata
let timeSlowUntil = 0;  // realTime kapan perlambatan berakhir
const timeFxEl = document.getElementById('timeFx');
function timeScaleNow() {
  return realTime < timeSlowUntil ? 0.25 : 1;
}

// ---------------------------------------------------------------- bidik & ledakan
const raycaster = new THREE.Raycaster();
function aimTargets() {
  const targets = [groundMesh];
  for (const p of pieces) if (!p.dead) targets.push(p.mesh);
  return targets;
}
function aimPoint(maxDist = 110) {
  raycaster.set(camera.position, lookDir());
  raycaster.far = maxDist;
  const hits = raycaster.intersectObjects(aimTargets(), false);
  if (hits.length) return hits[0].point.clone();
  return camera.position.clone().addScaledVector(lookDir(), 34);
}

// tong merah: dijadwalkan meledak berantai dengan jeda kecil
let barrelsExploded = 0;
function scheduleBarrel(piece, delay) {
  if (piece.dead || piece.exploded || piece.detonateAt > 0) return;
  piece.detonateAt = simTime + delay;
}
function detonateBarrel(piece) {
  if (piece.dead || piece.exploded) return;
  piece.exploded = true;
  piece.dead = true;
  barrelsExploded++;
  const t = piece.body.translation();
  piece.mesh.visible = false;
  world.removeRigidBody(piece.body);
  explode(new THREE.Vector3(t.x, t.y + 0.2, t.z), 6.5, 13,
    { particles: 150, pSpeed: 12, flash: 340 });
}

// ledakan: impuls radial ke potongan di sekitar titik
function explode(center, radius, power, opts = {}) {
  for (const p of pieces) {
    if (p.dead) continue;
    const t = p.body.translation();
    const dx = t.x - center.x, dy = t.y - center.y, dz = t.z - center.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > radius) continue;
    const fall = Math.pow(1 - dist / radius, 1.35);
    if (p.explosive && fall > 0.06) {
      scheduleBarrel(p, 0.1 + Math.random() * 0.28);
    }
    const inv = 1 / Math.max(dist, 0.35);
    const m = p.body.mass();
    const dv = power * fall;
    p.body.wakeUp();
    p.body.applyImpulse({
      x: dx * inv * dv * m,
      y: (dy * inv * 0.75 + 0.62) * dv * m,
      z: dz * inv * dv * m,
    }, true);
    p.body.applyTorqueImpulse({
      x: (Math.random() - 0.5) * dv * m * 0.22,
      y: (Math.random() - 0.5) * dv * m * 0.22,
      z: (Math.random() - 0.5) * dv * m * 0.22,
    }, true);
  }
  burst(center, opts.particles ?? 130, opts.pSpeed ?? 11, 1.15,
    opts.colors ?? [0xffd27a, 0xff9a3c, 0xff6a26, 0xfff3c4], 2.6, 0.35, -3.5);
  burst(center, 40, (opts.pSpeed ?? 11) * 0.45, 1.7,
    opts.dustColors ?? [0x8a7a68, 0x6e6050], 3.4, 0.5, -1.2);
  flash(center, opts.flashColor ?? 0xffa040, opts.flash ?? 260);
  if (opts.sound === 'thunder') thunderSound();
  else if (opts.sound !== 'none') boomSound(power > 10 || opts.sound === 'big');
  const dCam = camera.position.distanceTo(center);
  shake = Math.min(0.55, shake +
    (power * 2.2) / Math.max(dCam, 4) * 0.14 * (opts.shakeScale ?? 1));
}

// ---------------------------------------------------------------- proyektil (api, es, bola pusaran, tembakan klon)
const projectiles = [];
const projectileGeo = new THREE.SphereGeometry(0.21, 14, 12);
const PROJECTILE_STYLE = {
  fire: { color: 0xffb347, light: 0xff8a30, speed: 38, scale: 1 },
  ice: { color: 0xbfe9ff, light: 0x7fd4ff, speed: 38, scale: 1 },
  orb: { color: 0xa8e2ff, light: 0x5ec8ff, speed: 30, scale: 2.5 },
};
function castProjectile(kind, origin = null, targetPoint = null) {
  const style = PROJECTILE_STYLE[kind];
  const from = origin || camera.position.clone()
    .addScaledVector(lookDir(), 0.9);
  const dir = targetPoint
    ? targetPoint.clone().sub(from).normalize()
    : lookDir();
  const mesh = new THREE.Mesh(projectileGeo,
    new THREE.MeshBasicMaterial({ color: style.color }));
  mesh.scale.setScalar(style.scale);
  mesh.position.copy(from);
  scene.add(mesh);
  const light = new THREE.PointLight(style.light,
    kind === 'orb' ? 150 : 60, kind === 'orb' ? 18 : 13, 1.8);
  mesh.add(light);
  projectiles.push({
    mesh, light, kind,
    vel: dir.multiplyScalar(style.speed),
    life: kind === 'orb' ? 3.5 : 4,
  });
  if (kind === 'orb') orbSound();
  else whooshSound();
}
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const pr = projectiles[i];
    pr.life -= dt;
    pr.vel.y -= (pr.kind === 'orb' ? 1.7 : 3.2) * dt;
    const prev = pr.mesh.position.clone();
    pr.mesh.position.addScaledVector(pr.vel, dt);
    const isIce = pr.kind === 'ice';
    const isOrb = pr.kind === 'orb';
    const trailCount = isOrb ? 9 : 3;
    for (let k = 0; k < trailCount; k++) {
      // bola pusaran: partikel berputar mengelilingi bola
      const swirlA = realTime * 14 + k * 2.4;
      const swirlR = isOrb ? 0.55 : 0.12;
      spawnParticle(
        pr.mesh.position.x + Math.cos(swirlA) * swirlR +
          (Math.random() - 0.5) * 0.2,
        pr.mesh.position.y + Math.sin(swirlA * 1.3) * swirlR * 0.7 +
          (Math.random() - 0.5) * 0.2,
        pr.mesh.position.z + Math.sin(swirlA) * swirlR +
          (Math.random() - 0.5) * 0.2,
        (Math.random() - 0.5) * 1.4,
        (isIce ? -0.4 : 1.2) + Math.random(),
        (Math.random() - 0.5) * 1.4,
        0.42,
        isIce ? pick([0xbfe9ff, 0x7fd4ff, 0xe8f7ff])
          : isOrb ? pick([0xa8e2ff, 0x5ec8ff, 0xffffff])
          : pick([0xffc46b, 0xff8a30, 0xff6a26]),
        isOrb ? 2.8 : 2.0, isIce ? -1.5 : 2.2, 1.5);
    }
    if (isOrb) {
      // menggerus: potongan di jalur bola terpental menyamping + maju
      const c = pr.mesh.position;
      const fwd = pr.vel.clone().normalize();
      for (const p of pieces) {
        if (p.dead) continue;
        const t = p.body.translation();
        const dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 3.4) continue;
        const fall = 1 - dist / 3.4;
        const inv = 1 / Math.max(dist, 0.4);
        const m = p.body.mass();
        p.body.wakeUp();
        p.body.applyImpulse({
          x: (dx * inv * 15 + fwd.x * 11) * fall * dt * m * 3,
          y: (dy * inv * 9 + 5) * fall * dt * m * 3,
          z: (dz * inv * 15 + fwd.z * 11) * fall * dt * m * 3,
        }, true);
        p.body.applyTorqueImpulse({
          x: (Math.random() - 0.5) * 7 * fall * dt * m * 3,
          y: (Math.random() - 0.5) * 7 * fall * dt * m * 3,
          z: (Math.random() - 0.5) * 7 * fall * dt * m * 3,
        }, true);
        if (p.explosive && fall > 0.35) scheduleBarrel(p, 0.12);
      }
    }
    const step = pr.mesh.position.clone().sub(prev);
    raycaster.set(prev, step.clone().normalize());
    raycaster.far = step.length() + (isOrb ? 0.55 : 0.25);
    const hits = raycaster.intersectObjects(aimTargets(), false);
    const hitGround = pr.mesh.position.y < (isOrb ? 0.55 : 0.22);
    // tabrakan swept-sphere: proyektil punya radius visual, jadi
    // potongan yang tersentuh bolanya ikut kena (raycast saja terlalu
    // tipis: tembakan lurus bisa lolos lewat celah antar bata).
    let sweptHit = null;
    if (!hits.length && !hitGround) {
      const projR = 0.21 * pr.mesh.scale.x;
      const segLen2 = step.lengthSq() || 1;
      let bestU = Infinity;
      for (const p of pieces) {
        if (p.dead) continue;
        const c = p.mesh.position;
        const relX = c.x - prev.x, relY = c.y - prev.y, relZ = c.z - prev.z;
        const u = Math.max(0, Math.min(1,
          (relX * step.x + relY * step.y + relZ * step.z) / segLen2));
        if (u >= bestU) continue;
        const dx = relX - step.x * u;
        const dy = relY - step.y * u;
        const dz = relZ - step.z * u;
        const threshold = p.radius + projR;
        if (dx * dx + dy * dy + dz * dz < threshold * threshold) {
          bestU = u;
          sweptHit = prev.clone().addScaledVector(step, u);
        }
      }
    }
    if (hits.length || sweptHit || hitGround || pr.life <= 0) {
      const at = hits.length ? hits[0].point
        : sweptHit || pr.mesh.position.clone()
          .setY(Math.max(pr.mesh.position.y, isOrb ? 0.6 : 0.25));
      if (isIce) freezeAt(at, 5.5, 5);
      else if (isOrb) {
        explode(at, 7.5, 18, {
          particles: 240, pSpeed: 13, flash: 520, flashColor: 0x5ec8ff,
          colors: [0xa8e2ff, 0x5ec8ff, 0xffffff, 0xffd27a],
          sound: 'big',
        });
      } else explode(at, 3.6, 8.5, { particles: 90, pSpeed: 8, flash: 170 });
      scene.remove(pr.mesh);
      projectiles.splice(i, 1);
    }
  }
}

// ---------------------------------------------------------------- es: bekukan potongan
const iceMat = new THREE.MeshStandardMaterial({
  color: 0xbfe6ff, roughness: 0.22, transparent: true, opacity: 0.94,
  emissive: 0x2a5a7a, emissiveIntensity: 0.35 });
const frozenPieces = new Set();
function freezeAt(center, radius, dur) {
  let count = 0;
  for (const p of pieces) {
    if (p.dead) continue;
    const t = p.body.translation();
    if (Math.hypot(t.x - center.x, t.y - center.y, t.z - center.z) > radius) {
      continue;
    }
    if (!frozenPieces.has(p)) {
      p.origMat = p.mesh.material;
      p.mesh.material = iceMat;
      frozenPieces.add(p);
    }
    p.frozenUntil = simTime + dur;
    p.body.setLinearDamping(3.5);
    p.body.setAngularDamping(3.5);
    try { p.body.setGravityScale(0.12, false); } catch (e) { /* abaikan */ }
    count++;
  }
  burst(center, 110, 6.5, 1.1, [0xbfe9ff, 0x7fd4ff, 0xe8f7ff, 0xffffff],
    2.2, 0.25, -2.5);
  flash(center, 0x7fd4ff, 200);
  iceSound();
  return count;
}
function thawPiece(p) {
  // kalau masih terbakar api hitam, visual hangusnya tetap
  p.mesh.material = p.charred ? charMat : (p.origMat || p.baseMat);
  p.origMat = null;
  p.frozenUntil = 0;
  if (!p.dead) {
    p.body.setLinearDamping(0.02);
    p.body.setAngularDamping(0.08);
    try { p.body.setGravityScale(1, true); } catch (e) { /* abaikan */ }
  }
  frozenPieces.delete(p);
}
function updateFrozen() {
  for (const p of [...frozenPieces]) {
    if (p.dead || simTime >= p.frozenUntil) thawPiece(p);
  }
}

// ---------------------------------------------------------------- tornado (+ badai api, kembar)
const tornadoes = [];
function castTornadoAt(at, type = 'normal') {
  const isFire = type === 'fire';
  const group = new THREE.Group();
  const coneMat = new THREE.MeshBasicMaterial({
    color: isFire ? 0xff8a30 : 0xeaf2f2, transparent: true,
    opacity: isFire ? 0.2 : 0.16, side: THREE.DoubleSide, depthWrite: false });
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 0.65, 9.5, 26, 1, true), coneMat);
  outer.position.y = 4.75;
  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 0.4, 9.5, 20, 1, true), coneMat.clone());
  inner.material.opacity = isFire ? 0.28 : 0.22;
  inner.position.y = 4.75;
  group.add(outer, inner);
  group.position.set(at.x, 0, at.z);
  scene.add(group);
  const dur = isFire ? 7 : 6.5;
  tornadoes.push({
    group, outer, inner, type,
    center: new THREE.Vector3(at.x, 0, at.z),
    t: dur, dur, nextBurst: 0.4,
  });
  burst(new THREE.Vector3(at.x, 0.5, at.z), 60, 6, 1.2,
    isFire ? [0xff9a3c, 0xff6a26, 0xffd27a] : [0xd8e4e0, 0xb9c9c2],
    3.0, 0.9, 1.5);
  if (isFire) boomSound(false);
}
function updateTornadoes(dt) {
  for (let i = tornadoes.length - 1; i >= 0; i--) {
    const tor = tornadoes[i];
    tor.t -= dt;
    const fade = Math.min(1, tor.t / 0.9, (tor.dur - tor.t) / 0.5 + 0.15);
    tor.outer.rotation.y += dt * 9;
    tor.inner.rotation.y -= dt * 13;
    tor.group.position.x = tor.center.x + Math.sin(simTime * 1.6) * 0.35;
    tor.group.position.z = tor.center.z + Math.cos(simTime * 1.3) * 0.35;
    const baseOuter = tor.type === 'fire' ? 0.2 : 0.16;
    const baseInner = tor.type === 'fire' ? 0.28 : 0.22;
    tor.outer.material.opacity = baseOuter * fade;
    tor.inner.material.opacity = baseInner * fade;
    const isFire = tor.type === 'fire';
    for (let k = 0; k < 7; k++) {
      const h = Math.random() * 8.5;
      const r = 0.6 + h * 0.32;
      const a = Math.random() * Math.PI * 2;
      spawnParticle(
        tor.center.x + Math.cos(a) * r, h + 0.3, tor.center.z + Math.sin(a) * r,
        -Math.sin(a) * 9, 4.5 + Math.random() * 3, Math.cos(a) * 9,
        0.85,
        isFire ? pick([0xff9a3c, 0xff6a26, 0xffd27a])
               : pick([0xcfe0d8, 0xaec6ba, 0x93aa9e]),
        1.9, 0, 0.25);
    }
    if (isFire) {
      tor.nextBurst -= dt;
      if (tor.nextBurst <= 0 && tor.t > 0.6) {
        tor.nextBurst = 0.55;
        const a = Math.random() * Math.PI * 2;
        explode(new THREE.Vector3(
          tor.center.x + Math.cos(a) * 2.4, 0.8,
          tor.center.z + Math.sin(a) * 2.4),
          4.2, 6.5, { particles: 55, pSpeed: 7, flash: 150, sound: 'none' });
      }
    }
    if (tor.t <= 0) {
      scene.remove(tor.group);
      tornadoes.splice(i, 1);
    }
  }
}
function tornadoForces(dt) {
  for (const tor of tornadoes) {
    const c = tor.group.position;
    const R = 7.5;
    const strength = tor.type === 'fire' ? 1.3 : 1;
    for (const p of pieces) {
      if (p.dead) continue;
      const t = p.body.translation();
      const dx = t.x - c.x, dz = t.z - c.z;
      const dist = Math.hypot(dx, dz);
      if (dist > R || t.y > 10.5) continue;
      const s = Math.pow(1 - dist / R, 0.8) * strength;
      const inv = 1 / Math.max(dist, 0.4);
      const m = p.body.mass();
      p.body.wakeUp();
      p.body.applyImpulse({
        x: (-dz * inv * 30 - dx * inv * 7) * s * dt * m,
        y: (30 * Math.max(0, 1 - t.y / 10) + 4) * s * dt * m,
        z: (dx * inv * 30 - dz * inv * 7) * s * dt * m,
      }, true);
      p.body.applyTorqueImpulse({
        x: (Math.random() - 0.5) * 2.4 * s * dt * m,
        y: (Math.random() - 0.5) * 2.4 * s * dt * m,
        z: (Math.random() - 0.5) * 2.4 * s * dt * m,
      }, true);
    }
  }
}

// ---------------------------------------------------------------- petir
const lightningFx = [];
function castBoltBetween(from, to, life = 0.24, color = 0xfff6c0) {
  const group = new THREE.Group();
  scene.add(group);
  const fx = {
    group, from: from.clone(), to: to.clone(), color,
    t: life, nextRegen: 0,
  };
  lightningFx.push(fx);
  regenBolt(fx);
  return fx;
}
function castLightningAt(point) {
  explode(point, 5.5, 11.5, {
    particles: 120, pSpeed: 10, flash: 520, flashColor: 0xcfe0ff,
    colors: [0xfff2a0, 0xffe95e, 0xffffff, 0xaac8ff],
    dustColors: [0x8a8a7a, 0x6e6e60], sound: 'thunder',
  });
  castBoltBetween(
    new THREE.Vector3(point.x + (Math.random() - 0.5) * 3, 42,
      point.z + (Math.random() - 0.5) * 3),
    point, 0.24);
}
function regenBolt(fx) {
  while (fx.group.children.length) {
    const child = fx.group.children.pop();
    fx.group.remove(child);
    child.geometry.dispose();
  }
  const matBolt = new THREE.MeshBasicMaterial({
    color: fx.color, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false });
  let prev = fx.from.clone();
  const segs = 9;
  for (let s = 1; s <= segs; s++) {
    const t = s / segs;
    const next = fx.from.clone().lerp(fx.to, t);
    if (s < segs) {
      const jitter = 1.15 * (1 - Math.abs(t - 0.5) * 1.2);
      next.x += (Math.random() - 0.5) * 2 * jitter;
      next.y += (Math.random() - 0.5) * 1.4 * jitter;
      next.z += (Math.random() - 0.5) * 2 * jitter;
    }
    const len = prev.distanceTo(next);
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, len, 5), matBolt);
    seg.position.copy(prev).add(next).multiplyScalar(0.5);
    seg.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), next.clone().sub(prev).normalize());
    fx.group.add(seg);
    prev = next;
  }
}
function updateLightning(dt) {
  for (let i = lightningFx.length - 1; i >= 0; i--) {
    const fx = lightningFx[i];
    fx.t -= dt;
    fx.nextRegen -= dt;
    if (fx.t <= 0) {
      scene.remove(fx.group);
      lightningFx.splice(i, 1);
    } else if (fx.nextRegen <= 0) {
      fx.nextRegen = 0.07;
      regenBolt(fx);
    }
  }
}

// ---------------------------------------------------------------- angin
function castWind() {
  const dir = lookDir();
  const origin = camera.position;
  let pushed = 0;
  for (const p of pieces) {
    if (p.dead) continue;
    const t = p.body.translation();
    const to = new THREE.Vector3(t.x - origin.x, t.y - origin.y, t.z - origin.z);
    const dist = to.length();
    if (dist > 17 || dist < 0.01) continue;
    const cos = to.dot(dir) / dist;
    if (cos < 0.8) continue;
    const cone = (cos - 0.8) / 0.2;
    const fall = (1 - dist / 17) * cone;
    const dv = 3 + 17 * fall;
    const m = p.body.mass();
    p.body.wakeUp();
    p.body.applyImpulse({
      x: dir.x * dv * m,
      y: (dir.y * 0.6 + 0.22) * dv * m,
      z: dir.z * dv * m,
    }, true);
    p.body.applyTorqueImpulse({
      x: (Math.random() - 0.5) * dv * m * 0.3,
      y: (Math.random() - 0.5) * dv * m * 0.3,
      z: (Math.random() - 0.5) * dv * m * 0.3,
    }, true);
    if (p.explosive && dv > 11) scheduleBarrel(p, 0.15 + Math.random() * 0.2);
    pushed++;
  }
  // garis aliran partikel ke depan
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0))
    .normalize();
  const up = new THREE.Vector3().crossVectors(right, dir).normalize();
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 2.6;
    const start = origin.clone().addScaledVector(dir, 1)
      .addScaledVector(right, Math.cos(a) * r)
      .addScaledVector(up, Math.sin(a) * r);
    spawnParticle(start.x, start.y, start.z,
      dir.x * (16 + Math.random() * 10), dir.y * 8 + 0.6,
      dir.z * (16 + Math.random() * 10),
      0.55, pick([0xe6f5df, 0xcfe8c8, 0xffffff]), 1.7, 0, 0.6);
  }
  windSound();
  return pushed;
}

// ---------------------------------------------------------------- gravitasi
const gravityWells = [];
function castGravityAt(point) {
  const center = point.clone();
  center.y = Math.max(center.y + 1.6, 1.8);
  const group = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 14),
    new THREE.MeshBasicMaterial({ color: 0x1c1030 }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.85, 18, 14),
    new THREE.MeshBasicMaterial({
      color: 0x8a5adf, transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.05, 8, 40),
    new THREE.MeshBasicMaterial({
      color: 0xb388eb, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = Math.PI / 2.4;
  const light = new THREE.PointLight(0x9a6ae0, 160, 20, 1.7);
  group.add(core, halo, ring, light);
  group.position.copy(center);
  scene.add(group);
  gravityWells.push({ group, ring, halo, center, t: 2.6, dur: 2.6 });
  gravitySound();
  burst(center, 50, 4, 0.9, [0xb388eb, 0x8a5adf, 0xe0ccff], 2.0, 0.1, 0);
}
function gravityForces(dt) {
  for (const well of gravityWells) {
    const R = 13;
    for (const p of pieces) {
      if (p.dead) continue;
      const t = p.body.translation();
      const dx = well.center.x - t.x;
      const dy = well.center.y - t.y;
      const dz = well.center.z - t.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > R || dist < 0.05) continue;
      const accel = 16 + 62 * Math.pow(1 - dist / R, 1.2);
      const inv = 1 / dist;
      const m = p.body.mass();
      // tarikan ke pusat + sedikit putaran mengelilingi
      const tx = -dz * inv * 7;
      const tz = dx * inv * 7;
      p.body.wakeUp();
      p.body.applyImpulse({
        x: (dx * inv * accel + tx) * dt * m,
        y: dy * inv * accel * dt * m,
        z: (dz * inv * accel + tz) * dt * m,
      }, true);
    }
  }
}
function updateGravity(dt) {
  for (let i = gravityWells.length - 1; i >= 0; i--) {
    const well = gravityWells[i];
    well.t -= dt;
    well.ring.rotation.z += dt * 5;
    const pulse = 1 + Math.sin(simTime * 9) * 0.14;
    well.halo.scale.setScalar(pulse * (0.7 + 0.5 * (1 - well.t / well.dur)));
    // partikel tersedot masuk
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = 2.5 + Math.random() * 4;
      const y = well.center.y + (Math.random() - 0.5) * 3;
      const x = well.center.x + Math.cos(a) * r;
      const z = well.center.z + Math.sin(a) * r;
      spawnParticle(x, y, z,
        (well.center.x - x) * 1.7, (well.center.y - y) * 1.7,
        (well.center.z - z) * 1.7,
        0.55, pick([0xb388eb, 0xe0ccff, 0x8a5adf]), 1.8, 0, 0);
    }
    if (well.t <= 0) {
      scene.remove(well.group);
      gravityWells.splice(i, 1);
      explode(well.center, 10.5, 14, {
        particles: 200, pSpeed: 13, flash: 420, flashColor: 0xb388eb,
        colors: [0xb388eb, 0xe0ccff, 0xffd27a, 0xff9a3c],
      });
    }
  }
}

// ---------------------------------------------------------------- tumbuh
const grownTrees = [];
function castGrowAt(point) {
  const tree = makeTreeVisual(1.15);
  tree.position.set(point.x, 0, point.z);
  tree.scale.setScalar(0.05);
  scene.add(tree);
  grownTrees.push({
    group: tree, x: point.x, z: point.z,
    born: simTime, dur: 1.3, body: null,
  });
  if (grownTrees.length > 20) {
    const old = grownTrees.shift();
    scene.remove(old.group);
    if (old.body) world.removeRigidBody(old.body);
  }
  burst(new THREE.Vector3(point.x, 0.4, point.z), 70, 4.5, 1.1,
    [0x7ed957, 0xa5e88a, 0x4caf50, 0xd9b95c], 2.0, 0.9, -2);
  flash(new THREE.Vector3(point.x, 1.6, point.z), 0x7ed957, 130);
  growSound();
}
function growForces(dt) {
  for (const gt of grownTrees) {
    const age = simTime - gt.born;
    if (age > gt.dur) continue;
    for (const p of pieces) {
      if (p.dead) continue;
      const t = p.body.translation();
      const dx = t.x - gt.x;
      const dz = t.z - gt.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.7 || t.y > 7) continue;
      const fall = 1 - dist / 2.7;
      const inv = 1 / Math.max(dist, 0.3);
      const m = p.body.mass();
      p.body.wakeUp();
      p.body.applyImpulse({
        x: dx * inv * 24 * fall * dt * m,
        y: 17 * fall * dt * m,
        z: dz * inv * 24 * fall * dt * m,
      }, true);
    }
  }
}
function updateGrownTrees() {
  for (const gt of grownTrees) {
    const age = simTime - gt.born;
    if (age <= gt.dur) {
      const t = Math.min(1, age / gt.dur);
      const ease = 1 - Math.pow(1 - t, 3);
      gt.group.scale.setScalar(0.05 + 0.95 * ease);
      if (t >= 1 && !gt.body) {
        gt.body = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed().setTranslation(gt.x, 1.4, gt.z));
        world.createCollider(RAPIER.ColliderDesc.cylinder(1.4, 0.42), gt.body);
      }
    }
  }
}

// ---------------------------------------------------------------- waktu
function castTime() {
  timeSlowUntil = realTime + 4;
  timeFxEl.style.opacity = '1';
  timeSound();
  burst(camera.position.clone().addScaledVector(lookDir(), 3),
    60, 3.5, 1.2, [0x8ab6ff, 0xcfe0ff, 0xffffff], 2.0, 0.2, 0);
}

// ---------------------------------------------------------------- gempa (combo)
const quakes = [];
function castQuakeAt(point) {
  quakes.push({
    center: new THREE.Vector3(point.x, 0, point.z),
    t: 2.4, nextPulse: 0,
  });
  quakeSound();
  shake = Math.max(shake, 0.3);
}
function updateQuakes(dt) {
  for (let i = quakes.length - 1; i >= 0; i--) {
    const q = quakes[i];
    q.t -= dt;
    q.nextPulse -= dt;
    if (q.nextPulse <= 0 && q.t > 0) {
      q.nextPulse = 0.14;
      const R = 26;
      for (const p of pieces) {
        if (p.dead) continue;
        const t = p.body.translation();
        const dist = Math.hypot(t.x - q.center.x, t.z - q.center.z);
        if (dist > R || t.y > 3.2) continue;
        const fall = 1 - dist / R;
        const m = p.body.mass();
        p.body.wakeUp();
        p.body.applyImpulse({
          x: (Math.random() - 0.5) * 3.4 * fall * m,
          y: (2.1 + Math.random() * 2.6) * fall * m,
          z: (Math.random() - 0.5) * 3.4 * fall * m,
        }, true);
        if (p.explosive && dist < 10 && Math.random() < 0.5) {
          scheduleBarrel(p, 0.1 + Math.random() * 0.3);
        }
      }
      const dCam = Math.hypot(camera.position.x - q.center.x,
        camera.position.z - q.center.z);
      if (dCam < 42) shake = Math.max(shake, 0.24 * (1 - dCam / 42) + 0.05);
      for (let k = 0; k < 26; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 20;
        spawnParticle(q.center.x + Math.cos(a) * r, 0.25,
          q.center.z + Math.sin(a) * r,
          (Math.random() - 0.5) * 1.6, 1.4 + Math.random() * 2,
          (Math.random() - 0.5) * 1.6,
          1.1, pick([0xc9a877, 0xa88a68, 0x8a7a68]), 3.0, -1.4, 1.2);
      }
    }
    if (q.t <= 0) quakes.splice(i, 1);
  }
}

// ---------------------------------------------------------------- teknik anime (M4)

// Gelombang Ki: beam energi lurus dari kamera ke titik bidik ±1,2 dtk.
const beams = [];
function castKiBeam() {
  const group = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 1, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x7ef0d4, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide }));
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.15, 1, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xeafffa, transparent: true, opacity: 0.92,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  group.add(outer, core);
  scene.add(group);
  const beam = {
    group, outer, core, t: 1.2, dur: 1.2,
    origin: camera.position.clone(), end: aimPoint(90),
  };
  beams.push(beam);
  beamSound();
  shake = Math.min(0.55, shake + 0.14);
  updateBeamTransform(beam);
}
function updateBeamTransform(beam) {
  const dir = lookDir();
  const right = new THREE.Vector3().crossVectors(dir,
    new THREE.Vector3(0, 1, 0)).normalize();
  beam.origin = camera.position.clone().addScaledVector(dir, 0.85)
    .addScaledVector(right, 0.22);
  beam.origin.y -= 0.16;
  beam.end = aimPoint(90);
  const seg = beam.end.clone().sub(beam.origin);
  const len = Math.max(seg.length(), 0.1);
  const mid = beam.origin.clone().add(beam.end).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), seg.normalize());
  for (const mesh of [beam.outer, beam.core]) {
    mesh.position.copy(mid);
    mesh.quaternion.copy(quat);
    mesh.scale.set(1, len, 1);
  }
}
function updateBeams(dt) {
  for (let i = beams.length - 1; i >= 0; i--) {
    const beam = beams[i];
    beam.t -= dt;
    if (beam.t <= 0) {
      scene.remove(beam.group);
      beams.splice(i, 1);
      continue;
    }
    updateBeamTransform(beam);
    const flicker = 0.75 + Math.random() * 0.45;
    beam.outer.material.opacity = 0.32 * flicker;
    beam.core.material.opacity = 0.92 * flicker;
    shake = Math.min(0.4, shake + dt * 0.55);
    // semburan partikel di titik kena + aliran sepanjang beam
    burst(beam.end, 7, 5.5, 0.5, [0x7ef0d4, 0xeafffa, 0xffd27a], 2.2, 0.4, -2);
    for (let k = 0; k < 5; k++) {
      const t = Math.random();
      const p = beam.origin.clone().lerp(beam.end, t);
      spawnParticle(p.x, p.y, p.z,
        (Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 1.6,
        (Math.random() - 0.5) * 1.6,
        0.3, pick([0x7ef0d4, 0xeafffa]), 1.9, 0, 0.5);
    }
    if (Math.random() < 0.3) flash(beam.end, 0x7ef0d4, 190);
  }
}
function beamForces(dt) {
  for (const beam of beams) {
    const seg = beam.end.clone().sub(beam.origin);
    const len2 = seg.lengthSq() || 1;
    const dirN = seg.clone().normalize();
    for (const p of pieces) {
      if (p.dead) continue;
      const t = p.body.translation();
      const rel = new THREE.Vector3(t.x, t.y, t.z).sub(beam.origin);
      const u = Math.max(0, Math.min(1, rel.dot(seg) / len2));
      const closest = beam.origin.clone().addScaledVector(seg, u);
      const dx = t.x - closest.x, dy = t.y - closest.y, dz = t.z - closest.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 2.1) continue;
      const fall = 1 - dist / 2.1;
      const inv = 1 / Math.max(dist, 0.35);
      const m = p.body.mass();
      p.body.wakeUp();
      p.body.applyImpulse({
        x: (dx * inv * 30 + dirN.x * 20) * fall * dt * m,
        y: (dy * inv * 22 + 6) * fall * dt * m,
        z: (dz * inv * 30 + dirN.z * 20) * fall * dt * m,
      }, true);
      p.body.applyTorqueImpulse({
        x: (Math.random() - 0.5) * 9 * fall * dt * m,
        y: (Math.random() - 0.5) * 9 * fall * dt * m,
        z: (Math.random() - 0.5) * 9 * fall * dt * m,
      }, true);
      if (p.explosive && fall > 0.3) scheduleBarrel(p, 0.1);
    }
  }
}

// Sabit Petir: sambaran menyapu kerucut di depan pemain.
function castClawBolt() {
  const dir = lookDir();
  const origin = camera.position;
  let hit = 0;
  for (const p of pieces) {
    if (p.dead) continue;
    const t = p.body.translation();
    const to = new THREE.Vector3(t.x - origin.x, t.y - origin.y,
      t.z - origin.z);
    const dist = to.length();
    if (dist > 21 || dist < 0.01) continue;
    const cos = to.dot(dir) / dist;
    if (cos < 0.74) continue;
    const cone = (cos - 0.74) / 0.26;
    const fall = (1 - dist / 21) * (0.35 + 0.65 * cone);
    const dv = 4 + 13 * fall;
    const m = p.body.mass();
    p.body.wakeUp();
    p.body.applyImpulse({
      x: dir.x * dv * m + (Math.random() - 0.5) * 2.4 * m,
      y: (6.5 * fall + 1.6) * m,
      z: dir.z * dv * m + (Math.random() - 0.5) * 2.4 * m,
    }, true);
    p.body.applyTorqueImpulse({
      x: (Math.random() - 0.5) * dv * m * 0.4,
      y: (Math.random() - 0.5) * dv * m * 0.4,
      z: (Math.random() - 0.5) * dv * m * 0.4,
    }, true);
    if (p.explosive && fall > 0.4) scheduleBarrel(p, 0.12);
    hit++;
  }
  // visual: lima sambaran ungu dari dekat kamera menyapu kerucut
  const right = new THREE.Vector3().crossVectors(dir,
    new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, dir).normalize();
  const from = origin.clone().addScaledVector(dir, 0.7);
  from.y -= 0.14;
  const aim = aimPoint(40);
  for (let i = 0; i < 5; i++) {
    const spread = (i - 2) * 2.6;
    const to = aim.clone().addScaledVector(right, spread)
      .addScaledVector(up, (Math.random() - 0.5) * 2.2);
    to.y = Math.max(to.y, 0.3);
    castBoltBetween(from.clone().addScaledVector(right, (i - 2) * 0.14),
      to, 0.34, 0xe6d4ff);
    burst(to, 26, 5, 0.7, [0xc9a0ff, 0xe6d4ff, 0xffffff], 2.0, 0.5, -2);
  }
  flash(aim, 0xc9a0ff, 380);
  clawSound();
  shake = Math.min(0.55, shake + 0.16);
  return hit;
}

// Api Hitam: zona api hitam-ungu; potongan menghitam, melemah, runtuh.
const charMat = new THREE.MeshStandardMaterial({
  color: 0x17121f, roughness: 0.95,
  emissive: 0x3a1470, emissiveIntensity: 0.55 });
const charredPieces = new Set();
const blackFlames = [];
function charPiece(p) {
  if (!p.charred) {
    p.charred = true;
    p.burnSince = simTime;
    charredPieces.add(p);
  }
  p.mesh.material = charMat;
  p.burnedUntil = simTime + 1.4;
}
function uncharPiece(p) {
  p.charred = false;
  p.burnedUntil = 0;
  if (p.origMat === charMat) p.origMat = p.baseMat;
  p.mesh.material = frozenPieces.has(p) ? iceMat : p.baseMat;
  charredPieces.delete(p);
}
function castBlackFlameAt(point) {
  const center = new THREE.Vector3(point.x, Math.max(point.y, 0.3), point.z);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(5.2, 36),
    new THREE.MeshBasicMaterial({
      color: 0x140a24, transparent: true, opacity: 0.55,
      depthWrite: false }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(center.x, 0.06, center.z);
  scene.add(disc);
  const light = new THREE.PointLight(0x8a4dff, 130, 17, 1.7);
  light.position.set(center.x, center.y + 1.6, center.z);
  scene.add(light);
  blackFlames.push({ center, disc, light, r: 5.2, t: 5, dur: 5 });
  blackFlameSound();
  burst(center, 70, 4, 1.1, [0x8a4dff, 0xc9a0ff, 0x2a1a4a], 2.4, 0.9, 1.5);
}
function updateBlackFlames(dt) {
  for (let i = blackFlames.length - 1; i >= 0; i--) {
    const zone = blackFlames[i];
    zone.t -= dt;
    zone.light.intensity = 110 + Math.sin(simTime * 11) * 35;
    // partikel api hitam-ungu menjilat naik
    for (let k = 0; k < 9; k++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * zone.r;
      spawnParticle(
        zone.center.x + Math.cos(a) * r, 0.25,
        zone.center.z + Math.sin(a) * r,
        (Math.random() - 0.5) * 0.8, 1.8 + Math.random() * 2.2,
        (Math.random() - 0.5) * 0.8,
        0.9, pick([0x8a4dff, 0x5a2adf, 0xc9a0ff, 0x1c1030]),
        2.6, 1.6, 0.7);
    }
    if (zone.t <= 0) {
      scene.remove(zone.disc);
      scene.remove(zone.light);
      blackFlames.splice(i, 1);
      continue;
    }
    for (const p of pieces) {
      if (p.dead) continue;
      const t = p.body.translation();
      const dxz = Math.hypot(t.x - zone.center.x, t.z - zone.center.z);
      if (dxz > zone.r || t.y > zone.center.y + 6.5) continue;
      charPiece(p);
      const age = simTime - p.burnSince;
      // melemah: dorongan acak makin kuat seiring lama terbakar,
      // struktur kehilangan pegangan lalu runtuh/terpental pelan
      const strength = Math.min(2.6, 0.5 + age * 0.85);
      const m = p.body.mass();
      p.body.wakeUp();
      p.body.applyImpulse({
        x: (Math.random() - 0.5) * strength * dt * m * 2.2,
        y: (Math.random() - 0.28) * strength * dt * m * 1.5,
        z: (Math.random() - 0.5) * strength * dt * m * 2.2,
      }, true);
      p.body.applyTorqueImpulse({
        x: (Math.random() - 0.5) * strength * dt * m * 0.8,
        y: (Math.random() - 0.5) * strength * dt * m * 0.8,
        z: (Math.random() - 0.5) * strength * dt * m * 0.8,
      }, true);
      if (p.explosive && age > 1.3) scheduleBarrel(p, 0.3);
    }
  }
}
function updateCharred() {
  for (const p of [...charredPieces]) {
    if (p.dead || simTime >= p.burnedUntil) uncharPiece(p);
  }
}

// Bola Langit: bola energi raksasa terbentuk di langit, lalu jatuh.
const skyOrbs = [];
function castSkyOrbAt(point) {
  const group = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4 }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.45, 24, 18),
    new THREE.MeshBasicMaterial({
      color: 0xffd95e, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.07, 8, 44),
    new THREE.MeshBasicMaterial({
      color: 0xffe9a8, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.rotation.x = Math.PI / 2.3;
  const light = new THREE.PointLight(0xffd95e, 900, 70, 1.5);
  group.add(core, halo, ring, light);
  const target = new THREE.Vector3(point.x, Math.max(point.y, 0.4), point.z);
  group.position.set(target.x, 30, target.z);
  group.scale.setScalar(0.2);
  scene.add(group);
  skyOrbs.push({
    group, ring, halo, target, phase: 'charge', t: 1.3, vy: 0,
  });
  skyOrbSound();
}
function updateSkyOrbs(dt) {
  for (let i = skyOrbs.length - 1; i >= 0; i--) {
    const orb = skyOrbs[i];
    const pos = orb.group.position;
    if (orb.phase === 'charge') {
      orb.t -= dt;
      const grown = 1 - Math.max(orb.t, 0) / 1.3;
      orb.group.scale.setScalar(0.2 + grown * 3.0);
      orb.ring.rotation.z += dt * 2.4;
      // partikel energi tersedot masuk + terangkat dari tanah
      for (let k = 0; k < 7; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = 4 + Math.random() * 6;
        const x = pos.x + Math.cos(a) * r;
        const z = pos.z + Math.sin(a) * r;
        const y = pos.y + (Math.random() - 0.5) * 5;
        spawnParticle(x, y, z,
          (pos.x - x) * 0.9, (pos.y - y) * 0.9, (pos.z - z) * 0.9,
          0.8, pick([0xffd95e, 0xffe9a8, 0xffffff]), 2.4, 0, 0);
      }
      // puing yang sudah bergerak di bawah ikut terangkat pelan oleh
      // tarikan bola (yang tidur tidak dibangunkan: desa utuh tetap
      // utuh sampai bola jatuh)
      for (const p of pieces) {
        if (p.dead || p.body.isSleeping()) continue;
        const t = p.body.translation();
        const dxz = Math.hypot(t.x - orb.target.x, t.z - orb.target.z);
        if (dxz > 9 || t.y > 12) continue;
        const fall = 1 - dxz / 9;
        p.body.applyImpulse(
          { x: 0, y: 5.5 * fall * dt * p.body.mass(), z: 0 }, true);
      }
      if (orb.t <= 0) orb.phase = 'fall';
    } else {
      orb.vy -= 30 * dt;
      pos.y += orb.vy * dt;
      orb.ring.rotation.z += dt * 6;
      for (let k = 0; k < 8; k++) {
        spawnParticle(
          pos.x + (Math.random() - 0.5) * 4.5,
          pos.y + 1.5 + Math.random() * 2.5,
          pos.z + (Math.random() - 0.5) * 4.5,
          (Math.random() - 0.5) * 2, 3 + Math.random() * 3,
          (Math.random() - 0.5) * 2,
          0.6, pick([0xffd95e, 0xffe9a8, 0xff9a3c]), 3.0, 0, 0.8);
      }
      if (pos.y <= orb.target.y + 1.2) {
        scene.remove(orb.group);
        skyOrbs.splice(i, 1);
        explode(orb.target, 16, 30, {
          particles: 430, pSpeed: 20, flash: 950, flashColor: 0xffd95e,
          colors: [0xfff3c4, 0xffd95e, 0xff9a3c, 0xffffff],
          sound: 'big', shakeScale: 1.9,
        });
      }
    }
  }
}

// Ruang Hampa: kubah gelap mengangkat puing, lalu pecah menghantam.
const voidDomes = [];
function castVoidDomeAt(point) {
  const center = new THREE.Vector3(
    point.x, Math.max(point.y, 0.6) + 2.4, point.z);
  const group = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(7.5, 30, 20),
    new THREE.MeshBasicMaterial({
      color: 0x1c1030, transparent: true, opacity: 0.34,
      side: THREE.DoubleSide, depthWrite: false }));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(7.5, 0.09, 8, 52),
    new THREE.MeshBasicMaterial({
      color: 0x8a7ae0, transparent: true, opacity: 0.8,
      blending: THREE.AdditiveBlending, depthWrite: false }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -2.4;
  const light = new THREE.PointLight(0x6a5adf, 220, 26, 1.6);
  group.add(dome, rim, light);
  group.position.copy(center);
  group.scale.setScalar(0.25);
  scene.add(group);
  voidDomes.push({ group, dome, rim, center, r: 7.5, t: 3.4, dur: 3.4 });
  voidSound();
}
function voidForces(dt) {
  for (const dome of voidDomes) {
    for (const p of pieces) {
      if (p.dead) continue;
      const t = p.body.translation();
      const dx = dome.center.x - t.x;
      const dy = dome.center.y - t.y;
      const dz = dome.center.z - t.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > dome.r || dist < 0.05) continue;
      const fall = 1 - dist / dome.r;
      const m = p.body.mass();
      // terangkat + tersedot ke tengah + berputar mengelilingi
      const inv = 1 / Math.max(Math.hypot(dx, dz), 0.4);
      p.body.wakeUp();
      p.body.applyImpulse({
        x: (dx * 1.15 - dz * inv * 6.5 * fall) * dt * m,
        y: (15 + 13 * fall + dy * 1.6) * dt * m,
        z: (dz * 1.15 + dx * inv * 6.5 * fall) * dt * m,
      }, true);
      p.body.applyTorqueImpulse({
        x: (Math.random() - 0.5) * 3 * dt * m,
        y: (Math.random() - 0.5) * 3 * dt * m,
        z: (Math.random() - 0.5) * 3 * dt * m,
      }, true);
      if (p.explosive && fall > 0.55) scheduleBarrel(p, 0.2);
    }
  }
}
function updateVoidDomes(dt) {
  for (let i = voidDomes.length - 1; i >= 0; i--) {
    const dome = voidDomes[i];
    dome.t -= dt;
    const age = dome.dur - dome.t;
    const grow = Math.min(1, age / 0.45);
    const pulse = 1 + Math.sin(simTime * 7) * 0.025;
    dome.group.scale.setScalar((0.25 + 0.75 * grow) * pulse);
    dome.rim.rotation.z += dt * 1.6;
    // partikel tersedot menyusuri kubah ke dalam
    for (let k = 0; k < 6; k++) {
      const a = Math.random() * Math.PI * 2;
      const y = dome.center.y - 2 + Math.random() * 6;
      const x = dome.center.x + Math.cos(a) * dome.r * 0.95;
      const z = dome.center.z + Math.sin(a) * dome.r * 0.95;
      spawnParticle(x, y, z,
        (dome.center.x - x) * 0.85, 1.6 + Math.random() * 1.6,
        (dome.center.z - z) * 0.85,
        0.85, pick([0x8a7ae0, 0xb8a8ff, 0x4a3a8a]), 2.2, 0, 0);
    }
    if (dome.t <= 0) {
      scene.remove(dome.group);
      voidDomes.splice(i, 1);
      explode(dome.center, 10.5, 17, {
        particles: 280, pSpeed: 14, flash: 560, flashColor: 0x6a5adf,
        colors: [0x8a7ae0, 0xb8a8ff, 0xe0ccff, 0xffd27a],
        sound: 'big', shakeScale: 1.4,
      });
    }
  }
}

// Seribu Bayangan: 3 klon tembus pandang ikut menembak Api.
const clones = [];
let cloneShots = 0;
function makeCloneVisual() {
  const group = new THREE.Group();
  const mats = [];
  const ghost = (color, opacity) => {
    const m = new THREE.MeshStandardMaterial({
      color, roughness: 0.85, transparent: true, opacity,
      depthWrite: false, emissive: 0x2a4a7a, emissiveIntensity: 0.35 });
    mats.push({ mat: m, base: opacity });
    return m;
  };
  const robe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.44, 1.18, 12), ghost(0x3a4a8a, 0.55));
  robe.position.y = 0.59;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 12),
    ghost(0xe8b48c, 0.6));
  head.position.y = 1.38;
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.62, 14),
    ghost(0x2e3a72, 0.6));
  hat.position.y = 1.78;
  hat.rotation.z = 0.1;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 16),
    ghost(0x2e3a72, 0.6));
  brim.position.y = 1.52;
  const arm = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.07, 0.62, 8), ghost(0x3a4a8a, 0.55));
  arm.rotation.x = Math.PI / 2.25;
  arm.position.set(0.24, 1.08, -0.26);
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xffb347, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false });
  mats.push({ mat: orbMat, base: 0.85 });
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), orbMat);
  orb.position.set(0.24, 1.14, -0.56);
  group.add(robe, head, hat, brim, arm, orb);
  return { group, mats };
}
function clearClones() {
  for (const c of clones) scene.remove(c.group);
  clones.length = 0;
}
function castShadowClones() {
  clearClones();
  // offset [kanan, maju] relatif terhadap pemain: dua di samping
  // agak ke depan (kelihatan di tepi layar), satu di belakang
  const offsets = [[-2.0, 1.7], [2.0, 1.7], [0, -1.9]];
  offsets.forEach(([ox, oz], i) => {
    const { group, mats } = makeCloneVisual();
    scene.add(group);
    clones.push({
      group, mats, offset: new THREE.Vector2(ox, oz),
      t: 6, nextShot: 0.4 + i * 0.32, seed: i * 2.1,
    });
  });
  cloneSound();
  updateClones(0);
  for (const c of clones) {
    burst(c.group.position.clone().add(new THREE.Vector3(0, 1, 0)),
      42, 3.2, 0.9, [0x9ad1ff, 0xcfe8ff, 0xffffff], 2.0, 0.7, 0.5);
  }
}
function updateClones(dt) {
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  for (let i = clones.length - 1; i >= 0; i--) {
    const c = clones[i];
    c.t -= dt;
    if (c.t <= 0) {
      scene.remove(c.group);
      clones.splice(i, 1);
      continue;
    }
    // klon menjaga posisi relatif terhadap pemain, melayang halus
    const ox = c.offset.x * cos - c.offset.y * sin;
    const oz = -c.offset.x * sin - c.offset.y * cos;
    c.group.position.set(
      player.pos.x + ox,
      player.pos.y - 1.7 + 0.12 + Math.sin(realTime * 2.6 + c.seed) * 0.07,
      player.pos.z + oz);
    c.group.rotation.y = player.yaw;
    const fade = Math.min(1, c.t / 0.7);
    for (const { mat, base } of c.mats) mat.opacity = base * fade;
    if (dt > 0) {
      c.nextShot -= dt;
      if (c.nextShot <= 0 && c.t > 0.5) {
        c.nextShot = 0.95;
        const from = c.group.position.clone()
          .add(new THREE.Vector3(0, 1.14, 0))
          .addScaledVector(lookDir(), 0.55);
        castProjectile('fire', from, aimPoint(90));
        cloneShots++;
      }
    }
  }
}

// ---------------------------------------------------------------- cast dispatch
function castEffectAt(spell, point) {
  switch (spell) {
    case 'fire': castProjectile('fire'); break;
    case 'ice': castProjectile('ice'); break;
    case 'explosion':
      explode(point, 9, 15, { particles: 210, pSpeed: 14, flash: 420 });
      break;
    case 'tornado': castTornadoAt(point); break;
    case 'lightning': castLightningAt(point); break;
    case 'wind': castWind(); break;
    case 'gravity': castGravityAt(point); break;
    case 'grow': castGrowAt(point); break;
    case 'time': castTime(); break;
    case 'bigExplosion':
      explode(point, 15, 26, {
        particles: 340, pSpeed: 18, flash: 780, sound: 'big', shakeScale: 1.5,
      });
      break;
    case 'quake': castQuakeAt(point); break;
    case 'firestorm': castTornadoAt(point, 'fire'); break;
    case 'twinTornado': {
      const dir = lookDir();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
      castTornadoAt(point.clone().addScaledVector(perp, 3.6));
      castTornadoAt(point.clone().addScaledVector(perp, -3.6));
      break;
    }
    // teknik anime (M4)
    case 'orbVortex': castProjectile('orb'); break;
    case 'kiBeam': castKiBeam(); break;
    case 'clawBolt': castClawBolt(); break;
    case 'blackFlame': castBlackFlameAt(point); break;
    case 'skyOrb': castSkyOrbAt(point); break;
    case 'voidDome': castVoidDomeAt(point); break;
    case 'shadowClones': castShadowClones(); break;
  }
}

let punch = 0;            // animasi dorong viewmodel
let auraOverride = null;  // { spell, until } warna aura sementara (combo/preview)
function castSpell() {
  if (cooldowns[activeSpell] > 0) return false;
  cooldowns[activeSpell] = SPELL_CD[activeSpell];
  castEffectAt(activeSpell, aimPoint());
  punch = ANIME_ORDER.includes(activeSpell) ? 1.5 : 1;
  return true;
}
function castCombo(name) {
  if (!SPELL_CD[name] || cooldowns[name] > 0) return false;
  cooldowns[name] = SPELL_CD[name];
  castEffectAt(name, aimPoint());
  punch = 1.6;
  auraOverride = { spell: name, until: realTime + 1.4 };
  return true;
}

// ---------------------------------------------------------------- viewmodel tangan
// Tangan penyihir sederhana (primitif) di kanan bawah kamera, dengan bola
// aura berwarna sesuai spell terpilih / gestur yang sedang ditahan.
const viewmodel = new THREE.Group();
{
  const skin = mat(0xe8b48c, 0.75);
  const robe = mat(0x3a4a8a, 0.85);
  const trim = mat(0xd9a441, 0.5);
  // lengan jubah
  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.135, 0.38, 12), robe);
  sleeve.rotation.x = 1.12;
  sleeve.position.set(0.015, -0.075, 0.15);
  viewmodel.add(sleeve);
  const cuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.098, 0.105, 0.055, 12), trim);
  cuff.rotation.x = 1.12;
  cuff.position.set(0.005, -0.028, 0.015);
  viewmodel.add(cuff);
  // telapak
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), skin);
  palm.scale.set(1, 0.55, 1.3);
  palm.position.set(0, 0, -0.05);
  viewmodel.add(palm);
  // empat jari menekuk ke atas seperti memegang bola aura
  const fingerX = [-0.052, -0.018, 0.018, 0.052];
  const fingerLen = [0.085, 0.1, 0.095, 0.075];
  fingerX.forEach((fx, i) => {
    const finger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0155, 0.0135, fingerLen[i], 8), skin);
    finger.rotation.x = 2.15;
    finger.position.set(fx, 0.028, -0.145);
    viewmodel.add(finger);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 8, 8), skin);
    tip.position.set(fx,
      0.028 + Math.sin(2.15) * fingerLen[i] * 0.5,
      -0.145 + Math.cos(2.15) * fingerLen[i] * 0.5);
    viewmodel.add(tip);
  });
  // jempol di sisi
  const thumb = new THREE.Mesh(
    new THREE.CylinderGeometry(0.017, 0.015, 0.085, 8), skin);
  thumb.rotation.set(1.7, 0, 0.75);
  thumb.position.set(-0.082, 0.012, -0.085);
  viewmodel.add(thumb);
}
const auraMat = new THREE.MeshBasicMaterial({
  color: SPELL_COLORS.fire, transparent: true, opacity: 0.5,
  blending: THREE.AdditiveBlending, depthWrite: false });
const aura = new THREE.Mesh(new THREE.SphereGeometry(0.064, 18, 14), auraMat);
aura.position.set(0, 0.075, -0.17);
viewmodel.add(aura);
const auraCoreMat = new THREE.MeshBasicMaterial({
  color: 0xffffff, transparent: true, opacity: 0.85,
  blending: THREE.AdditiveBlending, depthWrite: false });
const auraCore = new THREE.Mesh(new THREE.SphereGeometry(0.027, 14, 10),
  auraCoreMat);
auraCore.position.copy(aura.position);
viewmodel.add(auraCore);
const auraLight = new THREE.PointLight(SPELL_COLORS.fire, 1.4, 3.2, 1.6);
auraLight.position.copy(aura.position);
viewmodel.add(auraLight);
viewmodel.position.set(0.38, -0.36, -0.72);
viewmodel.rotation.set(0.42, -0.28, 0.1);
camera.add(viewmodel);

let preview = null;   // { spell, progress, combo, until } dari gestur tangan
let auraSpell = 'fire';
let auraParticleAcc = 0;
const auraWorldPos = new THREE.Vector3();
function updateViewmodel(dt) {
  // spell aura: preview gestur > override combo > spell aktif
  let target = activeSpell;
  let intensity = 1;
  if (auraOverride && realTime < auraOverride.until) {
    target = auraOverride.spell;
    intensity = 1.5;
  }
  if (preview && realTime < preview.until && preview.spell) {
    target = preview.spell;
    intensity = 1 + preview.progress * 0.9;
  }
  auraSpell = target;
  const targetColor = new THREE.Color(SPELL_COLORS[target] || '#ffffff');
  auraMat.color.lerp(targetColor, Math.min(1, dt * 14));
  auraLight.color.copy(auraMat.color);
  const pulse = (1 + Math.sin(realTime * 6) * 0.1) * intensity;
  aura.scale.setScalar(pulse);
  auraCore.scale.setScalar(pulse * (1 + Math.sin(realTime * 9) * 0.12));
  auraMat.opacity = 0.3 + 0.16 * Math.min(1, intensity - 0.6);
  auraLight.intensity = 0.85 + intensity * 0.75;

  // ayunan halus + animasi dorong saat cast
  punch = Math.max(0, punch - dt * 5.5);
  const punchCurve = Math.sin(Math.min(1, punch) * Math.PI);
  const moving = Math.hypot(player.vel.x, player.vel.z) > 0.6;
  const bob = Math.sin(realTime * (moving ? 8.5 : 1.7)) * (moving ? 0.016 : 0.007);
  viewmodel.position.set(
    0.38 - punchCurve * 0.05,
    -0.36 + bob + punchCurve * 0.045,
    -0.72 - punchCurve * 0.24);
  viewmodel.rotation.x = 0.42 - punchCurve * 0.35;

  // partikel aura naik dari bola cahaya
  auraParticleAcc += dt * (14 + intensity * 16);
  aura.getWorldPosition(auraWorldPos);
  while (auraParticleAcc >= 1) {
    auraParticleAcc -= 1;
    spawnParticle(
      auraWorldPos.x + (Math.random() - 0.5) * 0.09,
      auraWorldPos.y + (Math.random() - 0.5) * 0.09,
      auraWorldPos.z + (Math.random() - 0.5) * 0.09,
      (Math.random() - 0.5) * 0.35, 0.55 + Math.random() * 0.5,
      (Math.random() - 0.5) * 0.35,
      0.55, SPELL_COLORS[target] || '#ffffff', 0.32, 0.6, 1.2);
  }
}

// ---------------------------------------------------------------- minimap
const minimapEl = document.getElementById('minimap');
const minimapCtx = minimapEl.getContext('2d');
let minimapOn = true;
function toggleMinimap() {
  minimapOn = !minimapOn;
  minimapEl.classList.toggle('hidden', !minimapOn);
}
let minimapTimer = 0;
function drawMinimap() {
  const S = minimapEl.width;               // 336 (2x untuk retina)
  const scale = S / 128;                   // zoom desa +-64 (dunia 220)
  const toX = (x) => S / 2 + x * scale;
  const toY = (z) => S / 2 + z * scale;
  const g = minimapCtx;
  g.clearRect(0, 0, S, S);
  g.fillStyle = 'rgba(24,38,24,0.82)';
  g.fillRect(0, 0, S, S);
  // padang
  g.fillStyle = '#4a7a3e';
  g.beginPath();
  g.arc(S / 2, S / 2, 112 * scale, 0, Math.PI * 2);
  g.fill();
  // jalan
  g.strokeStyle = '#c2a878';
  g.lineCap = 'round';
  for (const [x1, z1, x2, z2, w] of PATHS) {
    g.lineWidth = Math.max(2, w * scale);
    g.beginPath();
    g.moveTo(toX(x1), toY(z1));
    g.lineTo(toX(x2), toY(z2));
    g.stroke();
  }
  // kolam
  g.fillStyle = '#4a90c2';
  g.beginPath();
  g.arc(toX(POND.x), toY(POND.z), POND.r * scale, 0, Math.PI * 2);
  g.fill();
  // bingkai peta
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 2;
  g.strokeRect(1, 1, S - 2, S - 2);
  // titik bangunan
  for (const spot of BUILDING_SPOTS) {
    g.fillStyle = spot.color;
    g.strokeStyle = 'rgba(0,0,0,0.45)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(toX(spot.x), toY(spot.z), spot.dot, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  // panah pemain + arah hadap
  g.save();
  g.translate(toX(player.pos.x), toY(player.pos.z));
  g.rotate(-player.yaw);
  g.fillStyle = '#ffffff';
  g.strokeStyle = 'rgba(0,0,0,0.6)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, -11);
  g.lineTo(7, 8);
  g.lineTo(0, 4);
  g.lineTo(-7, 8);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
  // indikator utara
  g.fillStyle = '#ffffff';
  g.font = 'bold 20px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('U', S / 2, 24);
  g.beginPath();
  g.moveTo(S / 2, 30);
  g.lineTo(S / 2 - 6, 42);
  g.lineTo(S / 2 + 6, 42);
  g.closePath();
  g.fill();
}

// ---------------------------------------------------------------- gestur tangan
const gestureCast = initGestureCast({
  onCast: (spell, { combo, technique }) => {
    ensureAudio();
    setSpell(spell);
    if (combo || technique) castCombo(spell);
    else castSpell();
  },
  onPreview: (spell, progress, combo) => {
    preview = spell
      ? { spell, progress, combo, until: realTime + 0.25 }
      : null;
  },
});

// ---------------------------------------------------------------- reset & statistik
function resetWorld() {
  frozenPieces.clear();
  charredPieces.clear();
  clearPieces();
  for (const pr of projectiles) scene.remove(pr.mesh);
  projectiles.length = 0;
  for (const tor of tornadoes) scene.remove(tor.group);
  tornadoes.length = 0;
  for (const well of gravityWells) scene.remove(well.group);
  gravityWells.length = 0;
  for (const fx of lightningFx) scene.remove(fx.group);
  lightningFx.length = 0;
  quakes.length = 0;
  for (const beam of beams) scene.remove(beam.group);
  beams.length = 0;
  for (const zone of blackFlames) {
    scene.remove(zone.disc);
    scene.remove(zone.light);
  }
  blackFlames.length = 0;
  for (const orb of skyOrbs) scene.remove(orb.group);
  skyOrbs.length = 0;
  for (const dome of voidDomes) scene.remove(dome.group);
  voidDomes.length = 0;
  clearClones();
  cloneShots = 0;
  for (const gt of grownTrees) {
    scene.remove(gt.group);
    if (gt.body) world.removeRigidBody(gt.body);
  }
  grownTrees.length = 0;
  barrelsExploded = 0;
  timeSlowUntil = 0;
  timeFxEl.style.opacity = '0';
  buildVillage();
}

const statsEl = document.getElementById('stats');
let statsTimer = 0;
function pieceStats() {
  let total = 0;
  let awake = 0;
  let moved = 0;
  for (const p of pieces) {
    if (p.dead) continue;
    total++;
    if (!p.body.isSleeping()) awake++;
    const t = p.body.translation();
    if (Math.hypot(t.x - p.home.x, t.y - p.home.y, t.z - p.home.z) > 0.6) moved++;
  }
  return { total, awake, moved };
}

function syncPieces() {
  for (const p of pieces) {
    if (p.dead || p.body.isSleeping()) continue;
    const t = p.body.translation();
    const r = p.body.rotation();
    p.mesh.position.set(t.x, t.y, t.z);
    p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}

// ---------------------------------------------------------------- loop utama
buildVillage();
const clock = new THREE.Clock();
let accumulator = 0;
let fpsFrames = 0, fpsSince = performance.now(), fps = 0;

function updateGame(dtReal) {
  realTime += dtReal;
  const scale = timeScaleNow();
  const dtSim = dtReal * scale;
  simTime += dtSim;
  if (timeSlowUntil && realTime >= timeSlowUntil) {
    timeSlowUntil = 0;
    timeFxEl.style.opacity = '0';
  }
  for (const k in cooldowns) cooldowns[k] = Math.max(0, cooldowns[k] - dtReal);

  updatePlayer(dtReal);
  updateProjectiles(dtSim);
  updateTornadoes(dtSim);
  updateGravity(dtSim);
  updateQuakes(dtSim);
  updateLightning(dtSim);
  updateBeams(dtSim);
  updateBlackFlames(dtSim);
  updateSkyOrbs(dtSim);
  updateVoidDomes(dtSim);
  updateClones(dtSim);
  updateGrownTrees();
  updateFrozen();
  updateCharred();
  // tong merah yang dijadwalkan meledak
  for (const p of pieces) {
    if (p.detonateAt > 0 && simTime >= p.detonateAt && !p.dead) {
      p.detonateAt = 0;
      detonateBarrel(p);
    }
  }

  accumulator += dtSim;
  let steps = 0;
  while (accumulator >= 1 / 60 && steps < 4) {
    tornadoForces(1 / 60);
    gravityForces(1 / 60);
    growForces(1 / 60);
    beamForces(1 / 60);
    voidForces(1 / 60);
    world.step();
    accumulator -= 1 / 60;
    steps++;
  }
  if (steps === 4) accumulator = 0;

  syncPieces();

  for (const f of flashes) {
    if (f.t > 0) {
      f.t -= dtReal;
      f.light.intensity *= Math.pow(0.0001, dtReal / 0.28);
      if (f.t <= 0) f.light.intensity = 0;
    }
  }
  for (const cloud of clouds) {
    cloud.position.x += dtReal * 0.7;
    if (cloud.position.x > 175) cloud.position.x = -175;
  }
  updateParticles(dtSim);
  updateViewmodel(dtReal);
  updateSpellBar(dtReal);

  minimapTimer -= dtReal;
  if (minimapOn && minimapTimer <= 0) {
    minimapTimer = 0.12;
    drawMinimap();
  }
  statsTimer -= dtReal;
  if (statsTimer <= 0) {
    statsTimer = 0.4;
    const s = pieceStats();
    statsEl.textContent =
      `${s.total} potongan · ${s.awake} bergerak · ${fps} fps`;
  }
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  updateGame(dt);
  fpsFrames++;
  const nowMs = performance.now();
  if (nowMs - fpsSince >= 500) {
    fps = Math.round(fpsFrames * 1000 / (nowMs - fpsSince));
    fpsFrames = 0; fpsSince = nowMs;
  }
  renderer.render(scene, camera);
}
animate();
drawMinimap();

// ---------------------------------------------------------------- API verifikasi
function aimAt(x, y, z) {
  const dir = new THREE.Vector3(x, y, z).sub(camera.position).normalize();
  player.yaw = Math.atan2(-dir.x, -dir.z);
  player.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
}
window.__wizard = {
  ready: true,
  stats: () => ({
    ...pieceStats(), fps, spell: activeSpell,
    frozen: frozenPieces.size, barrelsExploded,
    trees: grownTrees.length, timeScale: timeScaleNow(),
    buildings: buildingCounts(),
    charred: charredPieces.size,
    clones: clones.length, cloneShots,
    skyOrbs: skyOrbs.length, voidDomes: voidDomes.length,
    beams: beams.length, blackFlames: blackFlames.length,
  }),
  buildingCounts,
  explodeAt: (x, y, z) =>
    explode(new THREE.Vector3(x, y, z), 9, 15,
      { particles: 210, pSpeed: 14, flash: 420 }),
  tornadoAt: (x, z) => castTornadoAt(new THREE.Vector3(x, 0, z)),
  fireAt: (x, y, z) => { aimAt(x, y, z); castProjectile('fire'); },
  castAt: (spell, x, y, z) => {
    if (['fire', 'ice', 'wind', 'orbVortex', 'kiBeam', 'clawBolt',
         'shadowClones'].includes(spell)) aimAt(x, y, z);
    castEffectAt(spell, new THREE.Vector3(x, y, z));
  },
  castComboAt: (name, x, y, z) =>
    castEffectAt(name, new THREE.Vector3(x, y, z)),
  setSpell,
  spellBarState: () => ({
    slots: SPELL_ORDER.length,
    active: activeSpell,
    labels: SPELL_ORDER.map((s) => SPELL_LABELS[s]),
    animeSlots: ANIME_ORDER.length,
    animeLabels: ANIME_ORDER.map((s) => SPELL_LABELS[s]),
  }),
  minimapVisible: () => minimapOn && !minimapEl.classList.contains('hidden'),
  viewmodelState: () => ({
    auraSpell,
    auraColor: `#${auraMat.color.getHexString()}`,
    punch,
  }),
  barrelPositions: () => pieces
    .filter((p) => p.explosive && !p.dead)
    .map((p) => {
      const t = p.body.translation();
      return { x: t.x, y: t.y, z: t.z, building: p.building };
    }),
  reset: resetWorld,
  // majukan simulasi tanpa menunggu render (untuk verifikasi headless);
  // detik di sini = detik nyata, spell Waktu ikut memperlambat fisika.
  fastForward: (seconds) => {
    const steps = Math.round(seconds * 60);
    for (let i = 0; i < steps; i++) updateGame(1 / 60);
    syncPieces();
  },
  setCamera: (x, y, z, yaw, pitch, freeze = false) => {
    player.pos.set(x, y, z);
    player.vel.set(0, 0, 0);
    player.yaw = yaw;
    player.pitch = pitch;
    player.frozen = freeze;
    camera.position.copy(player.pos);
    camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  },
  gestureState: () => gestureCast.state(),
};
console.log('[wizard] siap, potongan:', pieces.length,
  'per bangunan:', JSON.stringify(buildingCounts()));
