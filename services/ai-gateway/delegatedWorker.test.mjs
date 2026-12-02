import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  WORKERS,
  acquireFileLock,
  classifyDelegationTask,
  createDelegatedTaskRouter,
  loadDelegationLedger,
  resolveSafeOutputDir,
  reviewDelegatedResult,
  scrubContextForWorker,
} from "./delegatedWorker.mjs";

test("classifyDelegationTask enforces Final Jobdesk Policy strictly", () => {
  // Delegable lightweight text tasks -> AGYBridge Hydrogen
  assert.equal(
    classifyDelegationTask({ taskType: "script_writing", title: "Naskah Rel Kereta", prompt: "Tulis 110 kata" }).worker,
    WORKERS.AGYBRIDGE_HYDROGEN
  );
  assert.equal(
    classifyDelegationTask({ taskType: "visual_prompt_text", title: "Prompt gambar jembatan", prompt: "Buat prompt teks untuk adegan jembatan 3D" }).worker,
    WORKERS.AGYBRIDGE_HYDROGEN
  );
  assert.equal(
    classifyDelegationTask({ taskType: "metadata", title: "Judul & deskripsi", prompt: "Buat SEO YouTube" }).worker,
    WORKERS.AGYBRIDGE_HYDROGEN
  );

  // Visual / 3D / Rendering / Core tasks -> Antigravity Neon ONLY
  for (const t of ["image_generation", "threejs_scene", "remotion_pipeline", "rendering", "core_architecture", "audio_tts_integration"]) {
    const d = classifyDelegationTask({ taskType: t, title: "Produksi", prompt: "Kerjakan" });
    assert.equal(d.worker, WORKERS.ANTIGRAVITY_NEON, `Expected ${t} to stay on Antigravity Neon`);
    assert.equal(d.delegated, false);
  }

  // Heuristic guard blocks visual/3D/render prompt even if caller labels it script_writing
  const guarded = classifyDelegationTask({
    taskType: "script_writing",
    title: "Refactor Three.js camera",
    prompt: "Ubah shader WebGL dan jalankan remotion rendering",
  });
  assert.equal(guarded.worker, WORKERS.ANTIGRAVITY_NEON);
  assert.equal(guarded.delegated, false);

  // Protected target dir stays on Antigravity Neon
  const protectedTarget = classifyDelegationTask({
    taskType: "documentation",
    title: "Edit core",
    prompt: "Update file",
    targetDir: "services/ai-gateway",
  });
  assert.equal(protectedTarget.worker, WORKERS.ANTIGRAVITY_NEON);
});

test("scrubContextForWorker strips API keys, bearer tokens, and .env secrets", () => {
  const dirty = [
    "GEMINI_API_KEY=AQ.Ab8RN6SuperSecretKeyValue1234567890",
    "Authorization: Bearer tok_supersecret_9988776655",
    "Other: AIzaSyD1234567890abcdefghijkLMNOPQ",
    "Safe context line: Jembatan layang balanced cantilever.",
  ].join("\n");
  const clean = scrubContextForWorker(dirty);
  assert.ok(!clean.includes("AQ.Ab8RN6"));
  assert.ok(!clean.includes("tok_supersecret"));
  assert.ok(!clean.includes("AIzaSyD"));
  assert.ok(clean.includes("Jembatan layang balanced cantilever."));
});

test("resolveSafeOutputDir restricts writes strictly to safe workspace subdirectories", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "del-safe-"));
  try {
    const ok = resolveSafeOutputDir(tmpRoot, "out/test_delegation");
    assert.equal(ok.relDir, "out/test_delegation");
    assert.throws(() => resolveSafeOutputDir(tmpRoot, "../etc/passwd"));
    assert.throws(() => resolveSafeOutputDir(tmpRoot, ".env"));
    assert.throws(() => resolveSafeOutputDir(tmpRoot, "src/bridge/world.ts"));
    assert.throws(() => resolveSafeOutputDir(tmpRoot, "out/ep003_jembatan_laut/script.txt"));
    assert.throws(() => resolveSafeOutputDir(tmpRoot, "services/ai-gateway/hack"));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("acquireFileLock blocks concurrent write conflicts on same file", () => {
  const target = path.join(os.tmpdir(), "lock_test_file.txt");
  const unlock1 = acquireFileLock(target, "tsk_A");
  assert.throws(() => acquireFileLock(target, "tsk_B"), /Concurrent write conflict/);
  unlock1();
  const unlock2 = acquireFileLock(target, "tsk_B");
  unlock2();
});

test("dispatchTask delegates script to AGYBridge, auto-revises leaked stage directions, persists artifact & ledger", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "del-flow-"));
  const ledgerPath = path.join(tmpRoot, "dashboard", "data", "delegation_ledger.json");

  let callCount = 0;
  let receivedMessages = null;
  const mockRouter = {
    async chatCompletion({ tier, model, messages }) {
      callCount += 1;
      receivedMessages = messages;
      assert.equal(tier, "standard");
      assert.equal(model, "gemini-4-hydrogen-high");
      if (callCount === 1) {
        return {
          model,
          content: JSON.stringify({
            summary: "Draft pertama dengan arahan kamera",
            content: "[CUT] Kamera menyelam ke bawah rel kereta api yang dipenuhi batu kerikil tajam.",
            artifacts: [{ filename: "script.txt", content: "[CUT] Kamera menyelam ke bawah rel." }],
          }),
          usage: { promptTokens: 120, completionTokens: 45, totalTokens: 165 },
        };
      }
      return {
        model,
        content: JSON.stringify({
          summary: "Naskah 40 detik bersih tanpa arahan kamera",
          content: "Pernah penasaran kenapa di bawah rel kereta api selalu ditimbun jutaan batu kerikil tajam? Bukan cuma hiasan, batu ballast ini saling mengunci menahan getaran kereta ratusan ton agar rel tetap lurus.",
          artifacts: [
            {
              filename: "script_rel_kereta.txt",
              content: "Pernah penasaran kenapa di bawah rel kereta api selalu ditimbun jutaan batu kerikil tajam? Bukan cuma hiasan, batu ballast ini saling mengunci menahan getaran kereta ratusan ton agar rel tetap lurus.",
            },
          ],
        }),
        usage: { promptTokens: 180, completionTokens: 60, totalTokens: 240 },
      };
    },
    async checkHealth() {
      return { ok: true, status: 200, latencyMs: 120 };
    },
    async listModels() {
      return { models: [{ id: "gemini-4-hydrogen-high" }] };
    },
  };

  try {
    const taskRouter = createDelegatedTaskRouter({
      rootDir: tmpRoot,
      ledgerPath,
      aiRouter: mockRouter,
      hydrogenModel: "gemini-4-hydrogen-high",
      neonModel: "gemini-4-neon-high",
    });

    const res = await taskRouter.dispatchTask({
      taskType: "script_writing",
      title: "Naskah Batu Kerikil Rel Kereta",
      prompt: "Tulis naskah singkat tentang batu ballast rel kereta.",
      context: "AGYBRIDGE_RENDER_API_KEY=sk-should-never-reach-worker\nTopik: Sains rel kereta",
      outDir: "out/test_delegation",
      outputFilename: "script_rel_kereta.txt",
      maxRevisions: 1,
    });

    assert.equal(res.ok, true);
    assert.equal(res.delegated, true);
    assert.equal(callCount, 2, "Expected 1 automatic revision round after stage-direction leak");
    assert.ok(!JSON.stringify(receivedMessages).includes("sk-should-never-reach-worker"));
    assert.equal(res.task.status, "approved");
    assert.equal(res.task.usage.totalTokens, 405);
    assert.ok(fs.existsSync(path.join(tmpRoot, "out/test_delegation/script_rel_kereta.txt")));

    // Antigravity-only visual task must NEVER call mockRouter
    const visualRes = await taskRouter.dispatchTask({
      taskType: "threejs_scene",
      title: "Bangun 3D Rel Kereta",
      prompt: "Buat mesh 3D rel kereta dan kamera Three.js",
    });
    assert.equal(visualRes.delegated, false);
    assert.equal(visualRes.worker, WORKERS.ANTIGRAVITY_NEON);
    assert.equal(callCount, 2, "AGYBridge must NOT be called for 3D visual tasks");

    const ledger = loadDelegationLedger(ledgerPath);
    assert.equal(ledger.history.length, 2);
    assert.equal(ledger.usageByWorker[WORKERS.AGYBRIDGE_HYDROGEN].approved, 1);
    assert.equal(ledger.usageByWorker[WORKERS.ANTIGRAVITY_NEON].tasksTotal, 1);

    const status = await taskRouter.getDelegationStatus({ checkLiveHealth: true });
    assert.equal(status.workers.agybridge.status, "online");
    assert.equal(status.history.length, 2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("reviewDelegatedResult flags banned outro phrases", () => {
  const r = reviewDelegatedResult({
    taskType: "script_writing",
    rawContent: "Batu kerikil menahan rel kereta tetap stabil. Jangan lupa like dan subscribe channel ini!",
  });
  assert.equal(r.passed, false);
  assert.ok(r.issues.some((x) => x.includes("BANNED_OUTRO")));
});
