# Visual Style Guide V6 — Cinematic 3D PBR, Parallax & Fail-Closed Vision QA (Kok Iso Yo?)

Dokumen ini adalah **acuan visual tunggal dan mengikat** untuk seluruh produksi YouTube Shorts, Facebook Reels, dan Instagram Reels di engine `remotion_engine_acc`. Versi **V6** meng-upgrade engine secara fundamental untuk **menghapus 100% kesan "Roblox / plastik kotak polos"** dengan IBL sky reflections (`PMREMGenerator`), post-processing sinematik (`Bloom` + `ACES_FILMIC` + `GradeEffect` + `LensBlur` DOF), gerak kamera **cinematic parallax** berlapis, karakter `CapsuleGeometry` halus bergaya Pixar-lite, serta **Fail-Closed Multimodal Vision QA Gate (`visionQaGate.mjs`)** sebelum render 1080p.

---

## 1. Arah Visual Baku V6 (Anti-Roblox & Sinematik)

- **Gaya Utama:** **Cinematic Stylized-Realistis 3D (Pixar-lite / Dokumenter Modern Cerah)** via `StageDoc3D.tsx` (`cinematicPost={true}`), `cinematicRealism.ts`, dan `realWorldAssets.ts`. DILARANG keras warna primer mencolok plastik ala Roblox/Minecraft, silinder tajam patah-patah, atau latar gelap polos.
- **Refleksi IBL & Post-Processing Sinematik Wajib:**
  - `StageDoc3D` secara otomatis memasang **Procedural Sky/Sun/Ground IBL (`PMREMGenerator`)** (`scene.environment`) sehingga kaca gedung, helm, bodi kendaraan, dan baja memantulkan langit & cahaya pantul alami.
  - `EffectComposer` aktif secara baku (`cinematicPost={true}`): **`BloomEffect`** halus pada matahari/lampu, **`ACES_FILMIC` tone mapping**, **`GradeEffect`** (`day` / `golden`), dan **`LensBlur` Depth-of-Field** opsional (`dofStrength={0.14}`) yang otomatis fokus ke jarak hero (`camera.userData.heroFocusDistance`).
- **Gerak Kamera Sinematik & Parallax 3 Lapisan:**
  - Setiap shot wajib memisahkan **foreground** (tiang/pohon/pagar/bahu karakter di tepi, tanpa menghalangi >20%), **midground** (subjek hero + aksi), dan **background** (gedung/langit/awan/lalu lintas) lalu digerakkan lewat `frameHeroSafe9x16` dengan sinusoidal ease-in-out **orbit (`10–14°`) + truck lateral (`parallaxTruckX`) + drift elevasi halus**.
- **Judul Hook Frame 0 Seragam (`hookTitle` di `StageDoc3D`) + Thumbnail Profil Seragam (`scripts/generate_uniform_thumbnails.py`):** Setiap episode WAJIB memasang `hookTitle` pada `StageDoc3D` (2 baris: baris 1 putih, baris 2 kuning `#FFD426`, outline hitam tebal, tampil langsung penuh di Frame 0 selama `2,2 detik`) agar cover Frame 0 Reels/Shorts & grid profil YouTube/IG/FB 100% seragam dan langsung terbaca.
- **Alur Kamera Aerial/Wide Establishing → Zoom-In Detail (V7.2 Wajib):** Shot `S01` membuka dari sudut pandang luas/tinggi (aerial/establishing) agar seluruh konteks dunia, kendaraan, bangunan, dan topik langsung jelas bagi penonton, lalu `S02` menukik/zoom-in ke lokasi karakter dialog & cutaway mekanis, dan shot penutup naik kembali ke pose aerial Frame 0 untuk looping mulus.
- **Karakter 3D Berdialog dengan Lip-Sync Nyata (`animateExpressivePerson` + Audio Amplitude Envelope + `createReactionBubble`):** Semua karakter `createArticulatedPerson` wajib digerakkan lewat `animateExpressivePerson(...)`. Saat episode menyisipkan mini-dialog (misal Warga suara `Aoede` bertanya ke Pak Mandor suara `Charon`, sementara Narator tetap konsisten **`Puck`**), mulut (`rig.face.mouth`) pembicara WAJIB digerakkan sinkron dengan amplop amplitudo audio WAV pembicara tersebut dan menutup saat karakter lain berbicara.
- **Optimasi CPU VPS (`--gl=swangle`):** Gunakan `<StageDoc3D cinematicPost={false} dofStrength={0} ...>` dan **1 single `applyCinematicRig`** (re-tint untuk `golden_hour`) agar visual tajam di layar HP dan render 2× lebih cepat.
- **Pacing Cepat (`2,0–2,8 detik/shot`, ketat $\le 2{,}8\text{s}$):** Transisi cepat dari dunia luar zoom-in masuk ke cutaway mekanisme fisik internal, dilengkapi angka/indikator HUD hidup untuk menjaga retensi `75–85%+`.
- **Pencahayaan Dominan Cerah Natural (`>= 75%` shot):**
  - Wajib dominan **`day_outdoor`** atau **`golden_hour`**.
  - `underwater_deep` atau `night_industrial` hanya diizinkan maksimal 2–4 shot cutaway khusus jika mutlak dibutuhkan fisika topik, dan tetap terang terbaca.

---

## 2. Lingkungan Riil & Karakter Manusia 3D (Anti Ilustrasi Polosan)

Setiap episode WAJIB menggunakan modul baku **`src/shared/doc3d/realWorldAssets.ts`**:
1. **Dunia Nyata yang Hidup & Ramai:**
   - Langit cerah & awan lembut (`createBrightSkyDome`), bukan ruang kosong gelap.
   - Jalan raya beraspal lengkap marka putus-putus, trotoar hitam-putih, median rumput hijau, lampu jalan, pohon organik rindang (`createOrganicTree`), deretan gedung bertingkat berjendela (`createCityBuilding`), kendaraan bergerak (`createDetailedCar`), bukit bertekstur (`createSculptedTerrain`), atau pelabuhan/bandara/jembatan sesuai topik.
2. **Karakter Manusia 3D Berartikulasi Penuh:**
   - Wajib hadirkan manusia 3D (`createArticulatedPerson`: `engineer`, `worker`, `inspector`, `driver`, `pilot`, `citizen`) yang sedang bekerja, memeriksa, mengemudi, menunjuk, atau bereaksi nyata.
   - Wajib panggil `snapToGround()` pada setiap karakter/kendaraan/properti agar kaki/roda menapak permukaan secara presisi (nol karakter melayang).
3. **Cutaway Mekanik Fisik (Bukan Diagram Abstrak Melayang):**
   - Penjelasan cara kerja mesin/struktur wajib divisualisasikan lewat **potongan fisik realistis (architectural/mechanical cutaway)** yang menyatu dengan objek nyatanya (mis. pondasi gedung menembus lapisan tanah & batuan, damper baja di puncak menara, rem cakram di dalam roda).
   - **DILARANG KERAS:** pegas/panah/lingkaran wireframe raksasa melayang di tengah jalan raya, kotak/silinder polos seperti mainan Lego, `ConeGeometry` untuk gunung/pohon, stick-figure 2D, atau outline kartun anak-anak.

---

## 3. Kamera 9:16, Framing Aman & Anti-Bug

1. **Anti-Crop Wajib (`frameHeroSafe9x16`):** Setiap shot wajib diframing lewat `frameHeroSafe9x16(camera, target, bounds, { marginPercent: 0.20, fovDeg: 38, ... })` dengan gerak creeping dolly/orbit halus (tidak ada frame beku).
2. **Frame 0–5 Hero Penuh:** Dilarang frame putih, frame hitam, flash kosong, atau fade-in di awal video karena Frame 0 dipakai langsung sebagai cover Reels.
3. **Ruangan Interior Tertutup Penuh:** Setiap shot interior (ruang kontrol, kantor, kokpit, anjungan, ruang mesin) WAJIB memiliki lantai, plafon, dan 4 dinding lengkap dengan kamera berada di dalam ruangan agar tidak pernah membocorkan void langit di pinggir frame.
4. **Nol Outro Logo Koin / Kartu Statis:** Shot penutup WAJIB menampilkan visual 3D klimaks/payoff nyata di dunia riil yang ramai (cerah/golden hour).
5. **Teks Layar Minimal & Dinamis (Retensi 75–85%+):** Tanpa subtitle permanen; `onScreenLabel` opsional maksimal 2–4 kata penegas kunci di ~45–55% shot dengan ritme visual rapat **2,0–3,2 detik/shot**, tunda resolusi inti ke 25% akhir, dan **nol kalimat pamitan/outro**, nol emoji Unicode.

---

## 4. Checklist Audit Wajib `grid_check_1.jpg` (Sebelum Render 1080p)

Render 1080p **tidak boleh lanjut** sebelum seluruh item berikut lulus pada `grid_check_1.jpg`:
- [ ] Frame 0 cerah, tajam, langsung menampilkan hero 3D penuh di lingkungan riil.
- [ ] Minimal 75% tile berada pada pencahayaan cerah (`day_outdoor` / `golden_hour`), tidak ada tile gelap pekat (`mean_luma < 0.08`).
- [ ] Semua manusia 3D dan kendaraan menapak tanah/lantai (nol melayang).
- [ ] Tidak ada objek ilustrasi polosan / wireframe abstrak melayang di jalan/langit.
- [ ] Tidak ada kamera menembus tembok/lantai atau memperlihatkan tepi dunia/void kosong.
- [ ] Tidak ada objek hero terpotong tepi 9:16, tidak ada typo pada label, dan tidak ada outro logo koin.
