/**
 * Fail-Closed Multimodal Vision QA Gate for Kok Iso Yo? (`visionQaGate.mjs`).
 *
 * Inspects `out/<slug>/grid_check_1.jpg` via AGYBridge multimodal vision BEFORE
 * committing 1-2 hours of CPU to 1080p rendering or allowing any episode into stock:
 * - Detects mesh clipping (e.g. person intersecting table/truss), floating objects,
 *   camera wall-obstruction (>30% frame blocked), cropped hero/sign/monitor text,
 *   overly dark/murky shots, and flat Roblox-like visual defects.
 * - Fails closed if `score < minScore` (default 7.5) or any `severity === "critical"` defect exists.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadEnvFile } from "../ai-gateway/index.mjs";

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

export async function runVisionQaGate({
  gridCheckPath,
  slug = "episode",
  topic = "",
  minScore = 7.5,
  env = process.env,
  envFile = undefined,
  fetchImpl = globalThis.fetch,
}) {
  if (!gridCheckPath || !fs.existsSync(gridCheckPath)) {
    return {
      passed: false,
      score: 0,
      criticalCount: 1,
      defects: [
        {
          frame: "grid_check_1.jpg",
          severity: "critical",
          category: "missing_grid",
          detail: `Proof contact sheet not found: ${gridCheckPath}`,
          fixInstruction: "Render 12 proof stills including frame 0 and stitch out/<slug>/grid_check_1.jpg.",
        },
      ],
      summary: "Missing grid_check_1.jpg",
    };
  }

  const resolvedEnvFile =
    envFile ??
    env.AI_GATEWAY_ENV_FILE ??
    env.AGYBRIDGE_ENV_FILE ??
    path.join(os.homedir(), ".config", "kokisoyo", "agybridge_render.env");
  const mergedEnv = {
    ...(resolvedEnvFile ? loadEnvFile(resolvedEnvFile) : {}),
    ...env,
  };
  const baseUrl = String(mergedEnv.AGYBRIDGE_RENDER_URL || "").replace(/\/+$/, "");
  const apiKey = String(mergedEnv.AGYBRIDGE_RENDER_API_KEY || "").trim();
  if (!baseUrl || !apiKey) {
    throw new Error("Vision QA Gate requires AGYBRIDGE_RENDER_URL and AGYBRIDGE_RENDER_API_KEY.");
  }

  const imgB64 = fs.readFileSync(gridCheckPath).toString("base64");
  const prompt = [
    `You are a ruthless Senior 3D Animation QA Director auditing a 12-frame 9:16 contact sheet for episode "${slug}" ("${topic}").`,
    "Inspect EVERY SINGLE TILE carefully. Flag ALL real visual bugs and defects:",
    "1. `clipping`: Person, limb, vehicle, or prop intersecting/clipping through a table, floor, railing, wall, or machine.",
    "2. `floating`: Person, table, platform, car, or prop floating in mid-air without grounded support.",
    "3. `wall_blocked`: Camera blocked >30% by a flat wall, pillar, door, or foreground slab obscuring the subject.",
    "4. `cropped_text_or_subject`: Any 3D sign, monitor display text, or hero character awkwardly cut off at frame edges (e.g. partial word like 'TRIUM' or cut-off monitor text).",
    "5. `dark_or_empty_void`: Blank white/black Frame 0, overly dark murky frame, or interior room leaking empty void sky.",
    "6. `quality_below_bar`: Severe flat unshaded toy/Roblox defect that breaks cinematic realism.",
    "",
    "Scoring policy:",
    "- Any concrete `clipping`, `floating`, `wall_blocked`, `cropped_text_or_subject`, or `dark_or_empty_void` MUST be marked `severity: \"critical\"`, `passed: false`, and `score <= 6.5`.",
    "- Only return `passed: true` and `score >= 7.5` when ALL 12 tiles are clean, well-framed, properly grounded, readable, and cinematic.",
    "",
    "Return ONLY valid JSON matching:",
    '{"passed":false,"score":5.5,"summary":"1-sentence summary","defects":[{"frame":"frame_440","severity":"critical","category":"clipping","detail":"exact visible issue","fixInstruction":"specific 3D world.ts coordinate/camera/scale fix"}]}',
  ].join("\n");

  const models = [
    mergedEnv.AI_VISION_QA_MODEL || "gemini-2.5-flash",
    "gemini-3-flash",
  ];

  let parsed = null;
  let usedModel = null;
  let lastErr = null;

  for (const model of models) {
    try {
      const resp = await fetchImpl(`${baseUrl}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: `data:image/jpeg;base64,${imgB64}` } },
              ],
            },
          ],
        }),
      });
      if (!resp.ok) {
        lastErr = `HTTP ${resp.status}`;
        continue;
      }
      const data = await resp.json();
      const content = data?.choices?.[0]?.message?.content || "";
      const obj = extractJsonObject(content);
      if (obj && typeof obj.score !== "undefined") {
        parsed = obj;
        usedModel = model;
        break;
      }
      lastErr = `Non-JSON Vision QA output from ${model}`;
    } catch (err) {
      lastErr = err?.message || String(err);
    }
  }

  if (!parsed) {
    throw new Error(`Vision QA Gate failed to get valid evaluation (${lastErr || "unknown error"})`);
  }

  const defects = Array.isArray(parsed.defects) ? parsed.defects : [];
  const criticalDefects = defects.filter(
    (d) => String(d?.severity || "").toLowerCase() === "critical"
  );
  const score = Number(parsed.score) || 0;
  const finalPassed = Boolean(parsed.passed) && score >= minScore && criticalDefects.length === 0;

  const report = {
    passed: finalPassed,
    modelPassed: Boolean(parsed.passed),
    score,
    minScore,
    criticalCount: criticalDefects.length,
    defects,
    summary: String(parsed.summary || "").trim(),
    model: usedModel,
    gridCheckPath,
    evaluatedAt: new Date().toISOString(),
  };

  try {
    const outReport = path.join(path.dirname(gridCheckPath), "vision_qa_report.json");
    fs.writeFileSync(outReport, JSON.stringify(report, null, 2), "utf8");
  } catch {
    // Ignore report save error
  }

  return report;
}

export function buildVisionRepairPrompt({
  rootDir,
  slug,
  compositionId,
  qaReport,
  round,
}) {
  const srcDir = `src/${slug}`;
  const outDir = `out/${slug}`;
  const defectLines = (qaReport.defects || []).map(
    (d, i) =>
      `${i + 1}. [${d.severity || "critical"} | ${d.frame || "shot"} | ${d.category || "defect"}] ${d.detail} -> FIX: ${d.fixInstruction || "Perbaiki posisi/kamera/skala di world.ts"}`
  );
  return [
    `PERBAIKAN QA VISUAL WAJIB (Repair Round ${round}) di ${rootDir} tanpa bertanya ke user:`,
    `Episode "${slug}" (${compositionId}) DITOLAK oleh Automated Vision QA Gate (Score: ${qaReport.score}/10, Critical: ${qaReport.criticalCount}).`,
    "",
    "DAFTAR DEFECT YANG WAJIB DIPERBAIKI 100% SEKARANG:",
    ...defectLines,
    "",
    "LANGKAH PERBAIKAN CEPAT:",
    `1. Edit \`${srcDir}/world.ts\` (dan \`${srcDir}/${compositionId}.tsx\` bila perlu: pastikan \`cinematicPost={true}\`, \`dofStrength={0.14}\`, \`gradePreset\` sesuai mood, gerak kamera parallax halus di \`frameHeroSafe9x16\`).`,
    "2. Perbaiki SEMUA defect di atas (nol clipping/menembus meja/truss, nol objek/meja/orang melayang, nol teks rambu/monitor kepotong pinggir, nol kamera tertutup dinding).",
    "3. Jalankan `npx tsc --noEmit` (wajib 0 error).",
    `4. Render ulang proof stills ke \`${outDir}/proof_stills/\` pakai \`node scripts/kokisoyo-qa/bridge-stills.mjs --entry ${srcDir}/index.ts --comp ${compositionId} ... --gl swangle\` dan gabung ulang ke \`${outDir}/grid_check_1.jpg\`.`,
    `5. BACA \`${outDir}/grid_check_1.jpg\` untuk memastikan 100% defect di atas sudah HILANG, lalu jalankan \`python3 -B scripts/generate_uniform_thumbnails.py --job-dir ${outDir}\`.`,
    "6. STOP DI SINI (JANGAN jalankan full 1080p render).",
  ].join("\n");
}
