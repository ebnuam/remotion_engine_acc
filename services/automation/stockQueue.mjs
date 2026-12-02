/**
 * Persistent Stock Queue & Daily Prime-Time Publisher for Kok Iso Yo? Automation.
 *
 * Separates video production (stock buffer) from daily publishing:
 * - Production fills stock up to `maxStock` (default 10), then pauses until stock
 *   drops below `resumeBelowStock` (default 5) to conserve AI & ElevenLabs quota.
 * - Daily publisher picks 1 ready video/day during the upload window (>= 15:00 WIB)
 *   and executes the 5-Step YouTube Growth SOP via `publishToPlatforms`.
 */

import fs from "node:fs";
import path from "node:path";
import { atomicWriteFile } from "../tts-gateway/index.mjs";
import {
  getPlatformReadiness,
  publishToPlatforms,
} from "../pipeline/publishers/index.mjs";
import {
  computeNextPrimeTimeISO,
  slugifyVideoFilename,
} from "../pipeline/publishers/youtube.mjs";
import { withEphemeralCloudflareMedia } from "./ephemeralMediaHost.mjs";

export const DEFAULT_AUTOMATION_CONFIG = Object.freeze({
  autoProduceEnabled: true,
  autoPublishEnabled: true,
  autoCleanupPublishedMedia: true,
  produceMode: "agy_custom", // "agy_custom" | "pipeline"
  maxStock: 6,
  resumeBelowStock: 3,
  dailyPublishLimit: 2,
  utcOffsetHours: 7,
  publishWindowStartHourLocal: 8,
  publishSlotsLocal: [11, 19],
  minPublishGapMinutes: 180,
  primeHourLocal: 19,
  primeMinuteLocal: 0,
  enableHumanJitter: true,
  minLeadMinutes: 45,
  minElevenLabsChars: 1400,
  ttsProvider: "gemini_tts",
  ttsFallbackProvider: "supertonic",
  agyModel: "gemini-4-neon-high",
  agyTimeoutMs: 18_000_000, // 5 hours max per episode (coding + 1.5h 1080p render)
});

export function defaultQueueState() {
  return {
    schemaVersion: "1.0.0",
    config: { ...DEFAULT_AUTOMATION_CONFIG },
    productionPausedByStock: false,
    topics: [],
    stock: [],
    publishedHistory: [],
    lastTickAt: null,
    lastError: null,
    updatedAt: new Date().toISOString(),
  };
}

export function loadQueueState(statePath) {
  if (!fs.existsSync(statePath)) {
    return defaultQueueState();
  }
  const raw = JSON.parse(fs.readFileSync(statePath, "utf8"));
  const base = defaultQueueState();
  return {
    ...base,
    ...raw,
    config: { ...base.config, ...(raw.config || {}) },
    topics: Array.isArray(raw.topics) ? raw.topics : [],
    stock: Array.isArray(raw.stock) ? raw.stock : [],
    publishedHistory: Array.isArray(raw.publishedHistory) ? raw.publishedHistory : [],
  };
}

export function saveQueueState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  state.updatedAt = new Date().toISOString();
  atomicWriteFile(statePath, JSON.stringify(state, null, 2));
}

export function sanitizeSlug(raw) {
  return (
    String(raw || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 48) || "episode_auto"
  );
}

export function getLocalDateParts(now = new Date(), utcOffsetHours = 7) {
  const local = new Date(now.getTime() + utcOffsetHours * 3600 * 1000);
  const year = local.getUTCFullYear();
  const month = String(local.getUTCMonth() + 1).padStart(2, "0");
  const day = String(local.getUTCDate()).padStart(2, "0");
  return {
    dateKey: `${year}-${month}-${day}`,
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
  };
}

export function isDuplicateTopicOrSlug(state, { slug, topic, rootDir = null }) {
  const normSlug = sanitizeSlug(slug);
  const normTopic = String(topic || "").trim().toLowerCase();

  const existing = [
    ...(state.topics || []),
    ...(state.stock || []),
    ...(state.publishedHistory || []),
  ];
  for (const item of existing) {
    if (normSlug && sanitizeSlug(item.slug) === normSlug) return true;
    if (normTopic && String(item.topic || "").trim().toLowerCase() === normTopic) return true;
  }

  if (rootDir) {
    for (const sub of ["src", "out"]) {
      const candidate = path.join(rootDir, sub, normSlug);
      if (fs.existsSync(candidate)) return true;
    }
  }
  return false;
}

export function enqueueTopic(state, { slug, topic, priority = 10, rootDir = null }) {
  const cleanTopic = String(topic || "").trim();
  if (!cleanTopic) {
    throw new Error("enqueueTopic requires non-empty topic.");
  }
  const cleanSlug = sanitizeSlug(slug || cleanTopic);
  if (isDuplicateTopicOrSlug(state, { slug: cleanSlug, topic: cleanTopic, rootDir })) {
    return { added: false, reason: "duplicate", slug: cleanSlug };
  }
  const entry = {
    id: `topic_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    slug: cleanSlug,
    topic: cleanTopic,
    priority: Number(priority) || 10,
    status: "queued",
    createdAt: new Date().toISOString(),
    error: null,
  };
  state.topics.push(entry);
  return { added: true, item: entry };
}

export function pickNextQueuedTopic(state) {
  const queued = (state.topics || []).filter((t) => t.status === "queued");
  queued.sort((a, b) => (a.priority ?? 10) - (b.priority ?? 10));
  return queued[0] || null;
}

export function findPrimaryThumbnail(jobDir) {
  const abDir = path.join(jobDir, "thumbnails_ab");
  if (fs.existsSync(abDir)) {
    const abFiles = fs
      .readdirSync(abDir)
      .filter((f) => /\.(jpe?g|png)$/i.test(f))
      .sort();
    if (abFiles.length > 0) {
      return {
        primary: path.join(abDir, abFiles[0]),
        abThumbnails: abFiles.map((f) => path.join(abDir, f)),
      };
    }
  }
  for (const name of ["thumbnail_16x9.jpg", "thumbnail_9x16.jpg", "thumbnail.jpg"]) {
    const p = path.join(jobDir, name);
    if (fs.existsSync(p)) {
      return { primary: p, abThumbnails: [p] };
    }
  }
  return { primary: null, abThumbnails: [] };
}

export function findReadyVideoInDir(jobDir) {
  const files = fs
    .readdirSync(jobDir)
    .filter((f) => f.endsWith(".mp4") && !f.includes("Preview"))
    .map((f) => ({
      name: f,
      full: path.join(jobDir, f),
      size: fs.statSync(path.join(jobDir, f)).size,
    }))
    .filter((f) => f.size > 100_000)
    .sort((a, b) => b.size - a.size);
  return files[0]?.full || null;
}

export function registerStockItem(state, { slug, topic = "", jobDir, videoPath = null, socialPackPath = null, thumbnailPath = null }) {
  const absJobDir = path.resolve(jobDir);
  if (!fs.existsSync(absJobDir)) {
    throw new Error(`Job directory not found: ${absJobDir}`);
  }
  const resolvedVideo = videoPath ? path.resolve(videoPath) : findReadyVideoInDir(absJobDir);
  if (!resolvedVideo || !fs.existsSync(resolvedVideo)) {
    throw new Error(`Rendered MP4 not found in ${absJobDir}`);
  }
  const resolvedSocial = socialPackPath
    ? path.resolve(socialPackPath)
    : path.join(absJobDir, "social_pack.json");
  if (!fs.existsSync(resolvedSocial)) {
    throw new Error(`social_pack.json not found in ${absJobDir}`);
  }

  const socialPack = JSON.parse(fs.readFileSync(resolvedSocial, "utf8"));
  const title = String(socialPack?.youtube?.title || slug || "Kok Iso Yo? #Shorts");
  const thumbInfo = findPrimaryThumbnail(absJobDir);
  const resolvedThumb = thumbnailPath ? path.resolve(thumbnailPath) : thumbInfo.primary;

  const cleanSlug = sanitizeSlug(slug || path.basename(absJobDir));
  const already = (state.stock || []).find((s) => s.slug === cleanSlug || s.jobDir === absJobDir);
  if (already) {
    return { added: false, reason: "already_in_stock", item: already };
  }

  const item = {
    id: `stock_${cleanSlug}_${Date.now()}`,
    slug: cleanSlug,
    title,
    topic: topic || title,
    jobDir: absJobDir,
    videoPath: resolvedVideo,
    socialPackPath: resolvedSocial,
    thumbnailPath: resolvedThumb,
    abThumbnails: thumbInfo.abThumbnails,
    status: "ready",
    createdAt: new Date().toISOString(),
    publishedAt: null,
    publishResult: null,
    error: null,
  };
  state.stock.push(item);
  return { added: true, item };
}

export function shouldProduceMore(state) {
  const cfg = state.config || DEFAULT_AUTOMATION_CONFIG;
  if (!cfg.autoProduceEnabled) {
    return { produce: false, reason: "autoProduceEnabled=false" };
  }
  const readyCount = (state.stock || []).filter((s) => s.status === "ready").length;
  const maxStock = Number(cfg.maxStock ?? 10);
  const resumeBelow = Number(cfg.resumeBelowStock ?? 5);

  if (readyCount >= maxStock) {
    state.productionPausedByStock = true;
    return { produce: false, reason: `stock_full (${readyCount}/${maxStock})`, readyCount };
  }
  if (state.productionPausedByStock && readyCount >= resumeBelow) {
    return {
      produce: false,
      reason: `paused_until_below_${resumeBelow} (ready=${readyCount})`,
      readyCount,
    };
  }
  state.productionPausedByStock = false;
  return { produce: true, reason: `stock_needed (ready=${readyCount}/${maxStock})`, readyCount };
}

export function defaultEditorialNotes() {
  return {
    schemaVersion: "1.0.0",
    blockedPublishSlugs: [],
    evaluationNotes: [],
    updatedAt: new Date().toISOString(),
  };
}

export function getEditorialNotesPath(statePath) {
  return path.join(path.dirname(statePath), "editorial_notes.json");
}

export function loadEditorialNotes(notesPath) {
  if (!notesPath || !fs.existsSync(notesPath)) {
    return defaultEditorialNotes();
  }
  try {
    const raw = JSON.parse(fs.readFileSync(notesPath, "utf8"));
    return {
      ...defaultEditorialNotes(),
      ...raw,
      blockedPublishSlugs: Array.isArray(raw.blockedPublishSlugs)
        ? [...new Set(raw.blockedPublishSlugs.map((s) => sanitizeSlug(s)).filter(Boolean))]
        : [],
      evaluationNotes: Array.isArray(raw.evaluationNotes) ? raw.evaluationNotes : [],
    };
  } catch {
    return defaultEditorialNotes();
  }
}

export function saveEditorialNotes(notesPath, notes) {
  fs.mkdirSync(path.dirname(notesPath), { recursive: true });
  notes.updatedAt = new Date().toISOString();
  atomicWriteFile(notesPath, JSON.stringify(notes, null, 2));
}

export function setStockItemStatus(state, { slug, status, reason = null }) {
  const norm = sanitizeSlug(slug);
  const item = (state.stock || []).find(
    (s) => sanitizeSlug(s.slug) === norm || String(s.slug || "").toLowerCase() === String(slug || "").toLowerCase()
  );
  if (!item) {
    return { ok: false, reason: `stock_not_found (${slug})` };
  }
  const prevStatus = item.status;
  item.status = status;
  if (reason !== null) {
    item.skipReason = reason;
  }
  return { ok: true, slug: item.slug, prevStatus, status: item.status, item };
}

export function canPublishToday(state, now = new Date(), blockedSlugs = []) {
  const cfg = state.config || DEFAULT_AUTOMATION_CONFIG;
  if (!cfg.autoPublishEnabled) {
    return { publish: false, reason: "autoPublishEnabled=false" };
  }
  const blockedSet = new Set((blockedSlugs || []).map((s) => sanitizeSlug(s)));
  const readyItems = (state.stock || []).filter(
    (s) => s.status === "ready" && !blockedSet.has(sanitizeSlug(s.slug))
  );
  if (readyItems.length === 0) {
    return { publish: false, reason: "no_ready_stock" };
  }
  const utcOffset = Number(cfg.utcOffsetHours ?? 7);
  const local = getLocalDateParts(now, utcOffset);
  const startHour = Number(cfg.publishWindowStartHourLocal ?? 8);
  if (local.hour < startHour) {
    return {
      publish: false,
      reason: `before_publish_window (localHour=${local.hour} < ${startHour})`,
    };
  }

  const publishedTodayList = (state.publishedHistory || []).filter((h) => {
    if (!h.publishedAt) return false;
    const d = getLocalDateParts(new Date(h.publishedAt), utcOffset);
    return d.dateKey === local.dateKey;
  });
  const publishedToday = publishedTodayList.length;

  const limit = Number(cfg.dailyPublishLimit ?? 3);
  if (publishedToday >= limit) {
    return {
      publish: false,
      reason: `daily_limit_reached (${publishedToday}/${limit} on ${local.dateKey})`,
    };
  }

  // Enforce spacing between uploads on the same day when dailyPublishLimit > 1 (avoids FB/IG burst spam)
  const minGapMinutes = Number(cfg.minPublishGapMinutes ?? 150);
  if (publishedToday > 0 && minGapMinutes > 0) {
    const latestMs = Math.max(
      ...publishedTodayList.map((h) => new Date(h.publishedAt).getTime()).filter(Number.isFinite)
    );
    const elapsedMin = Math.floor((now.getTime() - latestMs) / 60_000);
    if (elapsedMin < minGapMinutes) {
      return {
        publish: false,
        reason: `publish_cooldown (${elapsedMin}m < ${minGapMinutes}m gap; ${publishedToday}/${limit} today)`,
      };
    }
  }

  return { publish: true, nextItem: readyItems[0], dateKey: local.dateKey, publishedToday };
}

export function resolveConfiguredPlatforms(env = process.env) {
  const readiness = getPlatformReadiness(env);
  const platforms = [];
  if (readiness.youtube) platforms.push("youtube");
  if (readiness.facebook) platforms.push("facebook");
  if (readiness.instagram) platforms.push("instagram");
  return platforms.length > 0 ? platforms : ["youtube"];
}

const HEAVY_JOB_SUBDIRS = [
  "proof_stills",
  "proof_stills_v2",
  "preview_stills",
  "all_shots_check",
  "fixed_check",
  "qa",
  "audio_mix",
  "thumb_src",
  "frames",
];

function measurePathBytes(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const st = fs.lstatSync(targetPath);
  if (!st.isDirectory()) return st.size;
  let total = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    total += measurePathBytes(path.join(targetPath, entry.name));
  }
  return total;
}

/**
 * Removes heavy video/audio/render artifacts for an already-published episode
 * while preserving lightweight metadata, scripts, and thumbnails.
 */
export function cleanupPublishedEpisodeMedia({
  jobDir,
  slug = "",
  videoPath = null,
  rootDir = null,
} = {}) {
  if (!jobDir) {
    return { cleaned: false, reason: "missing_jobDir", freedBytes: 0, removedPaths: [] };
  }
  const absJobDir = path.resolve(jobDir);
  if (!fs.existsSync(absJobDir)) {
    return { cleaned: false, reason: "jobDir_not_found", freedBytes: 0, removedPaths: [] };
  }

  const removedPaths = [];
  let freedBytes = 0;
  const removeTarget = (targetPath) => {
    if (!targetPath || !fs.existsSync(targetPath)) return;
    const bytes = measurePathBytes(targetPath);
    fs.rmSync(targetPath, { recursive: true, force: true });
    freedBytes += bytes;
    removedPaths.push(targetPath);
  };

  for (const entry of fs.readdirSync(absJobDir)) {
    const isHeavyMp4 = entry.toLowerCase().endsWith(".mp4");
    const isRawVoiceover = /^voiceover.*\.(mp3|wav)$/i.test(entry);
    if (isHeavyMp4 || isRawVoiceover) {
      removeTarget(path.join(absJobDir, entry));
    }
  }

  if (videoPath) {
    const absVideo = path.resolve(videoPath);
    if (absVideo.startsWith(absJobDir + path.sep) && fs.existsSync(absVideo)) {
      removeTarget(absVideo);
    }
  }

  for (const sub of HEAVY_JOB_SUBDIRS) {
    removeTarget(path.join(absJobDir, sub));
  }

  const cleanSlug = sanitizeSlug(slug || path.basename(absJobDir));
  const resolvedRoot =
    rootDir ||
    (path.basename(path.dirname(absJobDir)) === "out"
      ? path.dirname(path.dirname(absJobDir))
      : null);
  if (resolvedRoot && cleanSlug) {
    removeTarget(path.join(path.resolve(resolvedRoot), "public", "episodes", cleanSlug));
  }

  return { cleaned: true, freedBytes, removedPaths };
}

export async function publishNextFromStock({
  statePath,
  env = process.env,
  dryRun = true,
  now = new Date(),
  fetchImpl = globalThis.fetch,
  force = false,
} = {}) {
  const state = loadQueueState(statePath);
  const cfg = state.config || DEFAULT_AUTOMATION_CONFIG;
  const editorialNotes = loadEditorialNotes(getEditorialNotesPath(statePath));
  const blockedSet = new Set(editorialNotes.blockedPublishSlugs || []);

  const check = force
    ? {
        publish: (state.stock || []).some(
          (s) => s.status === "ready" && !blockedSet.has(sanitizeSlug(s.slug))
        ),
        nextItem:
          (state.stock || []).find(
            (s) => s.status === "ready" && !blockedSet.has(sanitizeSlug(s.slug))
          ) || null,
        reason: "forced",
      }
    : canPublishToday(state, now, editorialNotes.blockedPublishSlugs);

  if (!check.publish || !check.nextItem) {
    return { ok: true, skipped: true, reason: check.reason };
  }

  const item = check.nextItem;
  if (!fs.existsSync(item.videoPath)) {
    item.status = "failed";
    item.error = `Video file missing: ${item.videoPath}`;
    saveQueueState(statePath, state);
    return { ok: false, skipped: false, error: item.error, item };
  }

  const socialPack = fs.existsSync(item.socialPackPath)
    ? JSON.parse(fs.readFileSync(item.socialPackPath, "utf8"))
    : { youtube: { title: item.title, description: item.topic } };

  const title = socialPack?.youtube?.title || item.title;
  const seoFilename = slugifyVideoFilename(title);
  const seoVideoPath = path.join(item.jobDir, seoFilename);
  if (!dryRun && item.videoPath !== seoVideoPath) {
    fs.copyFileSync(item.videoPath, seoVideoPath);
  }

  const utcOffset = Number(cfg.utcOffsetHours ?? 7);
  const minLead = Number(cfg.minLeadMinutes ?? 45);
  const slots = Array.isArray(cfg.publishSlotsLocal) && cfg.publishSlotsLocal.length > 0
    ? [...cfg.publishSlotsLocal.map(Number).filter(Number.isFinite)].sort((a, b) => a - b)
    : [Number(cfg.primeHourLocal ?? 19)];

  const jitterMinutes =
    cfg.enableHumanJitter === false
      ? 0
      : Math.floor(((item.slug.length * 17 + now.getUTCDate() * 7) % 25) - 10); // -10..+14 min organic variance
  const rawMinute = Number(cfg.primeMinuteLocal ?? 0) + jitterMinutes;
  const adjHourOffset = Math.floor(rawMinute / 60);
  const finalMinute = ((rawMinute % 60) + 60) % 60;

  // Pick the earliest configured slot today that still satisfies minLeadMinutes (falling back to tomorrow's first slot)
  const localNow = new Date(now.getTime() + utcOffset * 3600 * 1000);
  const minAllowedLocalMs = localNow.getTime() + minLead * 60 * 1000;
  let chosenSlotHour = slots[0];
  let foundTodaySlot = false;
  for (const sHour of slots) {
    const h = Math.min(23, Math.max(0, sHour + adjHourOffset));
    const candLocalMs = Date.UTC(
      localNow.getUTCFullYear(),
      localNow.getUTCMonth(),
      localNow.getUTCDate(),
      h,
      finalMinute,
      0,
      0
    );
    if (candLocalMs >= minAllowedLocalMs) {
      chosenSlotHour = sHour;
      foundTodaySlot = true;
      break;
    }
  }
  const finalHour = Math.min(23, Math.max(0, (foundTodaySlot ? chosenSlotHour : slots[0]) + adjHourOffset));

  const publishAt = computeNextPrimeTimeISO({
    now,
    utcOffsetHours: utcOffset,
    primeHourLocal: finalHour,
    primeMinuteLocal: finalMinute,
    minLeadMinutes: minLead,
  });

  const platforms = resolveConfiguredPlatforms(env);
  const portraitCoverPath = [
    path.join(item.jobDir, "thumbnail_9x16.jpg"),
    item.thumbnailPath,
  ].find((p) => p && fs.existsSync(p));

  const needsInstagramHost =
    !dryRun && platforms.includes("instagram") && !env.IG_PUBLIC_VIDEO_BASE_URL;
  const staticVideoPublicUrl = env.IG_PUBLIC_VIDEO_BASE_URL
    ? `${env.IG_PUBLIC_VIDEO_BASE_URL.replace(/\/+$/, "")}/${encodeURIComponent(item.slug)}/${encodeURIComponent(seoFilename)}`
    : dryRun && platforms.includes("instagram")
      ? `https://ephemeral-cloudflared.trycloudflare.com/${encodeURIComponent(seoFilename)}`
      : undefined;
  const staticCoverPublicUrl =
    env.IG_PUBLIC_VIDEO_BASE_URL && portraitCoverPath
      ? `${env.IG_PUBLIC_VIDEO_BASE_URL.replace(/\/+$/, "")}/${encodeURIComponent(item.slug)}/${encodeURIComponent(path.basename(portraitCoverPath))}`
      : dryRun && platforms.includes("instagram") && portraitCoverPath
        ? `https://ephemeral-cloudflared.trycloudflare.com/${encodeURIComponent(path.basename(portraitCoverPath))}`
        : undefined;

  if (!dryRun) {
    item.status = "publishing";
    saveQueueState(statePath, state);
  }

  try {
    const runPublish = async (resolvedVideoUrl, resolvedCoverUrl) =>
      publishToPlatforms({
        platforms,
        videoPath: dryRun ? item.videoPath : seoVideoPath,
        thumbnailPath: item.thumbnailPath || undefined,
        reelThumbnailPath: portraitCoverPath || item.thumbnailPath || undefined,
        videoPublicUrl: resolvedVideoUrl,
        coverPublicUrl: resolvedCoverUrl || undefined,
        socialPack,
        env,
        dryRun,
        fetchImpl,
        useYouTubeSop: true,
        unlistedFirst: true,
        waitForProcessing: true,
        publishAt,
        seoFilename,
      });

    const postResult = needsInstagramHost
      ? await withEphemeralCloudflareMedia(
          {
            filePath: seoVideoPath,
            publicFilename: seoFilename,
            coverPath: portraitCoverPath || null,
            coverFilename: portraitCoverPath ? path.basename(portraitCoverPath) : null,
            cloudflaredBin: env.CLOUDFLARED_BIN || "cloudflared",
            fetchImpl,
          },
          ({ videoUrl, coverUrl }) => runPublish(videoUrl, coverUrl)
        )
      : await runPublish(staticVideoPublicUrl, staticCoverPublicUrl);

    if (dryRun) {
      return {
        ok: postResult.ok,
        dryRun: true,
        skipped: false,
        slug: item.slug,
        seoFilename,
        publishAt,
        platforms,
        postResult,
      };
    }

    if (!postResult.ok) {
      item.status = "failed";
      item.error = JSON.stringify(postResult.results);
      saveQueueState(statePath, state);
      return { ok: false, dryRun: false, skipped: false, item, postResult };
    }

    const publishedAt = now.toISOString();
    item.status = "published";
    item.publishedAt = publishedAt;
    item.publishResult = postResult.results;
    item.error = null;

    state.publishedHistory.push({
      id: item.id,
      slug: item.slug,
      title,
      topic: item.topic,
      publishedAt,
      publishAt,
      youtubeUrl: postResult.results?.youtube?.url || null,
      platforms,
    });
    saveQueueState(statePath, state);

    const ytPublishFile = path.join(item.jobDir, "youtube_publish.json");
    atomicWriteFile(
      ytPublishFile,
      JSON.stringify(
        {
          ...(postResult.results?.youtube || {}),
          abThumbnails: item.abThumbnails || [],
        },
        null,
        2
      )
    );

    let cleanup = { cleaned: false, freedBytes: 0, removedPaths: [] };
    if (cfg.autoCleanupPublishedMedia !== false) {
      cleanup = cleanupPublishedEpisodeMedia({
        jobDir: item.jobDir,
        slug: item.slug,
        videoPath: item.videoPath,
      });
      item.mediaCleanedAt = publishedAt;
      item.freedBytes = cleanup.freedBytes;
      saveQueueState(statePath, state);
    }

    return {
      ok: true,
      dryRun: false,
      skipped: false,
      slug: item.slug,
      seoFilename,
      publishAt,
      postResult,
      cleanup,
    };
  } catch (err) {
    if (!dryRun) {
      item.status = "failed";
      item.error = err?.message || String(err);
      saveQueueState(statePath, state);
    }
    throw err;
  }
}
