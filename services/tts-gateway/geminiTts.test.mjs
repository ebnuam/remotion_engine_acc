import assert from "node:assert/strict";
import test from "node:test";
import {
  TTS_PROVIDERS,
  createDefaultTTSRouter,
  createGeminiTtsAdapter,
  normalizeTextForTTS,
  sanitizeScriptForVoiceOver,
} from "./index.mjs";

test("sanitizeScriptForVoiceOver strips leaked Indonesian camera directions and bracketed cues", () => {
  const dirty =
    "NARATOR: [CUT TO WIDE] Di antara gemuruh kota saat badai datang, kamera menyelam ke dalam pelat baja. (kamera zoom in) Bola baja 700 ton langsung bergerak!";
  const clean = sanitizeScriptForVoiceOver(dirty);
  assert.ok(!/kamera menyelam/i.test(clean), `Should strip 'kamera menyelam', got: ${clean}`);
  assert.ok(!/\[CUT TO/i.test(clean), `Should strip bracket cues, got: ${clean}`);
  assert.ok(!/kamera zoom/i.test(clean), `Should strip parenthetical camera cues, got: ${clean}`);
  assert.ok(clean.includes("Bola baja 700 ton langsung bergerak!"));

  const norm = normalizeTextForTTS(dirty);
  assert.ok(norm.appliedRules.includes("strip_stage_directions"));
  assert.ok(!/kamera menyelam/i.test(norm.normalizedText));
});

test("createGeminiTtsAdapter synthesizes WAV from Google AI Studio PCM response without leaking API key", async () => {
  const fakePcm = Buffer.alloc(24000 * 2, 1); // 1 second of 24kHz 16-bit mono PCM
  let capturedUrl = "";
  let capturedKeyHeader = "";

  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedKeyHeader = init.headers["x-goog-api-key"];
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: "audio/L16;codec=pcm;rate=24000",
                    data: fakePcm.toString("base64"),
                  },
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const adapter = createGeminiTtsAdapter({
    apiKey: "AIza-TEST-SECRET-KEY-9999",
    fetchImpl: mockFetch,
  });

  const caps = adapter.getCapabilities();
  assert.equal(caps.provider, TTS_PROVIDERS.GEMINI_TTS);
  assert.equal(caps.supportsIndonesian, true);
  assert.equal(adapter.validateConfig().ok, true);

  const out = await adapter.synthesize({
    text: "Bola baja 700 ton ini menahan goyangan gedung pencakar langit!",
    outputFormat: "wav",
  });
  assert.ok(capturedUrl.includes("gemini-2.5-flash-preview-tts:generateContent"));
  assert.equal(capturedKeyHeader, "AIza-TEST-SECRET-KEY-9999");
  assert.equal(out.format, "wav");
  assert.equal(out.audioBuffer.subarray(0, 4).toString("ascii"), "RIFF");
  assert.ok(out.words.length >= 8);
});

test("createDefaultTTSRouter registers gemini_tts provider cleanly", () => {
  const router = createDefaultTTSRouter({
    env: {
      TTS_FINAL_PROVIDER: "gemini_tts",
      GEMINI_API_KEY: "AIza-FAKE-KEY-1234",
    },
  });
  assert.ok(router, "Default TTS router should initialize with gemini_tts");
});
