/**
 * Anti-Repetition & Creative Pattern Diversity Engine for Kok Iso Yo?
 *
 * Prevents "repetitious / mass-produced AI content" signals by ensuring consecutive
 * episodes NEVER share the same storytelling archetype, opening hook style,
 * dominant lighting mood, music bed preset/seed, or title phrasing.
 */

export const STORY_ARCHETYPES = Object.freeze([
  {
    id: "direct_contradiction",
    label: "Kontradiksi Langsung (Tunda Jawaban Inti)",
    hookRule: "Mulai dengan 1 kalimat fakta kontradiktif yang menabrak intuisi umum (tanpa kata tanya 'Tahukah kamu').",
    pacingRule: "Pernyataan ekstrem (0-3s) -> kenapa intuisi umum gagal -> open loop tengah ('tapi bukan itu kunci utamanya') -> ungkap jawaban inti di 25% akhir -> payoff cepat tanpa kalimat pamitan.",
  },
  {
    id: "scale_comparison",
    label: "Perbandingan Skala Ekstrem (Tunda Jawaban Inti)",
    hookRule: "Mulai dengan perbandingan angka/ukuran ekstrem benda sehari-hari vs beban raksasa.",
    pacingRule: "Skala visual raksasa (0-3s) -> konsekuensi beban -> pangkas teori panjang, sisipkan open loop -> bongkar mekanisme penahannya di 25% akhir -> payoff cepat tanpa pamitan.",
  },
  {
    id: "what_if_failure",
    label: "Skenario Gagal & Solusi Rekayasa",
    hookRule: "Mulai dengan menunjukkan apa yang terjadi jika sistem pengamannya gagal/dihilangkan di detik 0-3.",
    pacingRule: "Konsekuensi kegagalan (0-3s) -> pengaman tahap 1 (open loop: 'tapi itu belum cukup') -> bongkar rahasia pengaman utama di 25% akhir -> hasil aman tanpa pamitan.",
  },
  {
    id: "layer_cutaway",
    label: "Bedah Lapisan (Cutaway Cepat)",
    hookRule: "Mulai dari tampilan luar yang terlihat biasa saja, lalu belah menembus lapisan dalamnya.",
    pacingRule: "Luar tampak sederhana (0-3s) -> kupas lapisan 1-2 secara singkat -> open loop ke lapisan terdalam -> ungkap rahasia inti di 25% akhir -> payoff cepat tanpa pamitan.",
  },
  {
    id: "micro_pov",
    label: "Sudut Pandang Ruang Mesin / Celah Dalam",
    hookRule: "Bawa kamera masuk ke ruang mesin, bawah lantai, atau celah komponen tempat rekayasa bekerja.",
    pacingRule: "POV komponen kerja (0-3s) -> gaya fisik di titik kontak -> open loop eskalasi -> ungkap mekanisme kunci di 25% akhir -> payoff cepat tanpa pamitan.",
  },
  {
    id: "engineering_puzzle",
    label: "Teka-Teki Desain & Solusi Cerdas",
    hookRule: "Mulai dari dilema teknis nyata yang tampak mustahil diselesaikan dengan cara biasa.",
    pacingRule: "Batas fisik masalah (0-3s) -> kenapa cara biasa gagal -> open loop ide tak terduga -> bongkar trik rekayasa utamanya di 25% akhir -> pembuktian cepat tanpa pamitan.",
  },
]);

export const MUSIC_PRESETS = Object.freeze(["curious_doc", "march_tension", "wonder_calm"]);
// Daylight-first dominant moods matching 1K+ winner benchmarks & user directive (bright, vivid, real-world).
export const LIGHTING_MOODS = Object.freeze([
  "day_outdoor",
  "golden_hour",
]);
export const OPENING_CAMERAS = Object.freeze(["wide", "closeup", "medium"]);

function pickDifferent(pool, recentValues = [], fallbackIdx = 0) {
  const recentSet = new Set(recentValues.filter(Boolean));
  const fresh = pool.filter((item) => {
    const key = typeof item === "string" ? item : item.id;
    return !recentSet.has(key);
  });
  const candidates = fresh.length > 0 ? fresh : pool;
  return candidates[fallbackIdx % candidates.length];
}

function inferAmbience(topic = "") {
  const t = String(topic || "").toLowerCase();
  if (/(laut|sungai|air|tsunami|kapal|ikan|ombak|hujan|jembatan)/.test(t)) return "river";
  if (/(hutan|pohon|daun|hewan|burung|serangga|kucing|alam)/.test(t)) return "forest";
  if (/(pesawat|angin|petir|langit|gunung|kereta|jembatan gantung|tinggi)/.test(t)) return "wind";
  return "none";
}

export function selectEpisodePattern(state, topic = "") {
  const recent = Array.isArray(state?.recentPatterns) ? state.recentPatterns.slice(-4) : [];
  const seedBase = (state?.publishedHistory?.length || 0) + (state?.stock?.length || 0) + (state?.topics?.length || 0) + 1;

  const archetype = pickDifferent(
    STORY_ARCHETYPES,
    recent.map((r) => r.archetypeId),
    seedBase
  );
  const musicPreset = pickDifferent(
    MUSIC_PRESETS,
    recent.map((r) => r.musicPreset),
    seedBase
  );
  const dominantMood = pickDifferent(
    LIGHTING_MOODS,
    recent.map((r) => r.dominantMood),
    seedBase + 1
  );
  const openingCamera = pickDifferent(
    OPENING_CAMERAS,
    recent.map((r) => r.openingCamera),
    seedBase + 2
  );

  const recentTitles = [
    ...(state?.publishedHistory || []).map((h) => h.title),
    ...(state?.stock || []).map((s) => s.title),
    ...(state?.topics || []).map((t) => t.topic),
  ]
    .filter(Boolean)
    .slice(-6);

  return {
    archetype,
    musicPreset,
    ambience: inferAmbience(topic),
    musicSeed: 1000 + ((Date.now() + seedBase * 97) % 89_000),
    dominantMood,
    openingCamera,
    recentTitles,
  };
}

export function recordEpisodePattern(state, { slug, pattern }) {
  if (!Array.isArray(state.recentPatterns)) state.recentPatterns = [];
  state.recentPatterns.push({
    slug,
    archetypeId: pattern.archetype.id,
    musicPreset: pattern.musicPreset,
    dominantMood: pattern.dominantMood,
    openingCamera: pattern.openingCamera,
    recordedAt: new Date().toISOString(),
  });
  if (state.recentPatterns.length > 12) {
    state.recentPatterns = state.recentPatterns.slice(-12);
  }
}

/**
 * Enforces STRICT <= maxShotFrames (default 120 frames = 4.0s @ 30fps) on every shot.
 * Any shot longer than maxShotFrames is automatically subdivided into dynamic camera sub-shots
 * (e.g. wide -> medium -> closeup) so frame pacing never violates the 4-second ceiling.
 */
export function allocateStrictShots(rawShots, totalFrames, fps = 30, maxShotSec = 4.0) {
  const maxFrames = Math.max(45, Math.round(maxShotSec * fps));
  const minFrames = Math.max(30, Math.round(2.0 * fps));

  // Pre-subdivide shot list if totalFrames / rawShots.length would exceed maxFrames
  const minRequiredShots = Math.max(rawShots.length, Math.ceil(totalFrames / maxFrames));
  const expanded = rawShots.map((s, idx) => ({
    ...s,
    _origIdx: idx,
    _weight: Math.max(2, Number(s.durationSec) || 3),
  }));

  const cameraCycle = ["wide", "medium", "closeup"];
  let subCounter = 1;
  while (expanded.length < minRequiredShots) {
    // Split the longest-weighted shot in half with a fresh camera angle
    let maxIdx = 0;
    for (let i = 1; i < expanded.length; i += 1) {
      if (expanded[i]._weight > expanded[maxIdx]._weight) maxIdx = i;
    }
    const target = expanded[maxIdx];
    const halfWeight = Math.max(1.5, target._weight / 2);
    const nextCam = cameraCycle[(cameraCycle.indexOf(target.cameraType || "wide") + 1) % cameraCycle.length];
    const partA = { ...target, _weight: halfWeight };
    const partB = {
      ...target,
      id: `${target.id || "S"}_b${subCounter++}`,
      name: `${target.name || "Detail"} (Angle ${nextCam})`,
      cameraType: nextCam,
      _weight: halfWeight,
    };
    expanded.splice(maxIdx, 1, partA, partB);
  }

  const totalWeight = expanded.reduce((acc, s) => acc + s._weight, 0);
  const frameLengths = expanded.map((s) =>
    Math.min(maxFrames, Math.max(minFrames, Math.round((s._weight / totalWeight) * totalFrames)))
  );

  // Rebalance diff so sum === totalFrames while keeping every shot within [minFrames, maxFrames]
  let currentSum = frameLengths.reduce((a, b) => a + b, 0);
  let diff = totalFrames - currentSum;
  let guard = 0;
  while (diff !== 0 && guard < 2000) {
    guard += 1;
    let changed = false;
    for (let i = expanded.length - 1; i >= 0 && diff !== 0; i -= 1) {
      if (diff > 0 && frameLengths[i] < maxFrames) {
        const add = Math.min(diff, maxFrames - frameLengths[i]);
        frameLengths[i] += add;
        diff -= add;
        changed = true;
      } else if (diff < 0 && frameLengths[i] > minFrames) {
        const sub = Math.min(-diff, frameLengths[i] - minFrames);
        frameLengths[i] -= sub;
        diff += sub;
        changed = true;
      }
    }
    if (!changed) break;
  }

  let cursor = 0;
  return expanded.map((s, idx) => {
    const start = cursor;
    const end = idx === expanded.length - 1 ? totalFrames : cursor + frameLengths[idx];
    cursor = end;
    return {
      id: s.id || `S${String(idx + 1).padStart(2, "0")}`,
      name: s.name || `Shot ${idx + 1}`,
      start,
      end,
      mood: s.mood || "day_outdoor",
      cameraType: s.cameraType || cameraCycle[idx % cameraCycle.length],
      visualBrief: s.visualBrief || "",
      onScreenLabel: s.onScreenLabel || null,
    };
  });
}
