# PANDUAN STANDAR PRODUKSI (PRODUCTION RULES V7.2 — PRO V7 LAYERED 3D, MULTI-VOICE DIALOGUE LIP-SYNC & AERIAL-TO-CLOSEUP)
## Repository: Kok Iso Yo? Studio (`remotion_engine_acc`)

Dokumen ini adalah aturan produksi dan **standar editorial + visual resmi** yang **WAJIB dibaca dan dipatuhi** pada setiap episode baru agar kualitas **selalu sinematik, berlapis, konsisten suara narator, punya dialog hidup ber-lip-sync, dan 0 bug visual**. Seluruh produksi Shorts *Kok Iso Yo?* mengacu pada:
- **Skill Utama Hemat Token:** `.agy/skills/kokisoyo-pro-v7/SKILL.md` & `references/api-cheatsheet.md`
- **Visual Style Guide:** `docs/VISUAL_STYLE_GUIDE.md`
- **Arsitektur Audio & TTS:** `docs/TTS_ARCHITECTURE.md`
- **Engine 3D Sinematik V7:** `src/shared/doc3d/StageDoc3D.tsx` (`ShortsSafeLabel` + `hookTitle`), `src/shared/doc3d/cinematicRealism.ts` (`smootherstep`, `interpolateCameraPose`, `applyCameraSightlineGuard`), dan `src/shared/doc3d/realWorldAssets.ts` (`createLayeredEngineeringBackdrop`, `createDetailedTruck`, `createArticulatedTowerCrane`, `animateExpressivePerson`, `animateWorkerAction`)
- **Task Router 2-Worker:** `services/ai-gateway/delegatedWorker.mjs` (`AGYBridge Hydrogen` untuk teks/naskah/dialog/metadata + `Antigravity Neon` untuk 3D/visual/review)

---

## A0. ATURAN BARU WAJIB PRO V7.2 (TARGET 25K+ VIEWS & IDENTITAS CHANNEL)

1. **Suara Narator Brand WAJIB Konsisten (`Puck`):**
   - Narator utama *Kok Iso Yo?* WAJIB selalu menggunakan suara Google AI Studio Gemini TTS **`Puck`** (`TTS_FINAL_PROVIDER=gemini_tts`, `GEMINI_TTS_VOICE=Puck`, rotasi multi-key di `.env`) di **setiap episode** agar penonton langsung mengenali ciri khas suara channel.
2. **Sisipan Dialog Singkat Multi-Suara + Lip-Sync Mulut Nyata (`synth_dialogue.mjs`):**
   - Episode edukasi sangat dianjurkan menyisipkan **1 mini-dialog hidup (2 giliran, ~8–11 detik)** tepat setelah hook pembuka: misal karakter warga/penanya (suara cewek **`Aoede`** atau cowok **`Fenrir`**) bertanya ke mandor/insinyur/ahli (suara berwibawa **`Charon`**), lalu dijawab singkat dan dilanjutkan kembali oleh Narator **`Puck`**.
   - Mulut (`rig.face.mouth`) karakter yang berbicara **WAJIB bergerak nyata (audio-driven lip-sync dari amplop amplitudo WAV masing-masing pembicara)** dan tertutup rapi saat giliran karakter lain atau narator berbicara.
3. **Bukaan Sudut Pandang Luas/Atas (Aerial / High Establishing) → Zoom-In Detail:**
   - **Shot S01 (detik 0–3)** WAJIB membuka dari **sudut pandang kejauhan / tinggi (aerial / wide establishing)** yang menampilkan seluruh lingkungan proyek/kota/kendaraan/struktur secara utuh sehingga penonton langsung paham topik dan skalanya dalam 1 detik pertama.
   - **Shot S02+** kemudian menukik/zoom-in halus (`smootherstep`) mendekat ke karakter dialog di lokasi dan masuk ke cutaway mekanisme 3D detail, lalu di shot terakhir kembali naik ke sudut pandang aerial Frame 0 (loop mulus).
4. **Sinkron 1:1 Narasi ke Aksi 3D (`sync_beats.py`):**
   - Setiap benda & kata kerja yang diucapkan narator (truk melintas, crane mengangkat segmen, kerikil bulat bergeser, beton retak, hujan mengalir) WAJIB benar-benar dianimasikan di layar persis pada rentang frame kalimat tersebut.
5. **Durasi Sweet Spot 40–48 Detik, Warna Realistis (Anti-Pucet), & Optimasi CPU VPS:**
   - Target padat **40–48 detik (`105–135 kata`)** dengan ending melingkar tanpa outro/subscribe.
   - Warna 3D wajib **kaya, tajam, dan realistis (TIDAK pucat/kusam)**: aspal gelap pekat, dedaunan hijau subur, kontras key-light vs shadow jelas, fog rendah (`0.0017`), dan `<StageDoc3D cinematicPost={false} dofStrength={0} ...>` + **1 single `applyCinematicRig`** (`toneMappingExposure = 1.07`).
6. **ANTI-HALANG KENDARAAN LEWAT (CAMERA CLEAR-LANE LAW):**
   - **DILARANG** menempatkan kamera close-up/medium menyeberangi jalur kendaraan aktif (`z = ±4.2`) sehingga mobil/truk melintas di depan lensa dan menutupi/memotong objek hero!
   - Bila ada kendaraan melintas di dekat subjek, **WAJIB pindahkan POV kamera ke sisi bersih/seberang jalur**, naikkan posisi kamera di atas atap kendaraan (`y >= 3.2m`), atau atur jalur kendaraan agar tidak pernah melintasi antara lensa dan subjek utama.
7. **ATURAN BERBENAH (EVALUASI MANDIRI WAJIB PASCA-PRODUKSI):**
   - **Setiap kali 1 video selesai dirender & QA**, sistem WAJIB otomatis menjalankan `runPostEpisodeSelfEvaluation()` (didelegasikan ke AGYBridge Hydrogen, 0 token Neon) untuk menilai visual, audio, pacing, dan bug, lalu mencatat aturan perbaikan konkret langsung ke `out/automation/editorial_notes.json` dan `.agy/skills/kokisoyo-pro-v7/references/ANTI.md` agar episode berikutnya selalu lebih baik secara otomatis.
8. **Jadwal Produksi & Publish Hemat Token (2 Video/Hari):**
   - Target harian ditetapkan **2 video/hari** (`dailyPublishLimit: 2`, slot `11:00` & `19:00 WIB`, `maxStock: 6`, `resumeBelowStock: 3`) dengan pembagian kerja AGYBridge Hydrogen (teks/ide/naskah/evaluasi) + Antigravity Neon (3D/visual) + Gemini TTS (`Puck`, rotasi 7 API key di `.env`).

---

## A. STANDAR EDITORIAL & VISUAL UTAMA (WAJIB UNTUK SEMUA SHORTS)

1. **Format, Niche Pemenang & Durasi Sweet-Spot Retensi:** YouTube Shorts / Reels vertikal `9:16` (`1080×1920 @ 30 FPS`), **fokus 100% pada niche Rekayasa, Sains Terapan, Mesin, Transportasi & Infrastruktur** (terbukti `64–66%` stayed-to-watch di YouTube Studio vs konservasi `30–34%`). Durasi target padat **`50–58 detik`** (`1.500–1.740 frame`; batas aman `45–62 detik`) untuk mendongkrak rata-rata retensi dari `66–68%` ke **`75–85%+`**.
2. **Struktur Retensi 80%+ (Pangkas Tengah & Tunda Jawaban Inti):**
   - Pangkas penjelasan teknis bertele-tele di tengah video; sisipkan *open loop* di detik ~16–32 (*"Tapi masalah terbesarnya bukan itu..."*).
   - **Tunda pengungkapan jawaban/rahasia inti ke 25% akhir (`detik 36–52`)** agar penonton bertahan sampai selesai.
   - **DILARANG kalimat pamitan/outro** (*"Nah itulah..."*, *"Kesimpulannya..."*, *"Jangan lupa like/subscribe..."*) yang memicu swipe-away sebelum 100%.
3. **Hook Kuat 0–2 Detik, Judul Frame 0 Seragam & Cover Profil:** Frame `0–5` WAJIB langsung menampilkan visual hero 3D penuh yang **cerah, ramai, dan tajam** lengkap dengan prop `hookTitle` di `StageDoc3D` (judul pertanyaan besar 2 baris putih + kuning `#FFD426` ber-outline hitam tebal yang tampil 2,2 detik pertama — sehingga Frame 0 cover Reels/Shorts 100% seragam di grid profil!). DILARANG frame putih, frame hitam, flash kosong, atau fade-in dari gelap.
4. **WAJIB 3D Lingkungan Biasa Versi Kartun-Realistis Cerah & Menarik (DILARANG Ilustrasi Polosan / Gelap):**
   - Wajib memakai **`StageDoc3D`**, **`cinematicRealism.ts`** (`ACESFilmic`, `createPbrMaterial`, `applyCinematicRig`, `frameHeroSafe9x16`, `createSculptedTerrain`), dan **`realWorldAssets.ts`** (`createBrightSkyDome`, `createRealCityStreet`, `createArticulatedPerson`, `createOrganicTree`, `createCityBuilding`, `createDetailedCar`, `snapToGround`).
   - **Gaya & Pencahayaan Cerah Ramah Mata:** Suasana lingkungan sehari-hari versi 3D animasi YouTube yang ramai, warna-warni cerah, bersih, dan menarik (jalan aspal & trotoar hitam-putih, median hijau, pohon rindang, mall/gedung berjendela, kendaraan bergerak). Minimal **75% shot WAJIB `day_outdoor` atau `golden_hour`**.
   - `underwater_deep` atau `night_industrial` HANYA boleh dipakai untuk maksimal 2–4 shot cutaway/bawah air khusus bila mutlak dituntut fisika topik — dan TETAP harus terang & jelas (bukan hitam/gelap pekat).
   - **Karakter Manusia 3D Beraksi Wajib Hadir:** Gunakan `createArticulatedPerson` (insinyur berhelm, pekerja, teknisi, sopir, pilot, warga) yang kakinya menapak tanah via `snapToGround()` — DILARANG manusia/properti melayang di udara atau di atas pagar.
   - **Larangan Mutlak (Anti-Ilustrasi Polosan & Anti-Bug):**
     - DILARANG stick-figure 2D gepeng atau garis outline kartun anak-anak.
     - DILARANG kotak/silinder polos seperti mainan Lego atau latar studio gelap kosong.
     - DILARANG objek diagram abstrak melayang di jalan raya/angkasa (mis. pegas raksasa melayang di aspal, lingkaran wireframe, bola kuning abstrak, atau panah raksasa tanpa konteks struktur fisik).
     - DILARANG `ConeGeometry` untuk gunung/bukit/pohon (gunakan `createSculptedTerrain` dan `createOrganicTree`).
     - DILARANG kamera menembus tembok/lantai atau menampakkan void kosong di pinggir ruangan interior (semua ruangan interior wajib tertutup 4 dinding + lantai + plafon).
     - DILARANG outro logo koin, badge bulat `'KOK ISO YO?'`, atau kartu channel statis di akhir video! Shot terakhir WAJIB visual 3D klimaks/payoff nyata di dunia riil yang hidup.
5. **Ritme Visual Cepat 2,0–2,8 Detik per Shot (Ketat $\le 2{,}8\text{s}$) & Karakter Ekspresif Tidak Kaku:** Setiap shot berganti sudut kamera, cutaway zoom-in, reaksi karakter (`animateExpressivePerson` dengan ekspresi `curious`/`shocked`/`thinking`/`explaining`/`happy` + `createReactionBubble("?"|"!")`), atau angka/label penegas singkat setiap **2,0–2,8 detik** (`<= 84 frame @ 30 FPS`) agar animasi terasa luwes, hidup, dan retensi naik ke 75–85%+.
6. **Anti-Judul Akademis & Anti-Subtitle Permanen:** Judul kasual-cerdas tanpa istilah jurnal (*"Analisis..."*, *"Kajian..."*); tanpa subtitle permanen; `onScreenLabel` hanya label singkat opsional 2–4 kata, **nol emoji Unicode**.
7. **Akurasi Fakta & Sinkronisasi Audio Ketat:** `durationInFrames` WAJIB persis sepanjang audio + tail pendek (0,5 detik), nol bagian bisu > 4 detik di akhir.
8. **Target Publish & Auto-Fallback TTS:**
   - Jadwal publish otomatis **3 video/hari** (`dailyPublishLimit: 3`), jendela mulai **`08:00 WIB`**, 3 slot tersebar **`11:00`, `16:00`, `20:00 WIB`**, jeda minimal **`150 menit`** antar unggahan (`services/automation/stockQueue.mjs`).
   - Audio VO utama memakai **ElevenLabs multi-key**, dan otomatis beralih ke **Supertonic-3 lokal ONNX (`supertonic`)** jika kuota ElevenLabs habis atau error (`services/automation/productionWorker.mjs`).

---

## B. ATURAN ISOLASI & PERLINDUNGAN ASET (FROZEN)
1. **Modul Terkunci (DILARANG DIUBAH/DIHAPUS):**
   - `src/bridge/`, `public/bridge/`, `src/ship/`, `src/ep2_badak/`, `src/ep003_jembatan_laut/`, `out/ep003_jembatan_laut/`.
2. **Isolasi Episode Baru:**
   - Setiap episode baru berdiri sendiri di `src/<slug>/` (`index.ts`, `Root.tsx`, `<CompId>.tsx`, `world.ts`, `shots.ts`) dan output di `out/<slug>/`, audio final di `public/episodes/<slug>/audio_mix.m4a`.
3. **WebGL Backend Wajib di Linux VPS:**
   - Pada VPS CPU-only Linux, **WAJIB gunakan `--gl=swangle`** pada semua perintah still, contact sheet, dan render MP4.

---

## C. ALUR KERJA & GERBANG QA WAJIB (ANTI-BUG)
1. **Blueprint & Audio (Pre-Stage A & B):**
   - Naskah padat **125–150 kata** (`760–980` karakter), durasi VO aktual terukur `ffprobe` wajib **`>= 45.0s`** (sweet spot **`50–58s`**), ritme shot ketat `<= 3.2s`.
   - Mixing via `.venv-audio/bin/python -B templates/audio-py/mix_audio.py --duck-db -4.5 --target-lufs -14.5 --ceil-dbtp -1.2 --aac`.
2. **Build Scene 3D Sinematik V6 & Fail-Closed Multimodal Vision QA Gate (`visionQaGate.mjs`):**
   - Wajib aktifkan `cinematicPost={true}`, `gradePreset` sesuai mood, `dofStrength` selektif (`0.12–0.16` pada close-up/medium), gerak kamera parallax halus (`frameHeroSafe9x16` dengan `orbitDeg: 10–14`, `parallaxTruckX`, dan elemen foreground/midground/background), serta palet warna sinematik muted (NOL plastik/warna primer Roblox).
   - Jalankan `npx tsc --noEmit` (wajib 0 error).
   - Render 12 proof stills termasuk `frame_0` via `scripts/kokisoyo-qa/bridge-stills.mjs --gl swangle` dan gabung ke `out/<slug>/grid_check_1.jpg`.
   - **Automated Fail-Closed Vision QA Gate (`services/automation/visionQaGate.mjs`):** Worker SECARA OTOMATIS mengirim `out/<slug>/grid_check_1.jpg` ke model vision multimodal (`gemini-2.5-flash` -> `gemini-3-flash`) SEBELUM render 1080p. Episode **WAJIB GAGAL/DITOLAK** (`score < 7.5` atau `criticalCount > 0`) jika ada clipping (orang menembus meja/truss), objek/meja melayang, kamera tertutup tembok >30%, teks rambu/monitor kepotong pinggir, atau frame gelap/void. Worker otomatis menjalankan hingga **2 ronde repair terarah** (`buildVisionRepairPrompt`); jika tetap gagal, episode dihentikan fail-closed (tidak masuk stok, tidak membakar CPU render 1080p).
3. **Render Final 1080p & Automated Fail-Closed QA (`short_qa.py`):**
   - Render via `npx remotion render ... --gl=swangle --concurrency=2 --timeout=180000`.
   - Fail-closed otomatis menolak video jika ditemukan: `black frames`, `frozen spans >= 12f`, `white Frame 0-2`, `silence > 4s`, atau `shot terlalu gelap (mean_luma < 0.08)`.
4. **Thumbnail Seragam Profil (`scripts/generate_uniform_thumbnails.py`) & Metadata:**
   - WAJIB menjalankan `python3 scripts/generate_uniform_thumbnails.py --job-dir out/<slug>` agar seluruh episode punya **template thumbnail 100% seragam**: visual 3D cerah + teks pertanyaan besar tebal 3–6 kata putih-kuning (`#FFD426`) dengan outline hitam di zona aman profil (contoh: `"EKSKALATOR KOK GAADA HABISNYA?"`), sehingga pengunjung profil YouTube/IG/FB langsung tahu topik tiap video tanpa klik satu-satu.
   - Menghasilkan `thumbnail_9x16.jpg` (`1080×1920`), `thumbnail_16x9.jpg` (`1280×720`), 3 varian A/B di `thumbnails_ab/`, dan `render_meta.json`.
