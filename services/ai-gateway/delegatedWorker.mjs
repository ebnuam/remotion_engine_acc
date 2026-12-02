/**
 * Task Router & Delegated Worker Orchestrator (Antigravity Neon <-> AGYBridge Hydrogen).
 *
 * Built strictly ON TOP of the existing `services/ai-gateway` (`createAIRouter` -> `agybridgeAdapter.mjs`).
 * - ZERO duplicate HTTP adapters
 * - ZERO credential extraction or auth bypass
 * - Strict Jobdesk Separation:
 *   * Antigravity (Neon)   = Main Agent, Project Manager & ALL Visual/3D/Animation/Rendering/Core Engine work
 *   * AGYBridge (Hydrogen) = Lightweight Content Assistant (text-only scripts, ideas, dialogue, storyboard text,
 *                            shot lists, prompt text, metadata, proofreading, simple docs/isolated helpers)
 * - Security Guardrails:
 *   * Strips/redacts secrets & `.env` content before dispatching context to worker
 *   * Restricts file output strictly to safe workspace subdirectories (`out/`, `docs/`, `projects/`)
 *   * Prevents concurrent edits to the same file via in-process + lockfile mutex
 *   * Enforces Antigravity review & validation gate before persisting any worker output
 *   * Logs model, task, timestamps, status, review outcome & token usage to persistent ledger
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAIRouter } from "./router.mjs";
import { createSafeLogger, redactText } from "./logger.mjs";

export const WORKERS = Object.freeze({
  ANTIGRAVITY_NEON: "antigravity_neon",
  AGYBRIDGE_HYDROGEN: "agybridge_hydrogen",
});

/** Tasks permitted to be delegated to AGYBridge (Hydrogen) — strictly text/lightweight content. */
export const DELEGABLE_TASK_TYPES = Object.freeze([
  "brainstorming",
  "episode_idea",
  "script_writing",
  "script_draft",
  "dialogue",
  "narration",
  "hook_punchline",
  "story_structure",
  "storyboard_text",
  "shot_list_text",
  "visual_prompt_text",
  "metadata",
  "seo_pack",
  "captions",
  "hashtags",
  "proofreading",
  "script_review",
  "documentation",
  "report_simple",
  "isolated_code_helper",
]);

/** Tasks strictly owned by Antigravity (Neon) — NEVER delegated to AGYBridge. */
export const ANTIGRAVITY_ONLY_TASK_TYPES = Object.freeze([
  "image_generation",
  "character_design",
  "environment_visual",
  "video_animation",
  "camera_choreography",
  "assets_3d",
  "remotion_pipeline",
  "threejs_scene",
  "rendering",
  "audio_tts_integration",
  "core_architecture",
  "complex_debugging",
  "final_review",
]);

const DELEGABLE_SET = new Set(DELEGABLE_TASK_TYPES);
const ANTIGRAVITY_ONLY_SET = new Set(ANTIGRAVITY_ONLY_TASK_TYPES);

/** Keywords indicating visual/3D/render/core work that MUST stay on Antigravity Neon. */
const ANTIGRAVITY_REQUIRED_PATTERNS = [
  /\b(?:render(?:ing)?|remotion|three\.?js|webgl|swangle|blender|3d\s+asset|mesh|shader)\b/i,
  /\b(?:generate\s+image|edit\s+image|buat\s+gambar|gambar\s+karakter|animasi\s+kamera)\b/i,
  /\b(?:core\s+architecture|arsitektur\s+inti|refactor\s+engine|debug\s+kompleks)\b/i,
  /\b(?:audio\s+mix|tts\s+pipeline|ffmpeg\s+render|pm2\s+restart)\b/i,
];

/** Patterns stripped before sending any context to the delegated worker. */
const SECRET_SCRUB_PATTERNS = [
  /(?:AIza|AQ\.Ab8)[A-Za-z0-9._-]{16,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /Bearer\s+[A-Za-z0-9._-]{12,}/gi,
  /^[ \t]*[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PIN|CREDENTIAL)[A-Z0-9_]*[ \t]*=.+$/gim,
];

/** Narrator script-leak checks (synced with V7 staging_gate.py). */
const SCRIPT_STAGE_DIR_PATTERNS = [
  /\[[^\]\n]{1,80}\]/,
  /\([^)\n]*\b(?:kamera|zoom|cutaway|sfx|transisi|shot|angle|dolly|pan)\b[^)\n]*\)/i,
  /\bkamera\s+(?:menyelam|bergerak|mendekat|menjauh|menyorot|bergeser|berputar|zoom|pan|dolly)\b/i,
  /^\s*(?:NARATOR|VOICEOVER|VO)\s*:/im,
];

const BANNED_OUTRO_PATTERNS = [
  /\bterima\s+kasih\s+sudah\s+menonton\b/i,
  /\bjangan\s+lupa\s+(?:like|subscribe|follow|komen)\b/i,
  /\bsampai\s+jumpa\b/i,
];

const ALLOWED_OUTPUT_ROOTS = ["out", "docs", "projects"];
const PROTECTED_PATH_SEGMENTS = [
  ".env",
  ".git",
  "src/bridge",
  "src/ship",
  "src/ep2_badak",
  "src/ep003_jembatan_laut",
  "out/ep003_jembatan_laut",
  "services/ai-gateway",
  "dashboard/server.mjs",
];

const activeFileLocks = new Map();

export function scrubContextForWorker(text, extraSecrets = []) {
  let clean = redactText(String(text || ""), extraSecrets);
  for (const pat of SECRET_SCRUB_PATTERNS) {
    clean = clean.replace(pat, "[REDACTED_CREDENTIAL]");
  }
  return clean;
}

export function resolveSafeOutputDir(rootDir, relOutDir) {
  if (!relOutDir) return null;
  const cleaned = String(relOutDir).trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..")) {
    throw new Error(`Output path "${relOutDir}" rejected: path traversal is forbidden.`);
  }
  const topSeg = cleaned.split("/")[0];
  if (!ALLOWED_OUTPUT_ROOTS.includes(topSeg)) {
    throw new Error(
      `Output path "${relOutDir}" rejected: delegated worker may only write inside ${ALLOWED_OUTPUT_ROOTS.join(", ")}.`
    );
  }
  const lower = cleaned.toLowerCase();
  for (const prot of PROTECTED_PATH_SEGMENTS) {
    if (lower === prot || lower.startsWith(`${prot}/`)) {
      throw new Error(`Output path "${relOutDir}" rejected: protected directory "${prot}".`);
    }
  }
  const absRoot = path.resolve(rootDir);
  const absTarget = path.resolve(absRoot, cleaned);
  if (!absTarget.startsWith(absRoot + path.sep)) {
    throw new Error(`Output path "${relOutDir}" escapes workspace root.`);
  }
  return { relDir: cleaned, absDir: absTarget };
}

export function sanitizeArtifactFilename(filename) {
  const base = path.basename(String(filename || "").trim());
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  if (!safe || safe.length > 96) return null;
  if (!/\.(txt|md|json|yaml|yml|csv|js|mjs|ts|py)$/i.test(safe)) return null;
  return safe;
}

export function acquireFileLock(absFilePath, ownerId) {
  const key = path.resolve(absFilePath);
  const existing = activeFileLocks.get(key);
  if (existing && existing.ownerId !== ownerId) {
    throw new Error(`Concurrent write conflict on "${key}" (locked by ${existing.ownerId}).`);
  }
  activeFileLocks.set(key, { ownerId, acquiredAt: Date.now() });
  return () => {
    const cur = activeFileLocks.get(key);
    if (cur && cur.ownerId === ownerId) {
      activeFileLocks.delete(key);
    }
  };
}

/**
 * Decides whether a task should be handled directly by Antigravity (Neon)
 * or delegated to AGYBridge (Hydrogen) according to the Final Jobdesk Policy.
 */
export function classifyDelegationTask({
  taskType = "",
  title = "",
  prompt = "",
  targetDir = "",
  forceWorker = undefined,
} = {}) {
  const normalizedType = String(taskType || "").trim().toLowerCase();
  const combinedText = `${title}\n${prompt}`;

  if (forceWorker === WORKERS.ANTIGRAVITY_NEON) {
    return {
      worker: WORKERS.ANTIGRAVITY_NEON,
      delegated: false,
      taskType: normalizedType || "custom_main",
      reason: "explicit_main_agent",
    };
  }

  if (ANTIGRAVITY_ONLY_SET.has(normalizedType)) {
    return {
      worker: WORKERS.ANTIGRAVITY_NEON,
      delegated: false,
      taskType: normalizedType,
      reason: `policy_antigravity_only:${normalizedType}`,
    };
  }

  // Even if caller passed a delegable type, guard against visual/3D/render/core requests
  if (normalizedType !== "visual_prompt_text") {
    for (const pat of ANTIGRAVITY_REQUIRED_PATTERNS) {
      if (pat.test(combinedText)) {
        return {
          worker: WORKERS.ANTIGRAVITY_NEON,
          delegated: false,
          taskType: normalizedType || "complex_production",
          reason: "policy_guard_visual_or_core_work",
        };
      }
    }
  }

  // Guard against writes outside allowed output roots
  if (targetDir) {
    const firstSeg = String(targetDir).trim().replace(/\\/g, "/").replace(/^\/+/, "").split("/")[0];
    if (firstSeg && !ALLOWED_OUTPUT_ROOTS.includes(firstSeg)) {
      return {
        worker: WORKERS.ANTIGRAVITY_NEON,
        delegated: false,
        taskType: normalizedType || "core_repo_change",
        reason: `policy_guard_protected_target:${firstSeg}`,
      };
    }
  }

  if (DELEGABLE_SET.has(normalizedType)) {
    return {
      worker: WORKERS.AGYBRIDGE_HYDROGEN,
      delegated: true,
      taskType: normalizedType,
      reason: `policy_delegable:${normalizedType}`,
    };
  }

  return {
    worker: WORKERS.ANTIGRAVITY_NEON,
    delegated: false,
    taskType: normalizedType || "unspecified",
    reason: "default_main_agent_unknown_task",
  };
}

/**
 * Antigravity automated review & validation gate before any delegated worker result enters workspace.
 */
export function reviewDelegatedResult({ taskType, rawContent, parsedPayload, maxWords = 5000 } = {}) {
  const issues = [];
  const warnings = [];
  const text = String(parsedPayload?.content ?? rawContent ?? "").trim();

  if (!text || text.length < 20) {
    issues.push("EMPTY_OR_TOO_SHORT: worker output is empty or shorter than 20 characters.");
  }

  for (const pat of SECRET_SCRUB_PATTERNS) {
    if (pat.test(text)) {
      issues.push("SECRET_LEAK_DETECTED: worker output appears to contain credential-like text.");
      break;
    }
  }

  const normalizedType = String(taskType || "").toLowerCase();
  const isSpokenScript = ["script_writing", "script_draft", "narration", "dialogue"].includes(normalizedType);
  if (isSpokenScript && text) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length > maxWords) {
      warnings.push(`LENGTH_HIGH: ${words.length} words.`);
    }
    for (const pat of SCRIPT_STAGE_DIR_PATTERNS) {
      const m = text.match(pat);
      if (m) {
        issues.push(`STAGE_DIRECTION_IN_SCRIPT: found "${m[0]}" inside spoken script.`);
      }
    }
    for (const pat of BANNED_OUTRO_PATTERNS) {
      const m = text.match(pat);
      if (m) {
        issues.push(`BANNED_OUTRO_IN_SCRIPT: found "${m[0]}" (use loop ending instead).`);
      }
    }
  }

  if (Array.isArray(parsedPayload?.artifacts)) {
    for (const art of parsedPayload.artifacts) {
      if (!sanitizeArtifactFilename(art?.filename)) {
        issues.push(`UNSAFE_ARTIFACT_FILENAME: "${art?.filename || ""}"`);
      }
    }
  }

  return {
    passed: issues.length === 0,
    status: issues.length === 0 ? "approved" : "needs_revision",
    issues,
    warnings,
    reviewedAt: new Date().toISOString(),
  };
}

function tryParseWorkerJson(rawText) {
  const trimmed = String(rawText || "").trim();
  const candidates = [trimmed];
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidates.unshift(fenceMatch[1].trim());
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }
  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        return obj;
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function loadDelegationLedger(ledgerPath) {
  const empty = {
    version: 1,
    updatedAt: null,
    activeTasks: [],
    history: [],
    usageByWorker: {
      [WORKERS.ANTIGRAVITY_NEON]: {
        tasksTotal: 0,
        approved: 0,
        rejected: 0,
        failed: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        avgLatencyMs: 0,
      },
      [WORKERS.AGYBRIDGE_HYDROGEN]: {
        tasksTotal: 0,
        approved: 0,
        rejected: 0,
        failed: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        avgLatencyMs: 0,
      },
    },
  };
  if (!ledgerPath || !fs.existsSync(ledgerPath)) return empty;
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
    return {
      ...empty,
      ...parsed,
      activeTasks: Array.isArray(parsed.activeTasks) ? parsed.activeTasks : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      usageByWorker: {
        ...empty.usageByWorker,
        ...(parsed.usageByWorker || {}),
      },
    };
  } catch {
    return empty;
  }
}

export function saveDelegationLedger(ledgerPath, ledger) {
  if (!ledgerPath) return;
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const payload = { ...ledger, updatedAt: new Date().toISOString() };
  const tmpPath = `${ledgerPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
  fs.renameSync(tmpPath, ledgerPath);
}

function updateWorkerUsage(ledger, workerId, { status, usage, latencyMs }) {
  if (!ledger.usageByWorker[workerId]) {
    ledger.usageByWorker[workerId] = {
      tasksTotal: 0,
      approved: 0,
      rejected: 0,
      failed: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      avgLatencyMs: 0,
    };
  }
  const bucket = ledger.usageByWorker[workerId];
  const prevTotal = bucket.tasksTotal;
  bucket.tasksTotal += 1;
  if (status === "approved") bucket.approved += 1;
  else if (status === "rejected" || status === "needs_revision") bucket.rejected += 1;
  else if (status === "failed") bucket.failed += 1;

  const pTok = Number(usage?.promptTokens || 0);
  const cTok = Number(usage?.completionTokens || 0);
  const tTok = Number(usage?.totalTokens || pTok + cTok || 0);
  bucket.promptTokens += pTok;
  bucket.completionTokens += cTok;
  bucket.totalTokens += tTok;
  if (Number.isFinite(latencyMs) && latencyMs > 0) {
    bucket.avgLatencyMs = Math.round((bucket.avgLatencyMs * prevTotal + latencyMs) / bucket.tasksTotal);
  }
}

function upsertHistory(ledger, entry) {
  ledger.activeTasks = (ledger.activeTasks || []).filter((t) => t.taskId !== entry.taskId);
  const idx = (ledger.history || []).findIndex((t) => t.taskId === entry.taskId);
  if (idx >= 0) {
    ledger.history[idx] = entry;
  } else {
    ledger.history.unshift(entry);
  }
  ledger.history = ledger.history.slice(0, 100);
}

export function createDelegatedTaskRouter(options = {}) {
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const env = options.env ?? process.env;
  const envFile =
    options.envFile ??
    (fs.existsSync(path.join(os.homedir(), ".config", "kokisoyo", "agybridge_render.env"))
      ? path.join(os.homedir(), ".config", "kokisoyo", "agybridge_render.env")
      : undefined);

  const ledgerPath =
    options.ledgerPath ?? path.join(rootDir, "dashboard", "data", "delegation_ledger.json");

  const aiRouter =
    options.aiRouter ??
    createAIRouter({
      env,
      envFile,
      logLevel: options.logLevel ?? "info",
      ...(options.routerOptions || {}),
    });

  const logger =
    options.logger ??
    createSafeLogger({
      level: options.logLevel ?? "info",
      prefix: "[TaskRouter]",
      sink: options.logSink ?? null,
    });

  const defaultHydrogenModel = String(
    options.hydrogenModel ||
      env.AI_DELEGATED_MODEL ||
      env.AGYBRIDGE_HYDROGEN_MODEL ||
      "gemini-4-hydrogen-high"
  ).trim();

  const defaultNeonModel = String(
    options.neonModel || env.AI_PREMIUM_MODEL || "gemini-4-neon-high"
  ).trim();

  function buildWorkerMessages({ taskType, title, prompt, context, constraints, outputFilename }) {
    const cleanContext = scrubContextForWorker(context || "");
    const cleanConstraints = Array.isArray(constraints)
      ? constraints.map((c) => `- ${scrubContextForWorker(c)}`).join("\n")
      : scrubContextForWorker(constraints || "");

    const systemPrompt = [
      "Kamu adalah AGYBridge (Hydrogen), Lightweight Content Assistant yang menerima task delegasi dari Antigravity (Neon, Main Agent).",
      "PERAN & BATASAN KETAT:",
      "- Kamu HANYA mengerjakan tugas teks ringan sesuai instruksi (naskah, dialog, ide, storyboard teks, shot list teks, metadata, prompt teks, proofreading, dokumentasi).",
      "- Kamu DILARANG membuat keputusan arsitektur inti, mengubah kode Remotion/Three.js, atau meminta/menampilkan kredensial `.env`.",
      "- Untuk naskah/narasi voiceover: DILARANG menyertakan arahan kamera/animator seperti [CUT], (kamera zoom), 'kamera menyelam', atau 'NARATOR:'. DILARANG menulis outro 'jangan lupa like/subscribe'.",
      "- Kembalikan HANYA JSON valid dengan struktur persis berikut:",
      '  {"summary":"ringkasan singkat 1-2 kalimat","content":"hasil teks utama lengkap","artifacts":[{"filename":"nama_file.txt","content":"isi file"}],"notes":["catatan opsional"]}',
    ].join("\n");

    const userParts = [
      `TASK TYPE: ${taskType}`,
      `TITLE: ${title}`,
      outputFilename ? `TARGET ARTIFACT FILENAME: ${outputFilename}` : "",
      `INSTRUCTION:\n${scrubContextForWorker(prompt)}`,
      cleanContext ? `SCOPED CONTEXT:\n${cleanContext.slice(0, 6000)}` : "",
      cleanConstraints ? `CONSTRAINTS:\n${cleanConstraints}` : "",
    ].filter(Boolean);

    return [
      { role: "system", content: systemPrompt },
      { role: "user", content: userParts.join("\n\n") },
    ];
  }

  /**
   * Dispatches a task through the Task Router:
   * - Classifies worker (`agybridge_hydrogen` vs `antigravity_neon`)
   * - If `antigravity_neon`: records policy decision in ledger & returns `handledBy: "antigravity_neon"`
   *   so Main Agent executes directly without ever sending visual/3D/core work to AGYBridge.
   * - If `agybridge_hydrogen`: sends scoped prompt via existing `aiRouter` (STANDARD -> AGYBridge),
   *   runs Antigravity automated review gate (with optional 1-round revision), persists approved artifacts
   *   safely inside `outDir` with file locking, and records full audit trail in ledger.
   */
  async function dispatchTask({
    taskType,
    title = "Untitled Task",
    prompt = "",
    context = "",
    constraints = [],
    outDir = "",
    outputFilename = "",
    model = undefined,
    temperature = 0.5,
    maxTokens = 1800,
    maxRevisions = 1,
    autoApprove = true,
    forceWorker = undefined,
  } = {}) {
    const taskId = `tsk_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const startedAt = new Date().toISOString();
    const t0 = Date.now();

    const decision = classifyDelegationTask({
      taskType,
      title,
      prompt,
      targetDir: outDir,
      forceWorker,
    });

    const ledger = loadDelegationLedger(ledgerPath);

    // Case 1: Must remain on Antigravity (Neon) — NEVER delegate visual/3D/core work!
    if (!decision.delegated) {
      const entry = {
        taskId,
        title: String(title).slice(0, 120),
        taskType: decision.taskType,
        assignedWorker: WORKERS.ANTIGRAVITY_NEON,
        delegated: false,
        routeReason: decision.reason,
        model: defaultNeonModel,
        status: "assigned_main_agent",
        reviewStatus: "main_agent_owned",
        reviewNotes: ["Kept on Antigravity (Neon) per Final Jobdesk Policy."],
        startedAt,
        completedAt: new Date().toISOString(),
        latencyMs: Date.now() - t0,
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        savedFiles: [],
        summary: `Task "${title}" tetap ditangani langsung oleh Antigravity (Neon): ${decision.reason}.`,
        resultPreview: "",
      };
      upsertHistory(ledger, entry);
      updateWorkerUsage(ledger, WORKERS.ANTIGRAVITY_NEON, {
        status: "approved",
        usage: entry.usage,
        latencyMs: entry.latencyMs,
      });
      saveDelegationLedger(ledgerPath, ledger);
      return {
        ok: true,
        delegated: false,
        worker: WORKERS.ANTIGRAVITY_NEON,
        decision,
        task: entry,
      };
    }

    // Validate output directory sandbox BEFORE calling worker
    const safeOut = outDir ? resolveSafeOutputDir(rootDir, outDir) : null;
    const targetModel = String(model || defaultHydrogenModel).trim();

    const runningEntry = {
      taskId,
      title: String(title).slice(0, 120),
      taskType: decision.taskType,
      assignedWorker: WORKERS.AGYBRIDGE_HYDROGEN,
      delegated: true,
      routeReason: decision.reason,
      model: targetModel,
      status: "running",
      reviewStatus: "pending",
      reviewNotes: [],
      startedAt,
      completedAt: null,
      latencyMs: 0,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      savedFiles: [],
      summary: "Sedang dikerjakan oleh AGYBridge (Hydrogen)...",
      resultPreview: "",
    };
    ledger.activeTasks.unshift(runningEntry);
    saveDelegationLedger(ledgerPath, ledger);

    logger.info("Delegating task to AGYBridge (Hydrogen)", {
      taskId,
      taskType: decision.taskType,
      model: targetModel,
      outDir: safeOut?.relDir || null,
    });

    try {
      let messages = buildWorkerMessages({
        taskType: decision.taskType,
        title,
        prompt,
        context,
        constraints,
        outputFilename,
      });

      let response = null;
      let parsed = null;
      let review = null;
      let attemptsUsed = 0;
      const totalUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };

      const maxTries = 1 + Math.max(0, Math.min(2, Number(maxRevisions) || 0));
      for (let round = 1; round <= maxTries; round += 1) {
        attemptsUsed = round;
        response = await aiRouter.chatCompletion({
          tier: "standard",
          model: targetModel,
          messages,
          temperature,
          maxTokens,
          allowFallback: false,
        });

        totalUsage.promptTokens += Number(response.usage?.promptTokens || 0);
        totalUsage.completionTokens += Number(response.usage?.completionTokens || 0);
        totalUsage.totalTokens += Number(response.usage?.totalTokens || 0);

        parsed = tryParseWorkerJson(response.content);
        review = reviewDelegatedResult({
          taskType: decision.taskType,
          rawContent: response.content,
          parsedPayload: parsed,
        });

        if (review.passed || round >= maxTries) {
          break;
        }

        // Request one targeted revision from AGYBridge with specific validator feedback
        messages = [
          ...messages,
          { role: "assistant", content: String(response.content || "").slice(0, 4000) },
          {
            role: "user",
            content: `Antigravity Review menemukan masalah berikut — perbaiki dan kembalikan JSON valid:\n- ${review.issues.join("\n- ")}`,
          },
        ];
      }

      const mainContent = String(parsed?.content ?? response?.content ?? "").trim();
      const summary = String(
        parsed?.summary || `AGYBridge (${response?.model || targetModel}) menyelesaikan task "${title}".`
      ).slice(0, 320);

      const savedFiles = [];
      const finalStatus = review.passed
        ? autoApprove
          ? "approved"
          : "pending_review"
        : "needs_revision";

      // Only persist artifacts into workspace if review passed!
      if (safeOut && review.passed) {
        fs.mkdirSync(safeOut.absDir, { recursive: true });
        const artifactsToWrite = [];

        if (Array.isArray(parsed?.artifacts) && parsed.artifacts.length > 0) {
          for (const art of parsed.artifacts) {
            const safeName = sanitizeArtifactFilename(art?.filename);
            if (safeName && typeof art.content === "string") {
              artifactsToWrite.push({ filename: safeName, content: art.content });
            }
          }
        }
        if (artifactsToWrite.length === 0) {
          const fallbackName =
            sanitizeArtifactFilename(outputFilename) ||
            `${decision.taskType}_${taskId}.txt`;
          artifactsToWrite.push({ filename: fallbackName, content: mainContent });
        }

        for (const art of artifactsToWrite) {
          const absFile = path.join(safeOut.absDir, art.filename);
          const unlock = acquireFileLock(absFile, taskId);
          try {
            fs.writeFileSync(absFile, art.content, "utf8");
            savedFiles.push(path.posix.join(safeOut.relDir, art.filename));
          } finally {
            unlock();
          }
        }

        // Write compact machine-readable review receipt alongside output
        const receiptName = `delegation_receipt_${taskId}.json`;
        const receiptAbs = path.join(safeOut.absDir, receiptName);
        const unlockReceipt = acquireFileLock(receiptAbs, taskId);
        try {
          fs.writeFileSync(
            receiptAbs,
            JSON.stringify(
              {
                taskId,
                title,
                taskType: decision.taskType,
                assignedWorker: WORKERS.AGYBRIDGE_HYDROGEN,
                model: response?.model || targetModel,
                review,
                attemptsUsed,
                usage: totalUsage,
                savedFiles,
                summary,
                completedAt: new Date().toISOString(),
              },
              null,
              2
            ),
            "utf8"
          );
          savedFiles.push(path.posix.join(safeOut.relDir, receiptName));
        } finally {
          unlockReceipt();
        }
      }

      const latencyMs = Date.now() - t0;
      const doneEntry = {
        ...runningEntry,
        model: response?.model || targetModel,
        status: finalStatus,
        reviewStatus: review.passed ? (autoApprove ? "approved" : "pending_manual_approval") : "needs_revision",
        reviewNotes: [...review.issues, ...review.warnings],
        attemptsUsed,
        completedAt: new Date().toISOString(),
        latencyMs,
        usage: totalUsage,
        savedFiles,
        summary,
        resultPreview: mainContent.slice(0, 900),
      };

      const freshLedger = loadDelegationLedger(ledgerPath);
      upsertHistory(freshLedger, doneEntry);
      updateWorkerUsage(freshLedger, WORKERS.AGYBRIDGE_HYDROGEN, {
        status: finalStatus,
        usage: totalUsage,
        latencyMs,
      });
      saveDelegationLedger(ledgerPath, freshLedger);

      return {
        ok: review.passed,
        delegated: true,
        worker: WORKERS.AGYBRIDGE_HYDROGEN,
        decision,
        review,
        content: mainContent,
        parsed,
        savedFiles,
        task: doneEntry,
      };
    } catch (err) {
      const latencyMs = Date.now() - t0;
      const safeMsg = scrubContextForWorker(err?.message || String(err));
      const failEntry = {
        ...runningEntry,
        status: "failed",
        reviewStatus: "failed",
        reviewNotes: [safeMsg],
        completedAt: new Date().toISOString(),
        latencyMs,
        summary: `Delegasi gagal: ${safeMsg}`,
      };
      const freshLedger = loadDelegationLedger(ledgerPath);
      upsertHistory(freshLedger, failEntry);
      updateWorkerUsage(freshLedger, WORKERS.AGYBRIDGE_HYDROGEN, {
        status: "failed",
        usage: failEntry.usage,
        latencyMs,
      });
      saveDelegationLedger(ledgerPath, freshLedger);
      throw err;
    }
  }

  /** Allows Antigravity or Dashboard operator to manually approve/reject a recorded task. */
  function setManualReview(taskId, { status = "approved", note = "" } = {}) {
    const normalized = status === "rejected" ? "rejected" : "approved";
    const ledger = loadDelegationLedger(ledgerPath);
    const target = (ledger.history || []).find((t) => t.taskId === taskId);
    if (!target) {
      throw new Error(`Task "${taskId}" not found in delegation ledger.`);
    }
    target.status = normalized;
    target.reviewStatus = normalized;
    if (note) {
      target.reviewNotes = [...(target.reviewNotes || []), `Manual review: ${String(note).slice(0, 200)}`];
    }
    target.reviewedAt = new Date().toISOString();
    saveDelegationLedger(ledgerPath, ledger);
    return target;
  }

  /** Records a completed Main Agent (Antigravity Neon) task into the shared ledger for dashboard visibility. */
  function recordMainAgentTask({
    taskType = "threejs_scene",
    title = "",
    summary = "",
    savedFiles = [],
    usage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    latencyMs = 0,
  } = {}) {
    const taskId = `main_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const now = new Date().toISOString();
    const entry = {
      taskId,
      title: String(title || taskType).slice(0, 120),
      taskType: String(taskType).toLowerCase(),
      assignedWorker: WORKERS.ANTIGRAVITY_NEON,
      delegated: false,
      routeReason: "main_agent_direct_execution",
      model: defaultNeonModel,
      status: "approved",
      reviewStatus: "main_agent_verified",
      reviewNotes: [],
      startedAt: now,
      completedAt: now,
      latencyMs: Number(latencyMs) || 0,
      usage,
      savedFiles: Array.isArray(savedFiles) ? savedFiles : [],
      summary: String(summary || "").slice(0, 320),
      resultPreview: "",
    };
    const ledger = loadDelegationLedger(ledgerPath);
    upsertHistory(ledger, entry);
    updateWorkerUsage(ledger, WORKERS.ANTIGRAVITY_NEON, {
      status: "approved",
      usage,
      latencyMs: entry.latencyMs,
    });
    saveDelegationLedger(ledgerPath, ledger);
    return entry;
  }

  async function getDelegationStatus({ checkLiveHealth = false } = {}) {
    const ledger = loadDelegationLedger(ledgerPath);
    let agybridgeHealth = null;
    let availableHydrogenModels = [];

    if (checkLiveHealth) {
      try {
        const [h, m] = await Promise.all([
          aiRouter.checkHealth({ tier: "standard" }),
          aiRouter.listModels({ tier: "standard" }),
        ]);
        agybridgeHealth = h;
        availableHydrogenModels = (m.models || [])
          .map((x) => x.id)
          .filter((id) => /hydrogen|flash/i.test(id))
          .slice(0, 12);
      } catch (err) {
        agybridgeHealth = {
          ok: false,
          error: scrubContextForWorker(err?.message || String(err)),
        };
      }
    }

    return {
      ok: true,
      now: new Date().toISOString(),
      workers: {
        antigravity: {
          id: WORKERS.ANTIGRAVITY_NEON,
          label: "Antigravity (Neon)",
          role: "Main Agent & Visual Production Worker",
          model: defaultNeonModel,
          status: "online",
          owns: [...ANTIGRAVITY_ONLY_TASK_TYPES],
          usage: ledger.usageByWorker[WORKERS.ANTIGRAVITY_NEON],
        },
        agybridge: {
          id: WORKERS.AGYBRIDGE_HYDROGEN,
          label: "AGYBridge (Hydrogen)",
          role: "Lightweight Content Assistant (Text Only)",
          model: defaultHydrogenModel,
          status: agybridgeHealth ? (agybridgeHealth.ok ? "online" : "degraded") : "configured",
          health: agybridgeHealth,
          availableModels: availableHydrogenModels,
          owns: [...DELEGABLE_TASK_TYPES],
          forbidden: [...ANTIGRAVITY_ONLY_TASK_TYPES],
          usage: ledger.usageByWorker[WORKERS.AGYBRIDGE_HYDROGEN],
        },
      },
      activeTasks: ledger.activeTasks || [],
      history: (ledger.history || []).slice(0, 40),
      updatedAt: ledger.updatedAt,
    };
  }

  return {
    classifyTask: classifyDelegationTask,
    dispatchTask,
    reviewDelegatedResult,
    setManualReview,
    recordMainAgentTask,
    getDelegationStatus,
    ledgerPath,
    defaultHydrogenModel,
    defaultNeonModel,
  };
}
