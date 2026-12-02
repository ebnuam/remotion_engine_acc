/**
 * Supertonic Local ONNX TTS Adapter (`supertonic`) for Kok Iso Yo? TTS Gateway.
 *
 * - Runs 100% locally via `.venv-audio/bin/python -B scripts/tts_supertonic.py` (MIT open-source ONNX).
 * - Zero API keys, zero character quota limits, native Indonesian (`lang="id"`) & English (`lang="en"`).
 * - Automatic speech-energy `words.json` alignment for `mix_audio.py` ducking.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { loadEnvFile } from "../../ai-gateway/config.mjs";
import { TTS_PROVIDERS } from "../config.mjs";
import { TTSConfigError, TTSProviderUnavailableError } from "../errors.mjs";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");

const DEFAULT_MODEL = "supertonic-3";
const DEFAULT_VOICE = "M1";
const VALID_VOICES = new Set(["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"]);

function parseRateToSpeed(rate) {
  const m = String(rate || "").trim().match(/^([+-]?\d+(?:\.\d+)?)%$/);
  if (!m) return 1.05;
  const pct = Number(m[1]);
  if (!Number.isFinite(pct)) return 1.05;
  return Number(Math.min(1.4, Math.max(0.7, 1.05 * (1 + pct / 100))).toFixed(2));
}

function resolveLangCode(language = "id-ID") {
  const s = String(language || "id").trim().toLowerCase();
  if (s.startsWith("id")) return "id";
  if (s.startsWith("en")) return "en";
  return s.split(/[-_]/)[0] || "id";
}

export function createSupertonicAdapter(options = {}) {
  const env = options.env ?? process.env;
  const envFile = options.envFile ?? env.TTS_ENV_FILE ?? env.AI_GATEWAY_ENV_FILE ?? "";
  const fileVars = envFile ? loadEnvFile(envFile) : {};
  const execFileImpl = options.execFileImpl ?? execFileAsync;

  const rootDir = options.rootDir || REPO_ROOT;
  const venvPy = path.join(rootDir, ".venv-audio", "bin", "python");
  const pythonBin =
    options.pythonBin ||
    env.SUPERTONIC_PYTHON_BIN ||
    fileVars.SUPERTONIC_PYTHON_BIN ||
    (fs.existsSync(venvPy) ? venvPy : "python3");
  const scriptPath =
    options.scriptPath || path.join(rootDir, "scripts", "tts_supertonic.py");
  const defaultVoice =
    String(
      options.defaultVoice ||
        env.SUPERTONIC_VOICE ||
        fileVars.SUPERTONIC_VOICE ||
        DEFAULT_VOICE
    ).trim() || DEFAULT_VOICE;
  const defaultModel =
    String(
      options.defaultModel ||
        env.SUPERTONIC_MODEL ||
        fileVars.SUPERTONIC_MODEL ||
        DEFAULT_MODEL
    ).trim() || DEFAULT_MODEL;
  const steps = Number(options.steps || env.SUPERTONIC_STEPS || fileVars.SUPERTONIC_STEPS || 8) || 8;

  function getCapabilities() {
    return {
      provider: TTS_PROVIDERS.SUPERTONIC,
      commercialEligible: true,
      supportsIndonesian: true,
      supportsWordTimestamps: true,
      supportedFormats: ["mp3", "wav"],
      defaultVoice,
      defaultModel,
      providerVersion: "supertonic-3-onnx-v1",
      maxCharsPerRequest: 12_000,
    };
  }

  function validateConfig() {
    const errors = [];
    if (!fs.existsSync(scriptPath)) {
      errors.push(`Supertonic helper script not found: ${scriptPath}`);
    }
    if (!VALID_VOICES.has(defaultVoice)) {
      errors.push(`Invalid SUPERTONIC_VOICE "${defaultVoice}" (expected F1..F5 or M1..M5).`);
    }
    return { ok: errors.length === 0, errors };
  }

  function estimateCost() {
    return {
      estimatedCostUsd: 0,
      basis: "local_onnx_open_source_free",
    };
  }

  async function synthesize({
    text,
    language = "id-ID",
    voice = defaultVoice,
    model = defaultModel,
    rate = "+0%",
    outputFormat = "mp3",
    timeoutMs = 120_000,
  }) {
    const cfgCheck = validateConfig();
    if (!cfgCheck.ok) {
      throw new TTSConfigError(cfgCheck.errors.join("; "), {
        provider: TTS_PROVIDERS.SUPERTONIC,
      });
    }

    const fmt = String(outputFormat || "mp3").trim().toLowerCase() === "wav" ? "wav" : "mp3";
    const resolvedVoice = VALID_VOICES.has(String(voice || "").trim())
      ? String(voice).trim()
      : defaultVoice;
    const langCode = resolveLangCode(language);
    const speed = parseRateToSpeed(rate);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kokisoyo-supertonic-"));
    const outAudio = path.join(tmpDir, `voice.${fmt}`);
    const outWords = path.join(tmpDir, "words.json");

    try {
      await execFileImpl(
        pythonBin,
        [
          "-B",
          scriptPath,
          "--text",
          text,
          "--out",
          outAudio,
          "--words-out",
          outWords,
          "--lang",
          langCode,
          "--voice",
          resolvedVoice,
          "--model",
          model || defaultModel,
          "--steps",
          String(steps),
          "--speed",
          String(speed),
        ],
        {
          cwd: rootDir,
          timeout: Math.max(30_000, Number(timeoutMs) || 120_000),
          maxBuffer: 4 * 1024 * 1024,
        }
      );

      if (!fs.existsSync(outAudio)) {
        throw new TTSProviderUnavailableError("Supertonic produced no audio output file.", {
          provider: TTS_PROVIDERS.SUPERTONIC,
          status: 500,
          retryable: false,
        });
      }

      const audioBuffer = fs.readFileSync(outAudio);
      const words = fs.existsSync(outWords)
        ? JSON.parse(fs.readFileSync(outWords, "utf8"))
        : null;

      return {
        audioBuffer,
        words: Array.isArray(words) && words.length > 0 ? words : null,
        voice: resolvedVoice,
        model: model || defaultModel,
        providerMeta: {
          outputFormat: fmt,
          lang: langCode,
          speed,
          steps,
          wordCount: Array.isArray(words) ? words.length : 0,
          timestampsSource: "supertonic_energy_aligned",
        },
      };
    } catch (err) {
      if (err instanceof TTSProviderUnavailableError || err instanceof TTSConfigError) {
        throw err;
      }
      throw new TTSProviderUnavailableError(
        `Supertonic synthesis failed: ${err?.message || String(err)}`,
        {
          provider: TTS_PROVIDERS.SUPERTONIC,
          status: 500,
          retryable: false,
        }
      );
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Ignore temp cleanup failure
      }
    }
  }

  return {
    getCapabilities,
    validateConfig,
    estimateCost,
    synthesize,
  };
}
