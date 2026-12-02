#!/usr/bin/env node
/**
 * CLI runner for Antigravity (Neon) -> AGYBridge (Hydrogen) Task Delegation.
 * Enables single-command automated delegation, review validation, artifact saving,
 * and dashboard ledger tracking with zero manual prompt copy-paste.
 *
 * Example:
 *   node services/ai-gateway/delegate-task.mjs \
 *     --type script_writing \
 *     --title "Naskah Uji Delegasi Jembatan Gantung" \
 *     --prompt "Buat naskah 40 detik (110 kata) tentang kenapa rel kereta api punya batu kerikil..." \
 *     --out-dir out/test_delegation_agybridge \
 *     --filename script_kerikil_rel.txt \
 *     --model gemini-4-hydrogen-high
 */

import fs from "node:fs";
import path from "node:path";
import { createDelegatedTaskRouter } from "./delegatedWorker.mjs";

function parseArgs(argv) {
  const args = {
    type: "script_writing",
    title: "Delegated Content Task",
    prompt: "",
    contextFile: "",
    outDir: "",
    filename: "",
    model: undefined,
    envFile: undefined,
    constraints: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--type" && argv[i + 1]) args.type = argv[++i];
    else if (a === "--title" && argv[i + 1]) args.title = argv[++i];
    else if (a === "--prompt" && argv[i + 1]) args.prompt = argv[++i];
    else if (a === "--context-file" && argv[i + 1]) args.contextFile = argv[++i];
    else if (a === "--out-dir" && argv[i + 1]) args.outDir = argv[++i];
    else if (a === "--filename" && argv[i + 1]) args.filename = argv[++i];
    else if (a === "--model" && argv[i + 1]) args.model = argv[++i];
    else if (a === "--env-file" && argv[i + 1]) args.envFile = argv[++i];
    else if (a === "--constraint" && argv[i + 1]) args.constraints.push(argv[++i]);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.prompt) {
    console.error("Usage: node services/ai-gateway/delegate-task.mjs --type <taskType> --title <title> --prompt <text> [--out-dir out/...] [--filename file.txt]");
    process.exit(1);
  }
  const context =
    args.contextFile && fs.existsSync(args.contextFile)
      ? fs.readFileSync(args.contextFile, "utf8").slice(0, 6000)
      : "";

  const taskRouter = createDelegatedTaskRouter({
    rootDir: process.cwd(),
    envFile: args.envFile,
  });

  const res = await taskRouter.dispatchTask({
    taskType: args.type,
    title: args.title,
    prompt: args.prompt,
    context,
    constraints: args.constraints,
    outDir: args.outDir,
    outputFilename: args.filename,
    model: args.model,
  });

  console.log(
    JSON.stringify(
      {
        ok: res.ok,
        delegated: res.delegated,
        worker: res.worker,
        routeReason: res.decision?.reason,
        taskId: res.task?.taskId,
        model: res.task?.model,
        status: res.task?.status,
        reviewStatus: res.task?.reviewStatus,
        reviewNotes: res.task?.reviewNotes,
        latencyMs: res.task?.latencyMs,
        usage: res.task?.usage,
        savedFiles: res.savedFiles || [],
        summary: res.task?.summary,
        contentPreview: String(res.content || "").slice(0, 400),
      },
      null,
      2
    )
  );
  if (!res.ok) process.exit(2);
}

main().catch((err) => {
  console.error("DELEGATE_TASK_FAILED:", err?.message || String(err));
  process.exit(1);
});
