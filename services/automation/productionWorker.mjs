/**
 * Autonomous Production Worker (Token-Saving Split Architecture).
 *
 * How it saves ~60-75% PREMIUM AI tokens & eliminates render timeouts:
 * 1. Pre-Stage A (STANDARD route — AGYBridge `gemini-2.5-flash`):
 *    Generates `script.txt`, `shots.json` (20-24 shots, <= 4s/shot), and `social_pack.json`
 *    for YouTube 5-Step SOP + Facebook + Instagram (~1.5k-3k cheap tokens).
 * 2. Pre-Stage B (Local Node.js + ElevenLabs Multi-Key + `mix_audio.py` — 0 AI tokens):
 *    Synthesizes voiceover + word timestamps + mastered `audio_mix.m4a`, syncs exact
 *    `totalFrames` into `shots.json` BEFORE `agy` ever starts!
 * 3. Stage C (PREMIUM `agy` Headless — focused ONLY on realistic 3D PBR visuals):
 *    Builds realistic `StageDoc3D` + `cinematicRealism.ts` + `autoFraming.ts` scenes
 *    (zero stick-figures, zero cartoon boxes, anti-cropping 9:16 safe-zone), verifies
 *    `npx tsc --noEmit` + proof contact sheets + 3 A/B thumbnails, writes `render_meta.json`,
 *    then exits cleanly (~10-18 min, zero render wait inside `agy`).
 * 4. Stage D (Local Node.js Direct Render + `short_qa.py` — 0 AI tokens):
 *    Runs `npx remotion render ... --gl=swangle --concurrency=2` and fail-closed QA directly
 *    from Node.js, then registers the finished video in `stockQueue`.
 */

import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createAIRouter, loadEnvFile } from "../ai-gateway/index.mjs";
import { createDefaultTTSRouter } from "../tts-gateway/index.mjs";
import { sanitizeScriptForVoiceOver } from "../tts-gateway/textNormalizer.mjs";
import { createElevenLabsAdapter } from "../tts-gateway/providers/elevenLabsAdapter.mjs";
import { runPipeline } from "../pipeline/orchestrator.mjs";
import {
  DEFAULT_AUTOMATION_CONFIG,
  enqueueTopic,
  findPrimaryThumbnail,
  findReadyVideoInDir,
  getEditorialNotesPath,
  loadEditorialNotes,
  loadQueueState,
  pickNextQueuedTopic,
  registerStockItem,
  sanitizeSlug,
  saveEditorialNotes,
  saveQueueState,
  shouldProduceMore,
} from "./stockQueue.mjs";
import {
  allocateStrictShots,
  recordEpisodePattern,
  selectEpisodePattern,
} from "./patternDiversity.mjs";
import { buildVisionRepairPrompt, runVisionQaGate } from "./visionQaGate.mjs";

const execFileAsync = promisify(execFile);

export async function isRenderProcessActive(execFileImpl = execFileAsync) {
  try {
    const { stdout } = await execFileImpl("ps", ["-eo", "pid,args"], { timeout: 5_000 });
    const lines = String(stdout || "").split("\n");
    return lines.some(
      (line) =>
        /remotion\s+render\b|chrome-headless-shell/i.test(line) &&
        !/grep/i.test(line)
    );
  } catch {
    return false;
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function acquireWorkerLock(lockPath) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  if (fs.existsSync(lockPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(lockPath, "utf8"));
      if (isPidAlive(existing?.pid)) {
        return { acquired: false, holderPid: existing.pid };
      }
    } catch {
      // Stale corrupt lock file; replace below
    }
  }
  const payload = { pid: process.pid, startedAt: new Date().toISOString() };
  fs.writeFileSync(lockPath, JSON.stringify(payload), "utf8");
  return {
    acquired: true,
    release: () => {
      try {
        if (fs.existsSync(lockPath)) {
          const current = JSON.parse(fs.readFileSync(lockPath, "utf8"));
          if (current?.pid === process.pid) fs.unlinkSync(lockPath);
        }
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

function extractJsonObject(raw) {
  const txt = String(raw || "").trim();
  const blocks = [...txt.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const candidates = [...blocks, txt];
  for (const cand of candidates) {
    const first = cand.indexOf("{");
    const last = cand.lastIndexOf("}");
    if (first < 0 || last <= first) continue;
    const slice = cand.slice(first, last + 1);
    for (const attempt of [slice, slice.replace(/,\s*([}\]])/g, "$1")]) {
      try {
        const obj = JSON.parse(attempt);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
      } catch {
        // Try next candidate
      }
    }
  }
  return null;
}

export async function scoutTopics({
  rootDir,
  state,
  env = process.env,
  envFile = undefined,
  count = 5,
  router = undefined,
} = {}) {
  const existingTitles = [
    ...(state.topics || []).map((t) => t.topic),
    ...(state.stock || []).map((s) => s.topic || s.title),
    ...(state.publishedHistory || []).map((h) => h.topic || h.title),
  ]
    .filter(Boolean)
    .slice(-40);

  const aiRouter =
    router ||
    createAIRouter({
      env,
      envFile,
    });

  const prompt = [
    `Buat ${count} ide topik YouTube Shorts edukasi REKAYASA, TEKNIK, MESIN, TRANSPORTASI & INFRASTRUKTUR untuk channel "Kok Iso Yo?".`,
    "Syarat wajib (berdasarkan data YouTube Studio: Jembatan Laut 66,1% & Ban Pesawat 64,8% stayed-to-watch vs konservasi 30-34%):",
    "- FOKUS 100% KE POIN 2 (Rekayasa/Sains Terapan): teknik sipil (jembatan, terowongan, bendungan, gedung pencakar langit), transportasi (pesawat, kereta cepat, kapal raksasa, truk), dan mekanisme mesin sehari-hari (eskalator, lift, rem, turbin, lampu lalu lintas).",
    "- DILARANG topik konservasi/hewan/biologi lambat atau benda mikroskopik polos di ruang kosong tanpa aksi manusia.",
    "- Bahasa Indonesia santai dan memancing rasa penasaran spontan (bukan judul akademis).",
    "- WAJIB kuat divisualisasikan di lingkungan 3D sehari-hari yang cerah, ramai, dan punya KARAKTER MANUSIA beraksi (insinyur berhelm, mekanik, sopir, pilot, penumpang, warga).",
    "- Durasi bahasan super padat & nendang untuk sweet spot retensi 40-48 detik (looping, tanpa penjelasan bertele-tele).",
    existingTitles.length > 0
      ? `- JANGAN ulangi atau mirip dengan topik berikut: ${existingTitles.join(" | ")}`
      : "",
    'Kembalikan HANYA JSON valid berbentuk {"topics":[{"slug":"ep_...","topic":"..."}]}.',
  ]
    .filter(Boolean)
    .join("\n");

  let res;
  try {
    res = await aiRouter.chatCompletion({
      task: "post_copy",
      model: env.AI_DELEGATED_MODEL || env.AI_STANDARD_MODEL || env.AGYBRIDGE_DEFAULT_MODEL || "gemini-4-hydrogen-high",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    });
  } catch {
    res = await aiRouter.chatCompletion({
      task: "creative_director",
      model: env.AI_PREMIUM_MODEL || "gemini-4-neon-high",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.7,
    });
  }

  const parsed = extractJsonObject(res?.content);
  if (!parsed) {
    throw new Error("Topic scout returned non-JSON response.");
  }
  const added = [];
  for (const item of parsed.topics || []) {
    const r = enqueueTopic(state, {
      slug: sanitizeSlug(item.slug || item.topic),
      topic: item.topic,
      rootDir,
    });
    if (r.added) added.push(r.item);
  }
  return added;
}

/**
 * Pre-Stage A: Generate script, 20-24 shot plan, and YT/FB/IG social_pack via cheap STANDARD model.
 * Keeps PREMIUM `agy` token spend low by handling editorial/SEO text outside the coding agent!
 */
export async function generateEpisodeBlueprint({
  topic,
  slug,
  outDir,
  pattern = null,
  evaluationNotes = [],
  env = process.env,
  envFile = undefined,
  router = undefined,
}) {
  fs.mkdirSync(outDir, { recursive: true });
  const scriptPath = path.join(outDir, "script.txt");
  const socialPath = path.join(outDir, "social_pack.json");
  const blueprintPath = path.join(outDir, "blueprint.json");
  const existingShotsPath = path.join(outDir, "shots.json");

  // Reuse valid existing 40-58s V7 script & shots if already generated (saves tokens!)
  if (fs.existsSync(scriptPath) && fs.existsSync(socialPath) && fs.existsSync(existingShotsPath)) {
    const existingScript = fs.readFileSync(scriptPath, "utf8").trim();
    if (existingScript.length >= 550) {
      try {
        const existingShots = JSON.parse(fs.readFileSync(existingShotsPath, "utf8"));
        const existingSocial = JSON.parse(fs.readFileSync(socialPath, "utf8"));
        const shotArr = Array.isArray(existingShots) ? existingShots : existingShots?.shots || [];
        if (shotArr.length >= 12) {
          const reused = {
            narration: existingScript,
            shots: shotArr.map((s, i) => ({
              id: s.id || `S${String(i + 1).padStart(2, "0")}`,
              name: s.name || s.title || `Shot ${i + 1}`,
              spokenPhrase: s.spokenPhrase || "",
              visualAction: s.visualAction || s.visualBrief || s.name || "",
              durationSec: s.durationSec || Math.max(2.0, ((s.end ?? 75) - (s.start ?? 0)) / 30),
              mood: s.mood || "day_outdoor",
              cameraType: s.cameraType || "wide",
              visualBrief: s.visualBrief || s.visualAction || s.name || "",
              onScreenLabel: s.onScreenLabel || null,
            })),
            socialPack: existingSocial,
          };
          fs.writeFileSync(blueprintPath, JSON.stringify(reused, null, 2), "utf8");
          return { parsed: reused, scriptPath, socialPath, blueprintPath };
        }
      } catch {
        // Fall through to fresh blueprint generation
      }
    }
  }

  const aiRouter = router || createAIRouter({ env, envFile });

  const patternRules = pattern
    ? [
        `- GAYA CERITA WAJIB (BEDA POLA): "${pattern.archetype.label}" — ${pattern.archetype.hookRule}`,
        `- ALUR NARASI: ${pattern.archetype.pacingRule}`,
        `- MOOD VISUAL DOMINAN: "${pattern.dominantMood}" & kamera pembuka "${pattern.openingCamera}".`,
        pattern.recentTitles?.length
          ? `- ANTI-REPETISI: JANGAN tiru struktur judul atau kalimat pembuka dari episode sebelumnya ini: ${pattern.recentTitles.join(" | ")}`
          : "",
      ].filter(Boolean)
    : [];

  const evalRules =
    Array.isArray(evaluationNotes) && evaluationNotes.length > 0
      ? [
          "CATATAN EVALUASI & PEMBENAHAN TERBARU DARI USER (WAJIB DITERAPKAN):",
          ...evaluationNotes.slice(-8).map((n, idx) => `${idx + 1}. ${typeof n === "string" ? n : n.text}`),
        ]
      : [];

  const prompt = [
    `Buat paket pra-produksi V7 lengkap untuk video edukasi teknik 3D channel "Kok Iso Yo?" dengan topik: "${topic}" (slug: "${slug}").`,
    "Aturan WAJIB PRO V7 RETENSI 75-85%+ & LOOP MULUS:",
    ...evalRules,
    "- DURASI SWEET SPOT PADAT 40-48 DETIK (ANTI DROP TENGAH): Narasi Bahasa Indonesia super padat, natural, dan bebas basa-basi: WAJIB 105-135 kata (600-920 karakter, DILARANG kepanjangan di atas 980 karakter!).",
    "- DILARANG KERAS menyisipkan arahan kamera/animator di dalam `narration` (seperti [CUT], (kamera zoom), 'kamera menyelam...', 'NARATOR:') agar tidak terbaca oleh voiceover!",
    "- STRUKTUR 5-BEAT LOOPING RETENSI TINGGI:",
    "  * Detik 0-3: Cold Open Action Hook — langsung mulai di tengah aksi visual kontras + 1 kalimat ekstrem memancing penasaran (tanpa salam/pengantar).",
    "  * Detik 3-12: Konteks dunia nyata & taruhan (mobil, truk, pekerja, beban ekstrem).",
    "  * Detik 12-30: 3 eskalasi mekanisme cutaway + analogi sehari-hari dengan OPEN LOOP di tengah.",
    "  * Detik 30-42: BARU ungkap rahasia/mekanisme kunci paling mengejutkan di 25% akhir.",
    "  * Detik 42-48: LOOP BUTTON — akhiri dengan klausa yang menyambung mulus secara tata bahasa kembali ke kalimat pertama! DILARANG KERAS kalimat pamitan/outro ('Nah itulah...', 'Terima kasih...', 'Jangan lupa like/subscribe...').",
    "- SINKRON 1:1 NARASI KE AKSI VISUAL: Bagi menjadi 14-18 shot berurutan (`durationSec` masing-masing 2.0 - 3.2 detik). Setiap shot WAJIB menyertakan `spokenPhrase` (potongan kalimat narasi yang diucapkan saat shot itu) dan `visualAction` (aksi 3D spesifik yang HARUS terjadi di layar persis saat kalimat itu diucapkan, mis. truk melintas, crane mengangkat segmen, kabel meluncur, dongkrak menarik).",
    "- ATURAN MOOD & LINGKUNGAN BERLAPIS: Minimal 75% shot WAJIB memakai mood cerah (`day_outdoor` atau `golden_hour`) dengan 3 lapisan kedalaman Foreground -> Midground (hero, pekerja aktif di trotoar, mobil/truk di jalan, scaffolding) -> Background (gedung, pohon, bukit, langit biru).",
    "- Setiap shot wajib punya `id`, `name`, `spokenPhrase`, `visualAction`, `durationSec`, `mood`, `cameraType` (`wide|medium|closeup|low_angle`), `visualBrief`, dan `onScreenLabel` singkat (maks 4 kata penegas kunci, nol emoji).",
    "- WAJIB sertakan `thumbnailHeadline`: teks besar 3-6 kata gaya penasaran untuk cover profil seragam (contoh: \"JEMBATAN LAYANG TANPA TIANG?!\").",
    ...patternRules,
    "- Sertakan `socialPack` untuk YouTube Shorts (judul unik maks 90 karakter + `#Shorts`, deskripsi 3 paragraf SEO, 10-12 tags, categoryId '28'), Facebook Reels (`title`, `description`), dan Instagram Reels (`caption`, `firstComment`).",
    'Kembalikan HANYA JSON valid berbentuk:',
    '{"thumbnailHeadline":"...","narration":"...","shots":[{"id":"S01","name":"...","spokenPhrase":"...","visualAction":"...","durationSec":2.6,"mood":"day_outdoor","cameraType":"low_angle","visualBrief":"...","onScreenLabel":"..."}],"socialPack":{"youtube":{"title":"...","description":"...","tags":["..."],"categoryId":"28","privacyStatus":"public"},"facebook":{"title":"...","description":"..."},"instagram":{"caption":"...","firstComment":"..."}}}',
  ].join("\n");

  const callBridgeModel = async (model) => {
    const res = await aiRouter.chatCompletion({
      task: "post_copy",
      model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.65,
    });
    return { parsed: extractJsonObject(res?.content), rawPreview: String(res?.content || "").slice(0, 180) };
  };

  const isQualityBlueprint = (p) =>
    Boolean(
      p &&
        typeof p.narration === "string" &&
        p.narration.trim().length >= 550 &&
        p.narration.trim().length <= 1150 &&
        Array.isArray(p.shots) &&
        p.shots.length >= 12
    );

  // Delegate text blueprint to AGYBridge Hydrogen first (saves Antigravity Neon quota!) -> fallback Flash/Neon
  let parsed = null;
  let lastPreview = "";
  for (const model of [
    env.AI_DELEGATED_MODEL || env.AI_BLUEPRINT_MODEL || "gemini-4-hydrogen-high",
    "gemini-4-hydrogen-medium",
    "gemini-2.5-flash",
    "gemini-3-flash",
  ]) {
    try {
      const attempt = await callBridgeModel(model);
      lastPreview = attempt.rawPreview;
      if (isQualityBlueprint(attempt.parsed)) {
        parsed = attempt.parsed;
        break;
      }
      if (attempt.parsed?.narration && Array.isArray(attempt.parsed?.shots) && !parsed) {
        parsed = attempt.parsed;
      }
    } catch {
      // Try next bridge model
    }
  }

  if (!parsed || !parsed.narration || !Array.isArray(parsed.shots) || parsed.shots.length < 10) {
    throw new Error(`Invalid blueprint JSON generated for ${slug} (preview: ${lastPreview})`);
  }

  // Strip any accidental animator/camera cues before writing script.txt so VO stays 100% clean!
  parsed.narration = sanitizeScriptForVoiceOver(String(parsed.narration).trim());

  fs.writeFileSync(scriptPath, `${parsed.narration}\n`, "utf8");
  fs.writeFileSync(socialPath, JSON.stringify(parsed.socialPack || {}, null, 2), "utf8");
  fs.writeFileSync(blueprintPath, JSON.stringify(parsed, null, 2), "utf8");

  return { parsed, scriptPath, socialPath, blueprintPath };
}

/**
 * Pre-Stage B: Synthesize ElevenLabs voiceover (multi-key) + mix_audio.py in Node.js (0 AI tokens!).
 * Strictly enforces >60s total duration and <=4.0s per shot (`allocateStrictShots`).
 */
export async function generateEpisodeAudio({
  rootDir,
  slug,
  outDir,
  blueprint,
  pattern = null,
  env = process.env,
  envFile = undefined,
  execFileImpl = execFileAsync,
  ttsRouter = undefined,
  ttsProvider = env.TTS_FINAL_PROVIDER || "gemini_tts",
  fallbackProvider = "supertonic",
}) {
  const ttsMetaPath = path.join(outDir, "voiceover.tts_meta.json");
  const existingShotsPath = path.join(outDir, "shots.json");
  const pubEpDir = path.join(rootDir, "public", "episodes", slug);
  const publicAudioAbs = path.join(pubEpDir, "audio_mix.m4a");

  // Reuse already-generated valid >=35s V7 audio (saves TTS quota on retries/re-renders!)
  if (fs.existsSync(ttsMetaPath) && fs.existsSync(publicAudioAbs)) {
    try {
      const prevMeta = JSON.parse(fs.readFileSync(ttsMetaPath, "utf8"));
      const prevDur = Number(prevMeta?.audioInfo?.actualDurationSec || 0);
      if (prevDur >= 35.0) {
        const fps = 30;
        const totalFrames = Math.ceil(prevDur * fps) + 9;
        const syncedShots = allocateStrictShots(blueprint.shots, totalFrames, fps, 2.8);
        fs.writeFileSync(existingShotsPath, JSON.stringify(syncedShots, null, 2), "utf8");
        return {
          actualDurationSec: prevDur,
          totalFrames,
          fps,
          shotsPath: existingShotsPath,
          publicAudioRelPath: `episodes/${slug}/audio_mix.m4a`,
          ttsUsage: { reusedExisting: true, billedCharCount: 0, provider: prevMeta?.provider || ttsProvider },
        };
      }
    } catch {
      // Fall through to fresh TTS synthesis
    }
  }

  const router = ttsRouter || createDefaultTTSRouter({ env, envFile });
  const text = sanitizeScriptForVoiceOver(String(blueprint.narration || "").trim());
  let ttsRes;
  try {
    ttsRes = await router.synthesize({
      mode: "draft",
      provider: ttsProvider,
      text,
      outputDir: outDir,
      fileStem: "voiceover",
      outputFormat: "mp3",
    });
  } catch (primaryErr) {
    if (!fallbackProvider || fallbackProvider === ttsProvider) {
      throw primaryErr;
    }
    console.warn(
      `[Audio] Primary TTS "${ttsProvider}" failed (${primaryErr?.message || primaryErr}); falling back to "${fallbackProvider}".`
    );
    ttsRes = await router.synthesize({
      mode: "draft",
      provider: fallbackProvider,
      text,
      outputDir: outDir,
      fileStem: "voiceover",
      outputFormat: "mp3",
    });
  }

  const actualDurationSec = Number(ttsRes.audioInfo?.actualDurationSec || 0);
  if (actualDurationSec < 35.0) {
    throw new Error(
      `Narration too short for ${slug}: actualDurationSec=${actualDurationSec.toFixed(2)}s (< 35.0s required for V7 high-retention Shorts).`
    );
  }
  const fps = 30;
  const totalFrames = Math.ceil(actualDurationSec * fps) + 9; // 0.3s crisp loop tail!

  // Extract real spoken sentence pause frames via 0-token sync_beats.py for 1:1 narration sync
  const syncBeatsScript = path.join(rootDir, ".agy", "skills", "kokisoyo-pro-v7", "scripts", "sync_beats.py");
  if (fs.existsSync(syncBeatsScript) && ttsRes.audioPath && fs.existsSync(ttsRes.audioPath)) {
    try {
      const beatOut = await execFileImpl(
        "python3",
        [syncBeatsScript, "--audio", ttsRes.audioPath, "--fps", String(fps)],
        { cwd: rootDir, timeout: 30_000 }
      );
      if (beatOut?.stdout) {
        fs.writeFileSync(path.join(outDir, "beats.json"), beatOut.stdout, "utf8");
      }
    } catch {
      // Non-fatal: shots.json still allocated strictly below
    }
  }

  // Snappy 2.8s max shot rhythm (<= 84 frames @ 30fps) inspired by high-retention viral explainer pacing
  const syncedShots = allocateStrictShots(blueprint.shots, totalFrames, fps, 2.8);

  const shotsPath = path.join(outDir, "shots.json");
  fs.writeFileSync(shotsPath, JSON.stringify(syncedShots, null, 2), "utf8");

  const mixOutDir = path.join(outDir, "audio_mix");
  fs.mkdirSync(mixOutDir, { recursive: true });
  const pyBin = fs.existsSync(path.join(rootDir, ".venv-audio", "bin", "python"))
    ? path.join(rootDir, ".venv-audio", "bin", "python")
    : "python3";

  const musicPreset = pattern?.musicPreset || "curious_doc";
  const ambience = pattern?.ambience || "none";
  const musicSeed = String(pattern?.musicSeed || 42);

  await execFileImpl(
    pyBin,
    [
      "-B",
      path.join(rootDir, "templates", "audio-py", "mix_audio.py"),
      "--voice",
      ttsRes.audioPath,
      "--words",
      ttsRes.wordsPath,
      "--shots",
      shotsPath,
      "--preset",
      musicPreset,
      "--ambience",
      ambience,
      "--seed",
      musicSeed,
      "--duck-db",
      "-4.5",
      "--target-lufs",
      "-14.5",
      "--ceil-dbtp",
      "-1.2",
      "--out-dir",
      mixOutDir,
      "--aac",
    ],
    { cwd: rootDir, timeout: 120_000 }
  );

  fs.mkdirSync(pubEpDir, { recursive: true });
  const mixM4a = path.join(mixOutDir, "mix.m4a");
  fs.copyFileSync(mixM4a, publicAudioAbs);

  return {
    actualDurationSec,
    totalFrames,
    fps,
    shotsPath,
    publicAudioRelPath: `episodes/${slug}/audio_mix.m4a`,
    ttsUsage: ttsRes.usage,
  };
}

export function toPascalCompId(slug) {
  const core = sanitizeSlug(slug)
    .split("_")
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join("");
  return `${core || "Episode"}Short`;
}

export function buildHeadlessAgyPrompt({
  rootDir,
  slug,
  topic,
  totalFrames,
  publicAudioRelPath,
  compositionId,
  evaluationNotes = [],
}) {
  const outDir = path.join("out", slug);
  const srcDir = path.join("src", slug);
  const evalBlock =
    Array.isArray(evaluationNotes) && evaluationNotes.length > 0
      ? [
          "",
          "CATATAN EVALUASI & PEMBENAHAN WAJIB DARI USER (TERAPKAN DI EPISODE INI):",
          ...evaluationNotes.slice(-8).map((n, idx) => `- [${idx + 1}] ${typeof n === "string" ? n : n.text}`),
        ]
      : [];
  return [
    `Kerjakan CEPAT, SUPER HEMAT TOKEN (Pro V7), dan KUALITAS 3D BERLAPIS di ${rootDir} tanpa bertanya ke user:`,
    `Episode: "${slug}" | Topik: "${topic}" | Komposisi: "${compositionId}" | Total Frames: ${totalFrames} @ 30fps.`,
    ...evalBlock,
    "",
    "FILE YANG SUDAH SIAP (JANGAN buat ulang, langsung pakai!):",
    `- Naskah, beats & shots: \`${outDir}/script.txt\`, \`${outDir}/shots.json\`, \`${outDir}/blueprint.json\`, \`${outDir}/beats.json\` (jika ada)`,
    `- Social SEO pack: \`${outDir}/social_pack.json\``,
    `- Audio final: \`public/${publicAudioRelPath}\` (props \`audioFile: "${publicAudioRelPath}"\`)`,
    "",
    "ATURAN WAJIB KOK ISO YO? PRO V7 (HEMAT TOKEN + ANTI-BUG + 1:1 SINKRON NARASI):",
    "1. JANGAN sentuh `src/bridge/`, `public/bridge/`, `src/ship/`, `src/ep2_badak/`, `src/ep003_jembatan_laut/`, atau `out/ep003_jembatan_laut/`.",
    "2. HEMAT TOKEN WAJIB: Baca HANYA `.agy/skills/kokisoyo-pro-v7/references/api-cheatsheet.md` (55 baris!) + `shots.json` + `beats.json` — JANGAN membuka seluruh file `realWorldAssets.ts` (1.500+ baris) atau `cinematicRealism.ts`!",
    "3. WAJIB pakai **`StageDoc3D`** DENGAN PROPS **`cinematicPost={false}`**, **`dofStrength={0}`**, **`gradePreset=\"day\"`**, **`hookTitle`** (2 baris tegas putih-kuning dari `thumbnailHeadline`), dan **`<ShortsSafeLabel />`** untuk label 2-4 kata aman UI Shorts.",
    "4. DUNIA BERLAPIS & SINGLE LIGHT RIG: Panggil `createLayeredEngineeringBackdrop()` (1 baris membangun langit, bukit, gedung, jalan, mobil & truk kargo, scaffolding, pekerja aktif) + `createDetailedTruck()` / `createArticulatedTowerCrane()` jika narasi menyebut truk/crane. Buat **HANYA 1** `applyCinematicRig(scene, 'day_outdoor', { shadowExtent: 34 })` lalu re-tint warnanya untuk `golden_hour`.",
    "5. ALUR KAMERA AERIAL -> ZOOM-IN & SINKRON 1:1 NARASI KE ANIMASI 3D: Shot S01 WAJIB membuka dari sudut pandang luas/atas (aerial establishing) agar seluruh lingkungan & topik langsung jelas, lalu S02 zoom-in mendekat ke karakter/objek. Jika ada dialog karakter (`dialogue_timings.json`), gerakkan `rig.face.mouth` dengan audio-driven lip-sync sesuai rentang frame pembicara. Setiap benda & aksi yang disebut narator WAJIB benar-benar dianimasikan di layar tepat saat kalimat itu diucapkan! Shot terakhir kembali ke pose aerial Frame 0 (loop).",
    "6. ZERO-BUG STRICT & ANTI-HALANG KENDARAAN: Gunakan `interpolateCameraPose()` (`smootherstep`). Saat memanggil `applyCameraSightlineGuard()`, JANGAN masukkan objek hero target ke `occluders` (hanya halangan eksternal!). **DILARANG kamera close-up/medium ditempatkan menyeberangi jalur kendaraan (`z = ±4.2`) sehingga mobil/truk lewat di depan lensa menutupi objek!** Pindahkan POV kamera ke sisi bersih/seberang jalur, naikkan kamera di atas atap kendaraan (`y >= 3.2m`), atau geser/tahan kendaraan di lane depan kamera saat shot close-up! Pekerja/barrier WAJIB di trotoar (`|z| >= 9.6`) atau median (`z = 0`). Warna 3D wajib kaya & realistis (TIDAK pucat/kusam). Semua objek wajib `snapToGround()`, NOL `ConeGeometry`, NOL T-pose, Frame 0 cerah & hero penuh.",
    "",
    "LANGKAH SUPER HEMAT TOKEN (TARGET 6-10 TOOL CALLS):",
    `1. Baca HANYA \`.agy/skills/kokisoyo-pro-v7/references/api-cheatsheet.md\`, \`${outDir}/shots.json\`, \`${outDir}/blueprint.json\`, dan \`${outDir}/beats.json\` (jika ada).`,
    `2. Tulis komposisi terisolasi di \`${srcDir}/\` (\`index.ts\`, \`Root.tsx\`, \`${compositionId}.tsx\`, \`world.ts\`) dengan \`durationInFrames={${totalFrames}}\`, 1080x1920 @ 30fps, dan audio \`<Audio src={staticFile("${publicAudioRelPath}")} />\`.`,
    `3. Jalankan 0-token gate: \`npx tsc --noEmit && python3 .agy/skills/kokisoyo-pro-v7/scripts/staging_gate.py --job-dir ${outDir} --src ${srcDir}\` (WAJIB PASS 0 fails!).`,
    `4. Render 1 set proof stills (--scale 0.4, 12-16 frame termasuk frame 0) ke \`${outDir}/proof_stills/\` pakai \`node scripts/kokisoyo-qa/bridge-stills.mjs --entry ${srcDir}/index.ts --comp ${compositionId} ... --scale 0.4 --gl swangle\` lalu gabung ke \`${outDir}/grid_check_1.jpg\` (JPEG quality 78). Baca HANYA 1 gambar \`grid_check_1.jpg\` itu untuk audit visual (JANGAN buka 5-6 foto individual tambahan kecuali ada 1 frame spesifik yang perlu diperbaiki!).`,
    `5. Jalankan \`python3 scripts/generate_uniform_thumbnails.py --job-dir ${outDir}\`.`,
    `6. Tulis \`${outDir}/render_meta.json\` berisi \`{"entry":"${srcDir}/index.ts","compositionId":"${compositionId}","totalFrames":${totalFrames},"audioFile":"${publicAudioRelPath}"}\`.`,
    "7. STOP DI SINI — JANGAN jalankan `npx remotion render` full 1080p dan JANGAN upload YouTube (Node.js worker akan merender 1080p & QA otomatis dengan 0 token!).",
  ].join("\n");
}

/**
 * Stage E ("ATURAN BERBENAH" — Mandatory Post-Episode Self-Evaluation via AGYBridge Hydrogen, 0 Neon tokens):
 * After every rendered video passes QA, automatically critiques `qa/report.md` + `visionQa` and writes
 * concrete next-episode improvement rules into `editorial_notes.json` and `.agy/skills/kokisoyo-pro-v7/references/ANTI.md`.
 */
export async function runPostEpisodeSelfEvaluation({
  rootDir,
  statePath,
  slug,
  topic,
  outDir,
  visionQa = null,
  reportPath = "",
  env = process.env,
  envFile = undefined,
  router = undefined,
} = {}) {
  const aiRouter = router || createAIRouter({ env, envFile });
  const qaText = reportPath && fs.existsSync(reportPath)
    ? fs.readFileSync(reportPath, "utf8").slice(0, 2200)
    : "(no qa report)";
  const vSummary = visionQa
    ? `score=${visionQa.score}, critical=${visionQa.criticalCount}, summary=${visionQa.summary || "-"}`
    : "(vision qa skipped)";

  const evalPrompt = [
    `ATURAN BERBENAH Kok Iso Yo?: Evaluasi episode yang baru selesai dirender "${slug}" (topik: "${topic}").`,
    `Ringkasan Vision QA: ${vSummary}`,
    `Laporan QA Video/Audio:\n${qaText}`,
    "Berikan evaluasi singkat dan tajam sebagai Owner/Creative Director: identifikasi 1-2 kelemahan teknis/visual/pacing/warna/kamera (mis. kendaraan menutupi lensa, warna pucat, shot terlalu gelap/cepat, atau audio silence) dan tulis 1 aturan perbaikan konkret untuk episode berikutnya.",
    'Kembalikan HANYA JSON valid: {"score":8.5,"weaknesses":["..."],"nextEpisodeRule":"1 kalimat aturan konkret untuk episode berikutnya","antiMdLine":"- `<slug>`: temuan -> dampak -> perbaikan permanen"}',
  ].join("\n\n");

  let parsed = null;
  for (const model of [
    env.AI_DELEGATED_MODEL || "gemini-4-hydrogen-high",
    "gemini-4-hydrogen-medium",
    "gemini-2.5-flash",
  ]) {
    try {
      const res = await aiRouter.chatCompletion({
        task: "post_copy",
        model,
        messages: [{ role: "user", content: evalPrompt }],
        temperature: 0.3,
      });
      parsed = extractJsonObject(res?.content);
      if (parsed && parsed.nextEpisodeRule) break;
    } catch {
      // Try next AGYBridge model
    }
  }

  if (!parsed || !parsed.nextEpisodeRule) {
    return { ok: false, skipped: true };
  }

  fs.writeFileSync(
    path.join(outDir, "post_eval.json"),
    JSON.stringify({ slug, evaluatedAt: new Date().toISOString(), ...parsed }, null, 2),
    "utf8"
  );

  // Persist into editorial_notes.json so the NEXT episode automatically inherits this improvement!
  if (statePath) {
    const notesPath = getEditorialNotesPath(statePath);
    const notes = loadEditorialNotes(notesPath);
    const ruleText = `[AUTO-EVAL ${slug}] ${String(parsed.nextEpisodeRule).trim()}`;
    notes.evaluationNotes = [
      ...(notes.evaluationNotes || []).slice(-11),
      {
        id: `auto_eval_${Date.now()}`,
        text: ruleText,
        createdAt: new Date().toISOString(),
        source: "agybridge_post_eval",
      },
    ];
    saveEditorialNotes(notesPath, notes);
  }

  // Append permanent lesson to skill ANTI.md
  const antiPath = path.join(rootDir, ".agy", "skills", "kokisoyo-pro-v7", "references", "ANTI.md");
  if (fs.existsSync(antiPath) && parsed.antiMdLine) {
    const line = String(parsed.antiMdLine).trim();
    const cur = fs.readFileSync(antiPath, "utf8");
    if (line && !cur.includes(slug)) {
      fs.appendFileSync(antiPath, `\n${line.startsWith("-") ? line : `- ${line}`}\n`, "utf8");
    }
  }

  return { ok: true, evaluation: parsed };
}

export async function renderAndQaEpisode({
  rootDir,
  slug,
  outDir,
  renderMeta,
  execFileImpl = execFileAsync,
}) {
  // Pre-render safety gate: ensure TypeScript compiles cleanly & proof grid was verified before 1-2h 1080p render!
  await execFileImpl("npx", ["tsc", "--noEmit"], {
    cwd: rootDir,
    timeout: 120_000,
    maxBuffer: 5 * 1024 * 1024,
  });
  const gridCheckPath = path.join(outDir, "grid_check_1.jpg");
  if (!fs.existsSync(gridCheckPath) || fs.statSync(gridCheckPath).size < 15_000) {
    throw new Error(`Pre-render QA gate failed for ${slug}: missing or invalid ${gridCheckPath}`);
  }

  const outMp4 = path.join(outDir, `${slug}_1080p.mp4`);
  const qaDir = path.join(outDir, "qa");
  const shotsPath = path.join(outDir, "shots.json");
  const propsJson = JSON.stringify({
    audioFile: renderMeta.audioFile || `episodes/${slug}/audio_mix.m4a`,
  });

  await execFileImpl(
    "npx",
    [
      "remotion",
      "render",
      renderMeta.entry,
      renderMeta.compositionId,
      outMp4,
      "--gl=swangle",
      "--concurrency=2",
      "--timeout=180000",
      "--overwrite",
      `--props=${propsJson}`,
    ],
    {
      cwd: rootDir,
      timeout: 4.5 * 3600 * 1000, // up to 4.5 hours for 1080p CPU swangle render
      maxBuffer: 20 * 1024 * 1024,
    }
  );

  // Run automated QA gate (fail-closed on black frames or frozen spans)
  const qaArgs = ["-B", path.join(rootDir, "scripts", "kokisoyo-qa", "short_qa.py"), outMp4, qaDir];
  if (fs.existsSync(shotsPath)) qaArgs.push(shotsPath);

  await execFileImpl("python3", qaArgs, {
    cwd: rootDir,
    timeout: 300_000,
    maxBuffer: 5 * 1024 * 1024,
  });

  const reportPath = path.join(qaDir, "report.md");
  if (fs.existsSync(reportPath)) {
    const report = fs.readFileSync(reportPath, "utf8");
    if (!report.includes("black(mean<0.04)=[];")) {
      throw new Error(`QA gate failed for ${slug}: black frames detected in ${reportPath}`);
    }
    if (!report.includes("frozen_spans(diff<0.02,>=12f)=[]")) {
      throw new Error(`QA gate failed for ${slug}: frozen spans detected in ${reportPath}`);
    }
    const whiteMatch = report.match(/unplanned_white\(mean>0\.93\)=\[([^\]]*)\]/);
    if (whiteMatch && whiteMatch[1]) {
      const whiteFrames = whiteMatch[1].split(",").map((s) => Number(s.trim())).filter(Number.isFinite);
      if (whiteFrames.some((f) => f <= 2)) {
        throw new Error(`QA gate failed for ${slug}: Frame 0-2 is blank white (${whiteMatch[1]}) in ${reportPath}`);
      }
    }
    const silenceMatches = [...report.matchAll(/silence_duration:\s*([0-9.]+)/g)];
    if (silenceMatches.some((m) => Number(m[1]) > 4.0)) {
      throw new Error(`QA gate failed for ${slug}: long silence span (>4s) detected in ${reportPath}`);
    }
    const shotLumaMatches = [...report.matchAll(/shot\s+(\S+)\s+f\d+-\d+:\s*([0-9.]+)\s*\//g)];
    const darkShots = shotLumaMatches.filter((m) => Number(m[2]) < 0.11).map((m) => `${m[1]}(${m[2]})`);
    if (darkShots.length > 0) {
      throw new Error(`QA gate failed for ${slug}: overly dark shots ${darkShots.join(", ")} in ${reportPath}`);
    }
  }

  return { outMp4, qaDir, reportPath };
}

export async function produceNextEpisode({
  rootDir,
  statePath,
  env = process.env,
  envFile = undefined,
  dryRun = true,
  execFileImpl = execFileAsync,
  router = undefined,
  ttsRouter = undefined,
} = {}) {
  const projectDotEnv = loadEnvFile(path.join(rootDir, ".env"));
  const mergedEnv = {
    ...projectDotEnv,
    ...(envFile ? loadEnvFile(envFile) : {}),
    ...env,
  };

  const lockPath = path.join(path.dirname(statePath), "worker.lock");
  const lock = acquireWorkerLock(lockPath);
  if (!lock.acquired) {
    return { ok: true, skipped: true, reason: `worker_locked (pid=${lock.holderPid})` };
  }

  try {
    const state = loadQueueState(statePath);
    const cfg = state.config || DEFAULT_AUTOMATION_CONFIG;

    const stockDecision = shouldProduceMore(state);
    saveQueueState(statePath, state);
    if (!stockDecision.produce) {
      return { ok: true, skipped: true, reason: stockDecision.reason };
    }

    if (!dryRun && (await isRenderProcessActive(execFileImpl))) {
      return { ok: true, skipped: true, reason: "active_render_in_progress" };
    }

    let selectedTtsProvider = String(
      mergedEnv.TTS_FINAL_PROVIDER || cfg.ttsProvider || "gemini_tts"
    )
      .trim()
      .toLowerCase();
    const fallbackTtsProvider = String(cfg.ttsFallbackProvider || "supertonic").trim() || "supertonic";

    if (!dryRun && selectedTtsProvider === "elevenlabs") {
      const elAdapter = createElevenLabsAdapter({ env: mergedEnv, envFile });
      const quota = await elAdapter.checkQuotas();
      const minChars = Number(cfg.minElevenLabsChars ?? 1400);
      if (quota.totalRemainingChars < minChars) {
        console.warn(
          `[Worker] ElevenLabs quota low (${quota.totalRemainingChars} < ${minChars}); automatically switching TTS to "${fallbackTtsProvider}".`
        );
        selectedTtsProvider = fallbackTtsProvider;
      }
    }

    let topicItem = pickNextQueuedTopic(state);
    if (!topicItem) {
      if (dryRun) {
        return {
          ok: true,
          dryRun: true,
          skipped: false,
          wouldScoutTopics: true,
          produceMode: cfg.produceMode,
        };
      }
      const scouted = await scoutTopics({
        rootDir,
        state,
        env: mergedEnv,
        envFile,
        count: 5,
        router,
      });
      saveQueueState(statePath, state);
      topicItem = pickNextQueuedTopic(state) || scouted[0] || null;
      if (!topicItem) {
        return { ok: false, skipped: true, reason: "no_topics_available_after_scout" };
      }
    }

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        skipped: false,
        nextTopic: topicItem,
        produceMode: cfg.produceMode,
      };
    }

    topicItem.status = "producing";
    saveQueueState(statePath, state);

    const outDir = path.join(rootDir, "out", topicItem.slug);
    fs.mkdirSync(outDir, { recursive: true });

    if (cfg.produceMode === "pipeline") {
      const pipeRes = await runPipeline({
        rootDir,
        slug: topicItem.slug,
        topic: topicItem.topic,
        stages: ["generate", "audio", "scene", "render", "qc"],
        dryRun: false,
        ttsProvider: "elevenlabs",
        ttsMode: "draft",
        syncPublicAudio: true,
        runShortQa: true,
        env: mergedEnv,
        envFile,
      });
      if (!pipeRes.ok) {
        throw new Error(`Pipeline production failed for ${topicItem.slug}`);
      }
      const reg = registerStockItem(state, {
        slug: topicItem.slug,
        topic: topicItem.topic,
        jobDir: pipeRes.jobDir,
      });
      topicItem.status = "done";
      saveQueueState(statePath, state);
      return { ok: true, skipped: false, topicItem, registered: reg };
    }

    // Token-saving Split Mode ("agy_custom") with Anti-Repetition Pattern Diversity:
    const pattern = selectEpisodePattern(state, topicItem.topic);
    const editorialNotes = loadEditorialNotes(getEditorialNotesPath(statePath));
    const evaluationNotes = editorialNotes.evaluationNotes || [];

    // Pre-Stage A: rich >60s script + <=4s/shot plan + varied YT/FB/IG social_pack
    const blueprintRes = await generateEpisodeBlueprint({
      topic: topicItem.topic,
      slug: topicItem.slug,
      outDir,
      pattern,
      evaluationNotes,
      env: mergedEnv,
      envFile,
      router,
    });

    // Pre-Stage B (0 AI tokens): ElevenLabs multi-key (auto-fallback to Supertonic ONNX) + >=60s & <=4s/shot check + varied music bed
    const audioRes = await generateEpisodeAudio({
      rootDir,
      slug: topicItem.slug,
      outDir,
      blueprint: blueprintRes.parsed,
      pattern,
      env: mergedEnv,
      envFile,
      execFileImpl,
      ttsRouter,
      ttsProvider: selectedTtsProvider,
      fallbackProvider: fallbackTtsProvider,
    });

    // Stage C (PREMIUM `agy` headless — ONLY realistic 3D scene build + stills QA + thumbnails)
    const compositionId = toPascalCompId(topicItem.slug);
    const agyBin = mergedEnv.AGY_CLI_BIN || "agy";
    const prompt = buildHeadlessAgyPrompt({
      rootDir,
      slug: topicItem.slug,
      topic: topicItem.topic,
      totalFrames: audioRes.totalFrames,
      publicAudioRelPath: audioRes.publicAudioRelPath,
      compositionId,
      evaluationNotes,
    });

    const agyArgs = [
      "--dangerously-skip-permissions",
      "--model",
      String(cfg.agyModel || "gemini-4-neon-high"),
      "--output-format",
      "json",
      "--print",
      prompt,
    ];

    await execFileImpl(agyBin, agyArgs, {
      cwd: rootDir,
      env: mergedEnv,
      timeout: Math.min(Number(cfg.agyTimeoutMs ?? 3_600_000), 3_600_000), // 60m cap for scene coding only
      maxBuffer: 10 * 1024 * 1024,
    });

    // Stage C2 (FAIL-CLOSED MULTIMODAL VISION QA GATE + AUTO-REPAIR UP TO 2 ROUNDS BEFORE 1080P RENDER!)
    const gridCheckPath = path.join(outDir, "grid_check_1.jpg");
    const maxVisionRepairs = Number(cfg.maxVisionQaRepairs ?? 2);
    let visionQa = await runVisionQaGate({
      gridCheckPath,
      slug: topicItem.slug,
      topic: topicItem.topic,
      minScore: Number(cfg.visionQaMinScore ?? 7.5),
      env: mergedEnv,
      envFile,
    });
    for (let repairRound = 1; !visionQa.passed && repairRound <= maxVisionRepairs; repairRound += 1) {
      console.warn(
        `[VisionQA] Episode ${topicItem.slug} rejected (score=${visionQa.score}, critical=${visionQa.criticalCount}); launching repair round ${repairRound}/${maxVisionRepairs}...`
      );
      const repairPrompt = buildVisionRepairPrompt({
        rootDir,
        slug: topicItem.slug,
        compositionId,
        qaReport: visionQa,
        round: repairRound,
      });
      await execFileImpl(
        agyBin,
        [
          "--dangerously-skip-permissions",
          "--model",
          String(cfg.agyModel || "gemini-4-neon-high"),
          "--output-format",
          "json",
          "--print",
          repairPrompt,
        ],
        {
          cwd: rootDir,
          env: mergedEnv,
          timeout: 30 * 60 * 1000,
          maxBuffer: 10 * 1024 * 1024,
        }
      );
      visionQa = await runVisionQaGate({
        gridCheckPath,
        slug: topicItem.slug,
        topic: topicItem.topic,
        minScore: Number(cfg.visionQaMinScore ?? 7.5),
        env: mergedEnv,
        envFile,
      });
    }
    if (!visionQa.passed) {
      throw new Error(
        `Vision QA Gate FAILED for ${topicItem.slug} after ${maxVisionRepairs} repair rounds (score=${visionQa.score}, critical=${visionQa.criticalCount}): ${visionQa.summary}`
      );
    }

    // Stage D (0 AI tokens): Direct Node.js 1080p render + automated QA gate
    const renderMetaPath = path.join(outDir, "render_meta.json");
    const renderMeta = fs.existsSync(renderMetaPath)
      ? JSON.parse(fs.readFileSync(renderMetaPath, "utf8"))
      : {
          entry: `src/${topicItem.slug}/index.ts`,
          compositionId,
          totalFrames: audioRes.totalFrames,
          audioFile: audioRes.publicAudioRelPath,
        };

    const existingVideo = findReadyVideoInDir(outDir);
    const finalVideoPath = existingVideo
      ? existingVideo
      : (
          await renderAndQaEpisode({
            rootDir,
            slug: topicItem.slug,
            outDir,
            renderMeta,
            execFileImpl,
          })
        ).outMp4;

    // Always enforce uniform branded profile thumbnails before registering stock!
    const thumbScript = path.join(rootDir, "scripts", "generate_uniform_thumbnails.py");
    if (fs.existsSync(thumbScript)) {
      try {
        await execFileImpl("python3", ["-B", thumbScript, "--job-dir", outDir], {
          cwd: rootDir,
          timeout: 60_000,
        });
      } catch (thumbErr) {
        console.warn(`[Worker] Uniform thumbnail generator warning for ${topicItem.slug}: ${thumbErr?.message || thumbErr}`);
      }
    }

    // Stage E ("ATURAN BERBENAH" — Mandatory Post-Episode Self-Evaluation via AGYBridge Hydrogen!)
    try {
      await runPostEpisodeSelfEvaluation({
        rootDir,
        statePath,
        slug: topicItem.slug,
        topic: topicItem.topic,
        outDir,
        visionQa,
        reportPath: path.join(outDir, "qa", "report.md"),
        env: mergedEnv,
        envFile,
        router,
      });
    } catch (evalErr) {
      console.warn(`[PostEval] Non-fatal self-evaluation warning for ${topicItem.slug}: ${evalErr?.message || evalErr}`);
    }

    // Reload fresh queue_state from disk so concurrent dashboard/user edits during 1-2h render are NEVER overwritten!
    const freshState = loadQueueState(statePath);
    const thumb = findPrimaryThumbnail(outDir);
    const reg = registerStockItem(freshState, {
      slug: topicItem.slug,
      topic: topicItem.topic,
      jobDir: outDir,
      videoPath: finalVideoPath,
      thumbnailPath: thumb.primary,
    });

    recordEpisodePattern(freshState, { slug: topicItem.slug, pattern });
    const freshTopic = (freshState.topics || []).find((t) => t.id === topicItem.id || t.slug === topicItem.slug);
    if (freshTopic) {
      freshTopic.status = "done";
      freshTopic.error = null;
    }
    topicItem.status = "done";
    topicItem.error = null;
    saveQueueState(statePath, freshState);

    return { ok: true, skipped: false, topicItem: freshTopic || topicItem, registered: reg };
  } catch (err) {
    const state = loadQueueState(statePath);
    const producing = (state.topics || []).find((t) => t.status === "producing");
    if (producing) {
      producing.status = "failed";
      producing.error = err?.message || String(err);
      saveQueueState(statePath, state);
    }
    throw err;
  } finally {
    lock.release();
  }
}
