# Sandbox Sihir

Game sandbox sihir destruktif di browser. Kamu berdiri di desa kecil yang
seluruhnya tersusun dari potongan fisik: rumah, kincir angin, menara batu,
lumbung, sumur, lapak pasar. Hancurkan pakai sembilan spell atau combo
dua tangan, lalu bangun lagi.

**Main langsung: https://wizard-sandbox.pages.dev**

![Desa Sandbox Sihir](screenshot-m3-desa.png)

![Gelombang Ki menghantam rumah](screenshot-m4-beam.png)
Milestone 2 menambahkan cast pakai gerakan tangan di depan webcam.
Milestone 3 menambahkan desa + peta, spell jadi sembilan, teknik combo
dua tangan, dan efek spell yang kelihatan di tangan (overlay kamera +
tangan 3D di layar).
Milestone 4 menambahkan tujuh teknik ala anime (nama orisinal
terinspirasi) dengan gestur baru satu tangan dan dua tangan.

## Cara menjalankan

Situs statis tanpa build step, tapi harus lewat server lokal
(module JS tidak jalan dari `file://`):

```bash
cd wizard-sandbox
python3 -m http.server 8321
# buka http://localhost:8321
```

## Kontrol

| Tombol | Fungsi |
|---|---|
| Klik | masuk mode bermain (pointer lock) |
| WASD | gerak |
| Mouse | lihat sekeliling |
| Klik kiri | cast spell aktif |
| 1–9 | ganti spell (lihat spell bar di bawah) |
| Shift+1–7 | ganti teknik anime (baris kedua spell bar) |
| Space | lompat |
| Shift | lari |
| R | bangun ulang desa |
| M | nyala/mati peta kecil |
| C | nyala/mati kamera tangan |
| Esc | keluar pointer lock |

Peta kecil di kiri atas menunjukkan jalan, kolam, titik bangunan, panah
pemain + arah hadap, dan indikator utara (U). Tangan penyihir di kanan
bawah memegang bola aura yang warnanya mengikuti spell terpilih atau
gestur yang sedang ditahan; saat cast tangannya mendorong ke depan.

## Desa

Dunia 220x220 dengan jalan setapak, kolam, bukit, dan pagar batas.
Semua bangunan destruktif per potongan (rigid body Rapier, tidur sampai
terganggu), total 1.624 potongan:

| Bangunan | Potongan |
|---|---|
| Rumah | 511 |
| Kincir angin | 293 |
| Lumbung | 292 |
| Menara batu | 283 |
| Pagar | 103 |
| Lapak pasar (3) | 66 |
| Properti (tong, peti, jerami) | 45 |
| Sumur | 31 |

Tong merah isinya meledak kalau kena spell atau impuls keras, dan bisa
berantai ke tong merah lain di dekatnya.

## Spell (tombol 1–9)

| # | Spell | Efek |
|---|---|---|
| 1 | Api | bola api dari kamera, meledak kecil saat kena |
| 2 | Ledakan | ledakan besar di titik bidik |
| 3 | Tornado | pusaran beberapa detik yang mengangkat puing |
| 4 | Petir | sambaran instan di titik bidik |
| 5 | Es | proyektil yang membekukan potongan di radiusnya beberapa detik |
| 6 | Angin | dorongan kerucut ke depan |
| 7 | Gravitasi | singularitas menarik puing lalu meledak lepas |
| 8 | Tumbuh | pohon tumbuh cepat dan mendorong potongan di sekitar |
| 9 | Waktu | fisika melambat beberapa detik (pemain tetap cepat) |

## Teknik anime (Shift+1–7)

Cooldown lebih panjang dari spell biasa; makin OP makin lama.

| Tombol | Teknik | Efek |
|---|---|---|
| Shift+1 | Bola Pusaran | bola energi berputar meluncur, menggerus puing di jalurnya, meledak di ujung |
| Shift+2 | Gelombang Ki | beam energi lurus ke titik bidik ±1,2 detik, menghancurkan sepanjang garis |
| Shift+3 | Sabit Petir | sambaran petir ungu menyapu kerucut di depan pemain |
| Shift+4 | Api Hitam | zona api hitam-ungu; potongan menghitam, melemah, lalu runtuh |
| Shift+5 | Bola Langit | bola energi raksasa terbentuk di langit lalu jatuh, ledakan sangat besar |
| Shift+6 | Ruang Hampa | kubah gelap mengangkat puing ke tengah, lalu pecah menghantam |
| Shift+7 | Seribu Bayangan | 3 klon tembus pandang di samping pemain ikut menembak Api ±6 detik |

## Cast pakai gerakan tangan

Klik **Nyalakan** di panel "Kamera tangan" (pojok kanan bawah) atau tekan
**C**, izinkan kamera, lalu tahan gestur untuk cast ke arah crosshair.
Arah bidik tetap mouse; cooldown sama seperti klik. Lepas atau ganti
gestur untuk cast lagi. Bar di panel menunjukkan progres tahan, skeleton
tangan digambar di preview, dan efek spell-nya menyala di telapak tangan
pada preview (intensitas naik selama ditahan, kilatan saat cast).

Satu tangan (tahan ±0,4 detik):

| Gestur | Spell |
|---|---|
| Tunjuk (telunjuk saja) | Api |
| Telapak terbuka | Ledakan |
| Peace (telunjuk + tengah) | Tornado |
| Kepalan | Petir |
| Metal (telunjuk + kelingking) | Es |
| Tiga jari | Angin |
| OK | Gravitasi |
| Jempol ke atas | Tumbuh |
| Cakar (empat jari setengah menekuk) | Sabit Petir |
| Pistol (telunjuk + jempol menjulur) | Api Hitam |
| Shaka (jempol + kelingking) | Seribu Bayangan |

Waktu keyboard-only (tombol 9), gestur andal sudah habis. Bedakan:
tunjuk biasa jempolnya diselipkan menahan jari lain, pistol jempolnya
menjulur keluar. Telapak harus dibuka lebar; telapak setengah menekuk
terbaca cakar, cakar terlalu rapat terbaca kepalan.

Combo dua tangan (tahan ±0,6 detik; combo mengalahkan cast satu tangan,
jadi dua telapak tidak meledak biasa dulu):

| Combo | Teknik |
|---|---|
| Dua telapak terbuka | Ledakan Besar |
| Dua kepalan | Gempa |
| Telapak + peace | Badai Api (tornado api) |
| Dua peace | Tornado Kembar |

Dua gestur berbeda yang bukan combo tidak cast apa pun; sembunyikan atau
rileks-kan tangan kedua kalau mau cast satu tangan. Saat combo ditahan,
efek menyala di kedua tangan dengan garis penghubung.

Teknik anime dua tangan (dikenali dari geometri kedua tangan, tahan
0,7–0,9 detik; efek charging-nya kelihatan di preview kamera — bola
tumbuh di antara telapak, segitiga bercahaya, bola di atas telapak,
X bercahaya):

| Pose dua tangan | Teknik |
|---|---|
| Dua telapak berhadapan dekat (seperti memegang bola) | Bola Pusaran |
| Ujung telunjuk + ujung jempol bersentuhan membentuk segitiga | Gelombang Ki |
| Dua telapak terbuka terangkat tinggi | Bola Langit |
| Tangan menyilang membentuk X | Ruang Hampa |

Aturan presedensi: teknik mengalahkan combo. Dua telapak berdekatan =
Bola Pusaran, dua telapak berjauhan = Ledakan Besar, dua telapak
terangkat tinggi = Bola Langit (menang atas keduanya). Segitiga dan
silang X dicek paling dulu. Dua pistol tanpa geometri segitiga tidak
cast apa pun, supaya percobaan segitiga yang meleset tidak berubah
jadi Api Hitam.

Catatan:

- Kamera butuh koneksi aman: `localhost` atau https. Dari `file://`
  atau http biasa kamera tidak akan jalan.
- Deteksi tangan memakai MediaPipe HandLandmarker (2 tangan) yang dimuat
  dari CDN saat kamera pertama dinyalakan (perlu internet sekali itu;
  sesudahnya ter-cache browser). Tanpa kamera, game tetap jalan penuh
  offline.
- Video diproses di perangkat sendiri, tidak pernah diunggah.
- Keyboard/mouse tetap fallback penuh kapan pun.

## Struktur

- `index.html` — halaman + HUD (peta kecil, spell bar, panel kamera)
- `main.js` — game (desa, fisika, spell + combo, viewmodel, minimap)
- `gesture.js` — klasifikasi gestur + combo + pemicu tahan + efek di
  tangan + kamera/MediaPipe
- `vendor/three.module.js` — Three.js r160 (MIT)
- `vendor/rapier.es.js` — Rapier3D compat 0.14 (Apache-2.0, WASM ter-embed)

Library game di-vendor supaya self-contained dan bisa jalan offline.
MediaPipe (deteksi tangan) dimuat dari CDN seperti TanganAjaib karena
model + wasm-nya belasan MB. Klasifikasi gestur memakai pendekatan yang
sama dengan TanganAjaib: jari tegak diuji dari sudut sendi PIP.
Semua dunia (desa, pohon, awan, tekstur rumput) digambar dari kode,
tanpa model atau tekstur eksternal. Kode game ditulis orisinal.

## Verifikasi

- `node test-gesture.mjs` — klasifikasi satu tangan + combo + teknik
  anime (termasuk kasus nyaris-bentrok: pistol vs tunjuk, cakar vs
  kepalan, telapak berhadapan vs dua telapak biasa, X vs dua tangan
  biasa) + pengendali cast (anti cast-ganda) + gambar efek, diuji
  pakai landmark sintetis dan ctx stub (headless tidak punya kamera).
  309 kasus.
- `node verify.mjs` — regresi M1 headless: ledakan/tornado/bola api
  benar-benar menggerakkan potongan, nol error konsol.
- `node verify-m2.mjs` — regresi M2: panel kamera state mati rapi, klik
  toggle tanpa kamera menghasilkan pesan error yang sopan.
- `node verify-m3.mjs` — M3 headless: jumlah potongan per bangunan,
  minimap ter-render + toggle M, spell bar 9 slot + aura viewmodel,
  tiap spell baru terbukti berpengaruh (beku/cair, waktu melambat
  terukur), 4 combo, tong merah berantai, bangunan baru bisa hancur,
  screenshot panorama/spell/efek. 38 cek.
- `node verify-m4.mjs` — M4 headless: spell bar dua baris (9 + 7),
  Shift+1..7 memilih teknik, tiap teknik anime terbukti berpengaruh
  terukur (bola pusaran/beam/sabit menggerakkan puing, api hitam
  menghitamkan lalu padam, bola langit jatuh, ruang hampa mengangkat
  lalu pecah, klon menembak lalu hilang), nol error konsol,
  screenshot beam/bola langit/desa hancur/klon. 25 cek.

Simulasi dimajukan lewat `window.__wizard.fastForward` supaya hasil
fisika deterministik di render software headless.

Deteksi tangan asli dan performa GPU asli belum teruji — butuh kamera,
tangan, dan perangkat beneran.

## Berikutnya (belum dikerjakan)

- Duel 1v1 / musuh AI
- Tabrakan pemain dengan puing (sekarang pemain bisa menembus)
- Mode sentuh untuk HP
- Suara tornado & langkah, musik latar
