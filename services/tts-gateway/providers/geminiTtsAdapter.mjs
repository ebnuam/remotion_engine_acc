/**
 * Google AI Studio & Vertex Express (Gemini TTS) Adapter (`gemini_tts`) for Kok Iso Yo? TTS Gateway.
 *
 * Features:
 * - Expressive Indonesian documentary/engineering narration (`gemini-2.5-flash-preview-tts`).
 * - Automatic multi-key rotation across `GEMINI_API_KEYS` / comma-or-space-separated `GEMINI_API_KEY`
 *   when a key hits HTTP 429 quota, 403/401 auth, or transient 5xx.
 * - Supports both Google AI Studio (`AIza...`) and Vertex AI Express (`AQ....`) API keys cleanly.
 * - Converts returned 24kHz 16-bit PCM (`audio/L16`) to WAV or 192kbps MP3 via ffmpeg.
 * - Produces word timing spans (`words.json`) for audio ducking & captions.
 * - Never logs or leaks API keys.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { loadEnvFile } from "../../ai-gateway/config.mjs";
import { TTS_PROVIDERS } from "../config.mjs";
import {
  TTSAuthError,
  TTSConfigError,
  TTSProviderUnavailableError,
  TTSRateLimitError,
  TTSTimeoutError,
} from "../errors.mjs";
import { wrapPcm16MonoToWav } from "./elevenLabsAdapter.mjs";

const execFileAsync = promisify(execFile);

export const DEFAULT_GEMINI_TTS_MODEL = "gemini-2.5-flash-preview-tts";
export const DEFAULT_GEMINI_TTS_VOICE = "Puck";
export const DEFAULT_GEMINI_TTS_STYLE =
  "Bacakan naskah edukasi sains dan teknik berbahasa Indonesia berikut dengan suara narator pria yang hangat, antusias, cerdas, ritme cepat-lugas cocok untuk YouTube Shorts, jeda singkat alami, intonasi hidup dan tidak monoton:";

const VALID_VOICES = new Set([
  "Zephyr", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Aoede",
  "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba",
  "Despina", "Erinome", "Algenib", "Rasalgethi", "Laomedeia", "Achernar",
  "Alnilam", "Schedar", "Gacrux", "Pulcherrima", "Achird", "Zubenelgenubi",
  "Vindemiatrix", "Sadachbia", "Sadaltager", "Sulafat",
]);

function parseApiKeyList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const k = String(item || "").trim();
    if (k.length >= 10 && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

function parsePcmSampleRate(mimeType = "") {
  const m = String(mimeType).match(/rate=(\d+)/i);
  if (m) {
    const r = Number(m[1]);
    if (Number.isFinite(r) && r >= 8000 && r <= 96000) return r;
  }
  return 24000;
}

function estimateWordTimingsFromDuration(text, durationSec) {
  const tokens = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0 || !Number.isFinite(durationSec) || durationSec <= 0) return [];
  const weights = tokens.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, "").length));
  const totalW = weights.reduce((a, b) => a + b, 0) || 1;
  const spans = [];
  let cursor = 0.04;
  const usable = Math.max(0.1, durationSec - 0.08);
  for (let i = 0; i < tokens.length; i++) {
    const dur = (weights[i] / totalW) * usable;
    const start = Number(cursor.toFixed(3));
    const end = Number(Math.min(durationSec, cursor + dur).toFixed(3));
    spans.push({ word: tokens[i], start, end });
    cursor += dur;
  }
  return spans;
}

export function createGeminiTtsAdapter(options = {}) {
  const env = options.env ?? process.env;
  const envFile = options.envFile ?? env.TTS_ENV_FILE ?? env.AI_GATEWAY_ENV_FILE ?? "";
  const fileVars = envFile ? loadEnvFile(envFile) : {};
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const execFileImpl = options.execFileImpl ?? execFileAsync;

  const pick = (keys, optVal, fallback = "") => {
    if (optVal !== undefined && optVal !== null && optVal !== "") return String(optVal).trim();
    for (const k of keys) {
      if (env[k] !== undefined && env[k] !== "") return String(env[k]).trim();
    }
    for (const k of keys) {
      if (fileVars[k] !== undefined && fileVars[k] !== "") return String(fileVars[k]).trim();
    }
    return fallback;
  };

  // Support single or multiple space/comma-separated keys across accounts/projects for quota rotation!
  const rawKeys = [
    options.apiKeys,
    options.apiKey,
    env.GEMINI_TTS_API_KEYS,
    env.GEMINI_API_KEYS,
    env.GEMINI_TTS_API_KEY,
    env.GOOGLE_AI_STUDIO_API_KEY,
    env.GEMINI_API_KEY,
    fileVars.GEMINI_TTS_API_KEYS,
    fileVars.GEMINI_API_KEYS,
    fileVars.GEMINI_TTS_API_KEY,
    fileVars.GOOGLE_AI_STUDIO_API_KEY,
    fileVars.GEMINI_API_KEY,
  ]
    .filter(Boolean)
    .flatMap((v) => parseApiKeyList(v));

  const apiKeys = parseApiKeyList(rawKeys);
  const defaultModel = pick(["GEMINI_TTS_MODEL"], options.defaultModel, DEFAULT_GEMINI_TTS_MODEL);
  const defaultVoice = pick(["GEMINI_TTS_VOICE"], options.defaultVoice, DEFAULT_GEMINI_TTS_VOICE);
  const stylePrompt = pick(["GEMINI_TTS_STYLE_PROMPT"], options.stylePrompt, DEFAULT_GEMINI_TTS_STYLE);
  const explicitBaseUrl = pick(["GEMINI_TTS_BASE_URL"], options.baseUrl, "");
  const ffmpegBin = pick(["FFMPEG_BIN"], options.ffmpegBin, "ffmpeg");

  let keyCursor = 0;

  function getCapabilities() {
    return {
      provider: TTS_PROVIDERS.GEMINI_TTS,
      commercialEligible: true,
      supportsIndonesian: true,
      supportsWordTimestamps: true,
      supportedFormats: ["mp3", "wav"],
      defaultVoice,
      defaultModel,
      providerVersion: "google-ai-studio-gemini-tts-v2",
      keyPoolSize: apiKeys.length,
      maxCharsPerRequest: 8_000,
    };
  }

  function validateConfig() {
    const errors = [];
    if (apiKeys.length === 0) {
      errors.push("Missing Google AI Studio / Vertex API key (set GEMINI_API_KEY or GEMINI_API_KEYS).");
    }
    if (!VALID_VOICES.has(defaultVoice)) {
      errors.push(`Unknown GEMINI_TTS_VOICE "${defaultVoice}".`);
    }
    return { ok: errors.length === 0, errors };
  }

  function estimateCost(text) {
    const chars = String(text || "").length;
    return {
      estimatedCostUsd: Number(((chars / 1000) * 0.004).toFixed(5)),
      basis: "google_ai_studio_gemini_flash_tts_estimate",
    };
  }

  function buildCandidateEndpoints(key, chosenModel) {
    if (explicitBaseUrl) {
      const clean = explicitBaseUrl.replace(/\/+$/, "");
      return [
        {
          url: `${clean}/models/${encodeURIComponent(chosenModel)}:generateContent`,
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          kind: "custom",
        },
      ];
    }
    const aiStudio = {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent`,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      kind: "ai_studio",
    };
    const vertexExpress = {
      url: `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(chosenModel)}:generateContent?key=${encodeURIComponent(key)}`,
      headers: { "Content-Type": "application/json" },
      kind: "vertex_express",
    };
    return [aiStudio, vertexExpress];
  }

  async function synthesize({
    text,
    voice = defaultVoice,
    model = defaultModel,
    outputFormat = "mp3",
    timeoutMs = 60_000,
  }) {
    const cfgCheck = validateConfig();
    if (!cfgCheck.ok) {
      throw new TTSConfigError(cfgCheck.errors.join("; "), { provider: TTS_PROVIDERS.GEMINI_TTS });
    }
    if (typeof fetchImpl !== "function") {
      throw new TTSProviderUnavailableError("Global fetch is unavailable.", { provider: TTS_PROVIDERS.GEMINI_TTS });
    }

    const chosenVoice = VALID_VOICES.has(voice) ? voice : defaultVoice;
    const chosenModel = model || defaultModel;
    const promptText = stylePrompt ? `${stylePrompt}\n\n${text}` : text;
    const bodyJson = JSON.stringify({
      contents: [{ role: "user", parts: [{ text: promptText }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: chosenVoice,
            },
          },
        },
      },
    });

    let lastError = null;
    let payload = null;
    let usedEndpointKind = "ai_studio";

    for (let attempt = 0; attempt < apiKeys.length; attempt++) {
      const idx = (keyCursor + attempt) % apiKeys.length;
      const key = apiKeys[idx];
      const endpoints = buildCandidateEndpoints(key, chosenModel);

      for (const ep of endpoints) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let res;
        try {
          res = await fetchImpl(ep.url, {
            method: "POST",
            headers: ep.headers,
            body: bodyJson,
            signal: controller.signal,
          });
        } catch (err) {
          clearTimeout(timer);
          if (err?.name === "AbortError") {
            lastError = new TTSTimeoutError(`Gemini TTS request timed out after ${timeoutMs}ms.`, {
              provider: TTS_PROVIDERS.GEMINI_TTS,
            });
          } else {
            lastError = new TTSProviderUnavailableError(`Gemini TTS network error: ${err?.message || err}`, {
              provider: TTS_PROVIDERS.GEMINI_TTS,
            });
          }
          continue;
        } finally {
          clearTimeout(timer);
        }

        if (res.ok) {
          payload = await res.json();
          usedEndpointKind = ep.kind;
          keyCursor = (idx + 1) % apiKeys.length; // round-robin across healthy keys!
          break;
        }

        const errSnippet = (await res.text().catch(() => "")).slice(0, 220).replace(key, "[REDACTED]");
        if (res.status === 429) {
          const retryAfterSec = Number(res.headers?.get?.("retry-after") || "0");
          lastError = new TTSRateLimitError(`Gemini TTS rate limited (HTTP 429 on key #${idx + 1}).`, {
            provider: TTS_PROVIDERS.GEMINI_TTS,
            status: 429,
            retryAfterMs: Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : null,
          });
          break; // rotate immediately to next key!
        }
        if (res.status === 401 || res.status === 403) {
          lastError = new TTSAuthError(`Gemini TTS auth rejected (HTTP ${res.status} on ${ep.kind}): ${errSnippet}`, {
            provider: TTS_PROVIDERS.GEMINI_TTS,
            status: res.status,
          });
          // Try alternate endpoint for same key before rotating to next key
          continue;
        }
        lastError = new TTSProviderUnavailableError(
          `Gemini TTS failed (HTTP ${res.status} on ${ep.kind}): ${errSnippet}`,
          { provider: TTS_PROVIDERS.GEMINI_TTS, status: res.status }
        );
      }

      if (payload) break;
    }

    if (!payload) {
      throw lastError || new TTSProviderUnavailableError("All Gemini TTS keys failed.", { provider: TTS_PROVIDERS.GEMINI_TTS });
    }

    const parts = payload?.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p) => p?.inlineData?.data);
    if (!audioPart?.inlineData?.data) {
      throw new TTSProviderUnavailableError("Gemini TTS response did not include inline audio data.", {
        provider: TTS_PROVIDERS.GEMINI_TTS,
      });
    }

    const mimeType = audioPart.inlineData.mimeType || "audio/L16;codec=pcm;rate=24000";
    const rawBuf = Buffer.from(audioPart.inlineData.data, "base64");
    const sampleRate = parsePcmSampleRate(mimeType);
    const wavBuf = mimeType.toLowerCase().includes("wav")
      ? rawBuf
      : wrapPcm16MonoToWav(rawBuf, sampleRate);
    const estDurationSec = Math.max(0.1, (wavBuf.length - 44) / (sampleRate * 2));
    const words = estimateWordTimingsFromDuration(text, estDurationSec);

    if (outputFormat === "wav") {
      return {
        audioBuffer: wavBuf,
        format: "wav",
        words,
        providerMeta: { model: chosenModel, voice: chosenVoice, sampleRate, mimeType, endpoint: usedEndpointKind },
      };
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kokisoyo-gemini-tts-"));
    const inWav = path.join(tmpDir, "in.wav");
    const outMp3 = path.join(tmpDir, "out.mp3");
    try {
      fs.writeFileSync(inWav, wavBuf);
      await execFileImpl(ffmpegBin, ["-y", "-i", inWav, "-c:a", "libmp3lame", "-b:a", "192k", outMp3], {
        timeout: 30_000,
      });
      const mp3Buf = fs.readFileSync(outMp3);
      return {
        audioBuffer: mp3Buf,
        format: "mp3",
        words,
        providerMeta: { model: chosenModel, voice: chosenVoice, sampleRate, mimeType, endpoint: usedEndpointKind },
      };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  return {
    getCapabilities,
    validateConfig,
    estimateCost,
    synthesize,
  };
}
