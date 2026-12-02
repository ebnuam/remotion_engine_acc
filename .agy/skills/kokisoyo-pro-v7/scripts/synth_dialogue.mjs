#!/usr/bin/env node
/**
 * Kok Iso Yo? Pro V7 — Multi-Voice Dialogue Synthesizer & Lip-Sync Timing Builder.
 *
 * Synthesizes each speaker segment in `dialogue_script.json` with its distinct Google AI Studio
 * Gemini TTS voice (Narator Kok Iso Yo? ALWAYS "Puck"; dialogue characters e.g. "Aoede", "Charon"),
 * trims silences, stitches with natural 220ms conversational pauses, writes exact per-speaker
 * millisecond/frame timings (`dialogue_timings.json`) for 3D mouth lip-sync, and mixes mastered
 * `-14 LUFS` `audio_mix.m4a` into `public/episodes/<slug>/audio_mix.m4a`.
 *
 * Usage:
 *   node .agy/skills/kokisoyo-pro-v7/scripts/synth_dialogue.mjs --slug ep_v7_...
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { loadEnvFile } from "../../../../services/ai-gateway/index.mjs";
import { createGeminiTtsAdapter } from "../../../../services/tts-gateway/providers/geminiTtsAdapter.mjs";

function parseArgs(argv) {
  const args = { slug: "", fps: 30, gapSec: 0.22 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--slug" && argv[i + 1]) args.slug = argv[++i];
    else if (argv[i] === "--fps" && argv[i + 1]) args.fps = Number(argv[++i]) || 30;
    else if (argv[i] === "--gap-sec" && argv[i + 1]) args.gapSec = Number(argv[++i]) || 0.22;
  }
  return args;
}

const STYLE_BY_SPEAKER = {
  narrator:
    "Bacakan dengan gaya narator edukasi sains populer Bahasa Indonesia yang antusias, tegas, cepat, dan jelas seperti channel YouTube Shorts Kok Iso Yo?:",
  warga:
    "Ucapkan sebagai perempuan muda Indonesia yang ramah dan sangat penasaran sedang bertanya langsung di lokasi proyek:",
  penanya:
    "Ucapkan sebagai anak muda Indonesia yang ramah dan penasaran sedang bertanya langsung kepada ahli di lokasi:",
  mandor:
    "Ucapkan sebagai bapak mandor/insinyur proyek Indonesia yang berpengalaman, tegas, ramah, dan sedikit tertawa santai saat menjelaskan:",
  ahli:
    "Ucapkan sebagai insinyur ahli Indonesia yang berwibawa, hangat, dan menjelaskan fakta mengejutkan secara singkat:",
};

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.slug) {
    console.error("Usage: node synth_dialogue.mjs --slug <episode_slug>");
    process.exit(1);
  }

  const rootDir = process.cwd();
  const env = { ...loadEnvFile(path.join(rootDir, ".env")), ...process.env };
  const outDir = path.join(rootDir, "out", args.slug);
  const pubDir = path.join(rootDir, "public", "episodes", args.slug);
  fs.mkdirSync(pubDir, { recursive: true });

  const doc = JSON.parse(fs.readFileSync(path.join(outDir, "dialogue_script.json"), "utf8"));
  const segPaths = [];

  for (const seg of doc.segments || []) {
    // Enforce brand rule: narrator is ALWAYS Puck!
    const voice = seg.speaker === "narrator" ? "Puck" : seg.voice || "Charon";
    const adapter = createGeminiTtsAdapter({ env, voice });
    const stem = `seg_${seg.id}_${seg.speaker}`;
    console.log(`Synthesizing ${stem} (voice=${voice})...`);
    const res = await adapter.synthesize({
      text: seg.text,
      outputFormat: "wav",
      voice,
      stylePrompt: STYLE_BY_SPEAKER[seg.speaker] || STYLE_BY_SPEAKER.narrator,
    });

    const rawWavPath = path.join(outDir, `${stem}_raw.wav`);
    fs.writeFileSync(rawWavPath, res.audioBuffer);

    const trimPath = path.join(outDir, `${stem}_trim.wav`);
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-i",
        rawWavPath,
        "-af",
        "silenceremove=start_periods=1:start_duration=0.03:start_threshold=-42dB:stop_periods=-1:stop_duration=0.18:stop_threshold=-42dB,aresample=44100",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        trimPath,
      ],
      { stdio: "ignore" }
    );
    const dur = Number(
      execFileSync("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=nw=1:nk=1",
        trimPath,
      ])
        .toString()
        .trim()
    );
    segPaths.push({ ...seg, voice, wavPath: trimPath, durationSec: dur });
    console.log(`  -> ${stem}_trim.wav: ${dur.toFixed(3)}s`);
  }

  const gapWav = path.join(outDir, "gap_turn.wav");
  execFileSync(
    "ffmpeg",
    ["-y", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", String(args.gapSec), "-c:a", "pcm_s16le", gapWav],
    { stdio: "ignore" }
  );

  const concatList = [];
  const timings = [];
  let cursor = 0;
  for (let i = 0; i < segPaths.length; i += 1) {
    const s = segPaths[i];
    const startSec = cursor;
    const endSec = cursor + s.durationSec;
    timings.push({
      id: s.id,
      speaker: s.speaker,
      voice: s.voice,
      text: s.text,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      startFrame: Math.round(startSec * args.fps),
      endFrame: Math.round(endSec * args.fps),
    });
    concatList.push(`file '${path.resolve(s.wavPath)}'`);
    cursor = endSec;
    if (i < segPaths.length - 1) {
      concatList.push(`file '${path.resolve(gapWav)}'`);
      cursor += args.gapSec;
    }
  }

  const concatFile = path.join(outDir, "concat.txt");
  fs.writeFileSync(concatFile, `${concatList.join("\n")}\n`, "utf8");
  const voFull = path.join(outDir, "vo_trim.wav");
  execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", concatFile, "-c", "copy", voFull], {
    stdio: "ignore",
  });

  const totalDur = Number(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=nw=1:nk=1",
      voFull,
    ])
      .toString()
      .trim()
  );
  const totalFrames = Math.ceil(totalDur * args.fps) + 9; // crisp 0.3s loop tail

  // Generate subtle warm curiosity BGM bed + mix voice to -14.2 LUFS stereo AAC (aresample BOTH inputs before amix so ffmpeg never truncates duration!)
  const mixM4a = path.join(pubDir, "audio_mix.m4a");
  const bedDur = (totalDur + 0.3).toFixed(3);
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      voFull,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=196:duration=${bedDur},volume=0.015`,
      "-filter_complex",
      "[0:a]aresample=48000,apad=pad_dur=0.30,volume=1.0[vo];[1:a]aresample=48000,lowpass=f=380,afade=t=in:st=0:d=0.4[bed];[vo][bed]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14.2:TP=-1.2:LRA=5,aresample=48000,aformat=channel_layouts=stereo[out]",
      "-map",
      "[out]",
      "-t",
      bedDur,
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      mixM4a,
    ],
    { stdio: "ignore" }
  );

  const fullScript = (doc.segments || []).map((s) => s.text).join(" ");
  fs.writeFileSync(path.join(outDir, "script.txt"), `${fullScript}\n`, "utf8");
  fs.writeFileSync(
    path.join(outDir, "social_pack.json"),
    JSON.stringify(
      {
        youtube: {
          title: doc.socialPack?.youtubeTitle || doc.title,
          description: doc.socialPack?.youtubeDescription || "",
          tags: doc.socialPack?.tags || [],
          categoryId: "28",
          privacyStatus: "public",
        },
        facebook: { title: doc.title, description: doc.socialPack?.facebook || "" },
        instagram: { caption: doc.socialPack?.instagram || "", firstComment: "#KokIsoYo #EdukasiTeknik" },
      },
      null,
      2
    ),
    "utf8"
  );
  fs.writeFileSync(
    path.join(outDir, "dialogue_timings.json"),
    JSON.stringify({ totalDur, totalFrames, fps: args.fps, timings }, null, 2),
    "utf8"
  );
  fs.writeFileSync(
    path.join(outDir, "blueprint.json"),
    JSON.stringify(
      {
        slug: args.slug,
        title: doc.socialPack?.youtubeTitle || doc.title,
        thumbnailHeadline: String(doc.thumbnailHeadline || doc.title).replace(/\n/g, " "),
        totalFrames,
        durationSec: totalDur,
        audioFile: `episodes/${args.slug}/audio_mix.m4a`,
        voices: Object.fromEntries(timings.map((t) => [t.speaker, t.voice])),
        timings,
      },
      null,
      2
    ),
    "utf8"
  );

  // Also run 0-token sync_beats.py for sub-sentence cut frames
  const beatsJson = execFileSync(
    "python3",
    [path.join(rootDir, ".agy", "skills", "kokisoyo-pro-v7", "scripts", "sync_beats.py"), "--audio", voFull, "--fps", String(args.fps)],
    { encoding: "utf8" }
  );
  fs.writeFileSync(path.join(outDir, "beats.json"), beatsJson, "utf8");

  console.log(JSON.stringify({ ok: true, totalDur, totalFrames, mixM4a, timings, beats: JSON.parse(beatsJson) }, null, 2));
}

main().catch((err) => {
  console.error("SYNTH_DIALOGUE_FAILED:", err?.message || String(err));
  process.exit(1);
});
