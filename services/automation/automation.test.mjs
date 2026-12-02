import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  canPublishToday,
  cleanupPublishedEpisodeMedia,
  enqueueTopic,
  getEditorialNotesPath,
  loadEditorialNotes,
  loadQueueState,
  publishNextFromStock,
  registerStockItem,
  resolveConfiguredPlatforms,
  saveEditorialNotes,
  saveQueueState,
  setStockItemStatus,
  shouldProduceMore,
} from "./stockQueue.mjs";
import { startLocalMediaServer } from "./ephemeralMediaHost.mjs";
import {
  allocateStrictShots,
  recordEpisodePattern,
  selectEpisodePattern,
} from "./patternDiversity.mjs";
import { produceNextEpisode } from "./productionWorker.mjs";
import { buildVisionRepairPrompt, runVisionQaGate } from "./visionQaGate.mjs";

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "kokisoyo-auto-test-"));
}

test("enqueueTopic deduplicates against topics, stock, history, and disk directories", () => {
  const tmpDir = makeTempDir();
  try {
    fs.mkdirSync(path.join(tmpDir, "out", "ep003_jembatan_laut"), { recursive: true });
    const state = loadQueueState(path.join(tmpDir, "queue_state.json"));

    const r1 = enqueueTopic(state, {
      slug: "ep004_kapal_selam",
      topic: "Kenapa kapal selam nggak penyok di dasar laut?",
      rootDir: tmpDir,
    });
    assert.equal(r1.added, true);

    const rDupTopic = enqueueTopic(state, {
      slug: "ep004_kapal_selam_2",
      topic: "Kenapa kapal selam nggak penyok di dasar laut?",
      rootDir: tmpDir,
    });
    assert.equal(rDupTopic.added, false);

    const rDupDisk = enqueueTopic(state, {
      slug: "ep003_jembatan_laut",
      topic: "Cara bangun jembatan laut",
      rootDir: tmpDir,
    });
    assert.equal(rDupDisk.added, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("shouldProduceMore enforces maxStock pause and resumeBelowStock hysteresis", () => {
  const state = loadQueueState("/tmp/nonexistent-kokisoyo-state.json");
  state.config.maxStock = 3;
  state.config.resumeBelowStock = 2;

  assert.equal(shouldProduceMore(state).produce, true);

  state.stock = [
    { slug: "a", status: "ready" },
    { slug: "b", status: "ready" },
    { slug: "c", status: "ready" },
  ];
  const full = shouldProduceMore(state);
  assert.equal(full.produce, false);
  assert.equal(state.productionPausedByStock, true);

  // Dropping from 3 -> 2 stays paused until < resumeBelowStock (2)
  state.stock[0].status = "published";
  const stillPaused = shouldProduceMore(state);
  assert.equal(stillPaused.produce, false);

  // Dropping to 1 resumes production
  state.stock[1].status = "published";
  const resumed = shouldProduceMore(state);
  assert.equal(resumed.produce, true);
  assert.equal(state.productionPausedByStock, false);
});

test("canPublishToday enforces WIB upload window, publish cooldown, and dailyPublishLimit", () => {
  const state = loadQueueState("/tmp/nonexistent-kokisoyo-state.json");
  state.config.dailyPublishLimit = 3;
  state.config.minPublishGapMinutes = 150;
  state.stock = [{ slug: "ep1", status: "ready" }];

  // 06:00 WIB = 23:00 UTC prev day (before 08:00 WIB window)
  const earlyMorning = canPublishToday(state, new Date("2026-11-26T23:00:00Z"));
  assert.equal(earlyMorning.publish, false);
  assert.match(earlyMorning.reason, /before_publish_window/);

  // 10:00 WIB = 03:00 UTC (inside 08:00+ WIB window)
  const morning = canPublishToday(state, new Date("2026-11-27T03:00:00Z"));
  assert.equal(morning.publish, true);

  // Publishing 1st at 10:00 WIB triggers cooldown 60m later (< 150m gap)
  state.publishedHistory.push({ slug: "ep0", publishedAt: "2026-11-27T03:00:00Z" });
  const cooling = canPublishToday(state, new Date("2026-11-27T04:00:00Z"));
  assert.equal(cooling.publish, false);
  assert.match(cooling.reason, /publish_cooldown/);

  // After 160m (12:40 WIB), 2nd post is allowed; after 3 posts, daily limit caps
  const slot2 = canPublishToday(state, new Date("2026-11-27T05:40:00Z"));
  assert.equal(slot2.publish, true);
  state.publishedHistory.push(
    { slug: "ep1", publishedAt: "2026-11-27T05:40:00Z" },
    { slug: "ep2", publishedAt: "2026-11-27T08:40:00Z" }
  );
  const capped = canPublishToday(state, new Date("2026-11-27T12:00:00Z"));
  assert.equal(capped.publish, false);
  assert.match(capped.reason, /daily_limit_reached/);
});

test("publishNextFromStock executes 5-Step YouTube SOP and persists history", async () => {
  const tmpDir = makeTempDir();
  try {
    const jobDir = path.join(tmpDir, "out", "ep_test");
    const abDir = path.join(jobDir, "thumbnails_ab");
    fs.mkdirSync(abDir, { recursive: true });
    const mp4Path = path.join(jobDir, "RawVideo_1080p.mp4");
    fs.writeFileSync(mp4Path, Buffer.alloc(120_000, 1));
    fs.writeFileSync(path.join(abDir, "thumb_A_main.jpg"), Buffer.from("JPG_BYTES"));
    fs.writeFileSync(
      path.join(jobDir, "social_pack.json"),
      JSON.stringify({
        youtube: {
          title: "Rahasia Kapal Selam Anti Penyok! #Shorts",
          description: "Penjelasan singkat kenapa kapal selam kuat.",
          tags: ["kapal selam", "shorts"],
        },
      })
    );

    const statePath = path.join(tmpDir, "queue_state.json");
    const state = loadQueueState(statePath);
    state.config.enableHumanJitter = false;
    state.config.publishSlotsLocal = [19];
    const reg = registerStockItem(state, { slug: "ep_test", jobDir });
    assert.equal(reg.added, true);
    saveQueueState(statePath, state);

    const requests = [];
    const fakeFetch = async (url, init = {}) => {
      requests.push({ url, method: init.method || "GET", headers: init.headers || {}, body: init.body });
      if (url.includes("oauth2.googleapis.com/token")) {
        return { ok: true, status: 200, json: async () => ({ access_token: "ya29.fake" }) };
      }
      if (url.includes("/upload/youtube/v3/videos") && init.method === "POST") {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ location: "https://upload.example.com/session1" }),
        };
      }
      if (url === "https://upload.example.com/session1") {
        return { ok: true, status: 200, json: async () => ({ id: "ytVid123" }) };
      }
      if (url.includes("/thumbnails/set")) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (url.includes("/youtube/v3/videos?part=processingDetails")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [{ processingDetails: { processingStatus: "succeeded" }, status: { uploadStatus: "processed" } }],
          }),
        };
      }
      if (url.includes("/youtube/v3/videos?part=status") && init.method === "PUT") {
        return { ok: true, status: 200, json: async () => ({ id: "ytVid123" }) };
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const res = await publishNextFromStock({
      statePath,
      env: {
        YT_CLIENT_ID: "cid",
        YT_CLIENT_SECRET: "csec",
        YT_REFRESH_TOKEN: "cref",
      },
      dryRun: false,
      now: new Date("2026-11-27T09:00:00Z"), // 16:00 WIB -> schedules 19:00 WIB (12:00Z)
      fetchImpl: fakeFetch,
    });

    assert.equal(res.ok, true);
    assert.equal(res.skipped, false);
    assert.equal(res.seoFilename, "rahasia-kapal-selam-anti-penyok.mp4");
    assert.equal(res.publishAt, "2026-11-27T12:00:00.000Z");

    const initCall = requests.find((r) => r.url.includes("/upload/youtube/v3/videos"));
    assert.equal(initCall.headers.Slug, "rahasia-kapal-selam-anti-penyok.mp4");
    assert.equal(JSON.parse(initCall.body).status.privacyStatus, "unlisted");

    const schedCall = requests.find((r) => r.url.includes("part=status"));
    assert.equal(JSON.parse(schedCall.body).status.publishAt, "2026-11-27T12:00:00.000Z");

    const updated = loadQueueState(statePath);
    assert.equal(updated.stock[0].status, "published");
    assert.equal(updated.publishedHistory.length, 1);
    assert.ok(fs.existsSync(path.join(jobDir, "youtube_publish.json")));
    // Auto-cleanup removes heavy MP4s after successful publish while keeping metadata & thumbnails
    assert.equal(res.cleanup?.cleaned, true);
    assert.equal(fs.existsSync(mp4Path), false);
    assert.equal(fs.existsSync(path.join(jobDir, "rahasia-kapal-selam-anti-penyok.mp4")), false);
    assert.ok(fs.existsSync(path.join(abDir, "thumb_A_main.jpg")));
    assert.ok(fs.existsSync(path.join(jobDir, "social_pack.json")));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("cleanupPublishedEpisodeMedia removes heavy media dirs/files and keeps metadata", () => {
  const tmpDir = makeTempDir();
  try {
    const jobDir = path.join(tmpDir, "out", "ep_sample");
    const qaDir = path.join(jobDir, "qa");
    const stillsDir = path.join(jobDir, "proof_stills");
    const pubAudioDir = path.join(tmpDir, "public", "episodes", "ep_sample");
    fs.mkdirSync(qaDir, { recursive: true });
    fs.mkdirSync(stillsDir, { recursive: true });
    fs.mkdirSync(pubAudioDir, { recursive: true });

    fs.writeFileSync(path.join(jobDir, "ep_sample_1080p.mp4"), Buffer.alloc(10_000, 2));
    fs.writeFileSync(path.join(jobDir, "voiceover.mp3"), Buffer.alloc(2_000, 3));
    fs.writeFileSync(path.join(qaDir, "sheet_0000.jpg"), Buffer.alloc(500, 4));
    fs.writeFileSync(path.join(stillsDir, "frame_0.jpg"), Buffer.alloc(500, 5));
    fs.writeFileSync(path.join(pubAudioDir, "audio_mix.m4a"), Buffer.alloc(1_500, 6));
    fs.writeFileSync(path.join(jobDir, "youtube_publish.json"), "{}");
    fs.writeFileSync(path.join(jobDir, "thumbnail_9x16.jpg"), "THUMB");

    const res = cleanupPublishedEpisodeMedia({ jobDir, slug: "ep_sample" });
    assert.equal(res.cleaned, true);
    assert.ok(res.freedBytes >= 14_500);
    assert.equal(fs.existsSync(path.join(jobDir, "ep_sample_1080p.mp4")), false);
    assert.equal(fs.existsSync(path.join(jobDir, "voiceover.mp3")), false);
    assert.equal(fs.existsSync(qaDir), false);
    assert.equal(fs.existsSync(stillsDir), false);
    assert.equal(fs.existsSync(pubAudioDir), false);
    assert.ok(fs.existsSync(path.join(jobDir, "youtube_publish.json")));
    assert.ok(fs.existsSync(path.join(jobDir, "thumbnail_9x16.jpg")));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("setStockItemStatus and blockedPublishSlugs prevent skipped episode from publishing", () => {
  const tmpDir = makeTempDir();
  try {
    const statePath = path.join(tmpDir, "queue_state.json");
    const state = loadQueueState(statePath);
    state.stock.push(
      { slug: "ep_lidah_kucing", status: "ready" },
      { slug: "ep_efek_lotus_daun", status: "ready" }
    );
    const notesPath = getEditorialNotesPath(statePath);
    const notes = loadEditorialNotes(notesPath);
    notes.blockedPublishSlugs.push("ep_lidah_kucing");
    saveEditorialNotes(notesPath, notes);

    // Even if stock status were still "ready", blockedPublishSlugs skips it!
    const pick1 = canPublishToday(state, new Date("2026-11-27T09:00:00Z"), loadEditorialNotes(notesPath).blockedPublishSlugs);
    assert.equal(pick1.publish, true);
    assert.equal(pick1.nextItem.slug, "ep_efek_lotus_daun");

    const setRes = setStockItemStatus(state, { slug: "ep_lidah_kucing", status: "skipped", reason: "user_cancel" });
    assert.equal(setRes.ok, true);
    assert.equal(state.stock[0].status, "skipped");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("produceNextEpisode safely skips when another Remotion render process is active", async () => {
  const tmpDir = makeTempDir();
  try {
    const statePath = path.join(tmpDir, "queue_state.json");
    const res = await produceNextEpisode({
      rootDir: tmpDir,
      statePath,
      dryRun: false,
      execFileImpl: async () => ({
        stdout: "613077 node remotion render src/ep003_jembatan_laut/index.ts JembatanLautShort",
      }),
    });
    assert.equal(res.ok, true);
    assert.equal(res.skipped, true);
    assert.equal(res.reason, "active_render_in_progress");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("startLocalMediaServer serves exact token path with Range support and rejects unknown paths", async () => {
  const tmpDir = makeTempDir();
  const mp4 = path.join(tmpDir, "clip.mp4");
  const jpg = path.join(tmpDir, "thumbnail_9x16.jpg");
  fs.writeFileSync(mp4, Buffer.from("0123456789ABCDEF"));
  fs.writeFileSync(jpg, Buffer.from("FAKE_JPEG_COVER"));
  const srv = await startLocalMediaServer({
    filePath: mp4,
    publicFilename: "seo-clip.mp4",
    coverPath: jpg,
    coverFilename: "thumbnail_9x16.jpg",
  });
  try {
    const okResp = await fetch(srv.localUrl);
    assert.equal(okResp.status, 200);
    assert.equal(await okResp.text(), "0123456789ABCDEF");

    const coverResp = await fetch(srv.coverLocalUrl);
    assert.equal(coverResp.status, 200);
    assert.equal(await coverResp.text(), "FAKE_JPEG_COVER");

    const rangeResp = await fetch(srv.localUrl, { headers: { Range: "bytes=2-5" } });
    assert.equal(rangeResp.status, 206);
    assert.equal(await rangeResp.text(), "2345");

    const badResp = await fetch(`http://127.0.0.1:${srv.port}/wrong/path.mp4`);
    assert.equal(badResp.status, 404);

    const platforms = resolveConfiguredPlatforms({
      YT_CLIENT_ID: "a",
      YT_CLIENT_SECRET: "b",
      YT_REFRESH_TOKEN: "c",
      META_IG_USER_ID: "17841475872516514",
      META_IG_ACCESS_TOKEN: "tok",
    });
    assert.deepEqual(platforms, ["youtube", "instagram"]);
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("patternDiversity rotates non-repeating archetypes/moods and allocateStrictShots enforces <= 4.0s per shot on >60s videos", () => {
  const state = loadQueueState("/tmp/nonexistent-kokisoyo-pattern.json");
  const p1 = selectEpisodePattern(state, "Kenapa jembatan laut tidak hanyut?");
  recordEpisodePattern(state, { slug: "ep1", pattern: p1 });
  const p2 = selectEpisodePattern(state, "Kenapa pesawat disambar petir aman?");
  recordEpisodePattern(state, { slug: "ep2", pattern: p2 });
  const p3 = selectEpisodePattern(state, "Kenapa lidah kucing kasar?");

  assert.notEqual(p1.archetype.id, p2.archetype.id);
  assert.notEqual(p2.archetype.id, p3.archetype.id);
  assert.notEqual(p1.musicPreset, p2.musicPreset);
  assert.notEqual(p1.dominantMood, p2.dominantMood);

  // Even if AI only gave 12 coarse shots for a 75s (2250 frames) video,
  // allocateStrictShots MUST subdivide so EVERY shot is <= 120 frames (4.0s)!
  const coarseShots = Array.from({ length: 12 }, (_, i) => ({
    id: `S${i + 1}`,
    durationSec: 6.25,
    cameraType: "wide",
  }));
  const strict = allocateStrictShots(coarseShots, 2250, 30, 4.0);
  assert.ok(strict.length >= 19, `Expected >=19 shots for 75s video, got ${strict.length}`);
  assert.equal(strict[0].start, 0);
  assert.equal(strict[strict.length - 1].end, 2250);
  for (const s of strict) {
    const durFrames = s.end - s.start;
    assert.ok(durFrames <= 120, `Shot ${s.id} exceeded 4.0s (${durFrames} frames)`);
  }
});

test("runVisionQaGate fails closed on critical defects or low score and passes clean grids", async () => {
  const tmpDir = makeTempDir();
  try {
    const gridPath = path.join(tmpDir, "grid_check_1.jpg");
    fs.writeFileSync(gridPath, Buffer.from("FAKE_JPEG"));

    // 1. Missing file fails closed
    const missingRes = await runVisionQaGate({
      gridCheckPath: path.join(tmpDir, "missing.jpg"),
      slug: "ep_test",
    });
    assert.equal(missingRes.passed, false);
    assert.equal(missingRes.criticalCount, 1);

    // 2. Critical defect forces passed=false EVEN if model claimed passed=true & score=8.0
    const failFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                passed: true,
                score: 8.0,
                summary: "Man clips through table",
                defects: [
                  {
                    frame: "frame_440",
                    severity: "critical",
                    category: "clipping",
                    detail: "Man intersects grey table",
                    fixInstruction: "Move table to z=-3.2",
                  },
                ],
              }),
            },
          },
        ],
      }),
    });

    const failRes = await runVisionQaGate({
      gridCheckPath: gridPath,
      slug: "ep_test",
      topic: "Test topic",
      env: { AGYBRIDGE_RENDER_URL: "https://mock.local", AGYBRIDGE_RENDER_API_KEY: "k" },
      fetchImpl: failFetch,
    });
    assert.equal(failRes.passed, false);
    assert.equal(failRes.criticalCount, 1);
    assert.ok(fs.existsSync(path.join(tmpDir, "vision_qa_report.json")));

    const repairPrompt = buildVisionRepairPrompt({
      rootDir: tmpDir,
      slug: "ep_test",
      compositionId: "EpTestShort",
      qaReport: failRes,
      round: 1,
    });
    assert.match(repairPrompt, /frame_440/);
    assert.match(repairPrompt, /Move table to z=-3.2/);

    // 3. Clean grid with score >= 7.5 and 0 critical defects passes
    const passFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                passed: true,
                score: 8.6,
                summary: "Clean grounded cinematic frames",
                defects: [],
              }),
            },
          },
        ],
      }),
    });

    const passRes = await runVisionQaGate({
      gridCheckPath: gridPath,
      slug: "ep_test",
      topic: "Test topic",
      env: { AGYBRIDGE_RENDER_URL: "https://mock.local", AGYBRIDGE_RENDER_API_KEY: "k" },
      fetchImpl: passFetch,
    });
    assert.equal(passRes.passed, true);
    assert.equal(passRes.score, 8.6);
    assert.equal(passRes.criticalCount, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
