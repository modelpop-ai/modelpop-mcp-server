#!/usr/bin/env node
/**
 * ModelPop AI — Official Model Context Protocol (MCP) Server (v1.1.14)
 * ====================================================================
 * Gives Claude Code, Cursor, Windsurf, Cline, and Claude Desktop direct access to
 * ModelPop AI's entire live frontier catalog (including every newly added model):
 * - Live catalog & pricing lookup (GET /api/pricing) — auto-discovers new models
 * - Image generation & editing (/v1/images/generations & /v1/images/edits): GPT Image 2.6,
 *   NanoBanana Pro/2.1/3, Seedream 5.5/5.0pro, Midjourney V9/V8.2/V7, and any future image model
 * - Midjourney REST (No Discord): sync V9 (4 pre-split PNGs/call, --hd 2K), V8.2 (--hd 2K), V7, or async 4-image grid
 * - Unified Async Video (/v1/videos): Meta Muse Video 2.0 (720P $0.032/s, 4-30s, 20 imgs/5 videos/5 audios),
 *   Seedance 2.6 (720p/1080p/4K, 4-30s) & 2.6-Flash, Kling 4.5 Preview (1080P, 4-45s, native audio),
 *   Sand AI Magi-2 (1080P, 4-30s), HappyWan (Wan 4, 4-45s), Seedance 2.5/2.0,
 *   MiniMax H3 (4-15s) / H3-Max (4-30s), Wan 3.0 / Prime, Grok Imagine Video 1.5, and any future video model
 * - Unified Task Poller: automatically polls /v1/videos/{task_id} & /generations/{task_id}
 *
 * Environment:
 *   MODELPOP_API_KEY   Required for generation tools (create at https://modelpop.dev)
 *   MODELPOP_BASE_URL  Optional override (default: https://modelpop.dev)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";

export const SERVER_VERSION = "1.1.14";
const BASE_URL = (process.env.MODELPOP_BASE_URL || "https://modelpop.dev").replace(/\/+$/, "");

const ASYNC_MIDJOURNEY_MODELS = new Set([
  "midjourney-imagine",
  "midjourney-imagine-fast",
  "midjourney-imagine-economy",
]);

const SEEDREAM_SIZES_BY_RESOLUTION = {
  "1K": {
    "1:1": "1024x1024",
    "16:9": "1344x768",
    "9:16": "768x1344",
    "4:3": "1152x896",
    "3:4": "896x1152",
    "3:2": "1248x832",
    "2:3": "832x1248",
  },
  "1.5K": {
    "1:1": "1536x1536",
    "16:9": "2048x1152",
    "9:16": "1152x2048",
    "4:3": "1792x1344",
    "3:4": "1344x1792",
    "3:2": "1872x1248",
    "2:3": "1248x1872",
  },
  "2K": {
    "1:1": "2048x2048",
    "16:9": "2560x1440",
    "9:16": "1440x2560",
    "4:3": "2304x1728",
    "3:4": "1728x2304",
    "3:2": "2496x1664",
    "2:3": "1664x2496",
  },
};

export function resolveSeedreamSize(size, resolution = "2K", aspectRatio = "") {
  const cleanSize = String(size || "").trim();
  if (cleanSize) return cleanSize;
  let normRes = String(resolution || "").trim().toUpperCase();
  if (!normRes || normRes === "AUTO" || normRes === "4K" || !SEEDREAM_SIZES_BY_RESOLUTION[normRes]) {
    normRes = "2K";
  }
  const ar = String(aspectRatio || "").trim();
  if (!ar || ar.toLowerCase() === "auto") return normRes;
  return SEEDREAM_SIZES_BY_RESOLUTION[normRes][ar] || normRes;
}

function getApiKey() {
  const key = (process.env.MODELPOP_API_KEY || "").trim();
  if (!key) {
    throw new Error(
      "MODELPOP_API_KEY environment variable is not set. Create an API key at https://modelpop.dev and pass it in your MCP server env."
    );
  }
  return key;
}

export function extractReadableDescription(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (text.startsWith("{") && text.endsWith("}")) {
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return String(parsed.en || parsed["zh-CN"] || Object.values(parsed)[0] || "").trim();
      }
    } catch {
      // fall back to raw string
    }
  }
  return text;
}

export function defaultVideoResolution(model) {
  const lower = String(model || "").trim().toLowerCase();
  if (lower.includes("muse-video-2")) return "720P";
  if (lower.includes("minimax-h3")) return "768P";
  if (lower === "magi-2" || lower.startsWith("kling-4.5") || lower.startsWith("kling4.5")) return "1080P";
  if (lower === "happywan" || /wan[.-]?[234]/.test(lower)) return "720P";
  return "720p";
}

function extractUrlString(raw, fieldName) {
  if (raw === undefined || raw === null) return "";
  if (typeof raw === "string") return raw.trim();
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const candidate =
      typeof raw.url === "string"
        ? raw.url
        : typeof raw.video_url?.url === "string"
          ? raw.video_url.url
          : typeof raw.audio_url?.url === "string"
            ? raw.audio_url.url
            : typeof raw.image_url?.url === "string"
              ? raw.image_url.url
              : null;
    if (candidate !== null) return candidate.trim();
  }
  throw new Error(`${fieldName} must contain URL strings (or { url } objects), got invalid entry.`);
}

function collectUniqueUrls(fieldName, ...sources) {
  const out = [];
  const seen = new Set();
  for (const src of sources) {
    if (src === undefined || src === null) continue;
    const items = Array.isArray(src) ? src : [src];
    for (const raw of items) {
      const clean = extractUrlString(raw, fieldName);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function buildVideoPayload({
  model,
  prompt,
  duration = 5,
  resolution,
  aspect_ratio,
  image_url,
  last_frame_url,
  reference_images,
  audio_url,
  audio_urls,
  reference_audios,
  audios: extraAudios,
  video_url,
  video_urls,
  videos: extraVideos,
  reference_videos,
  generate_audio,
}) {
  const cleanModel = String(model || "").trim();
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanModel || !cleanPrompt) {
    throw new Error("Both model and prompt are required.");
  }

  const lower = cleanModel.toLowerCase();
  const isMuseVideo2 = lower.includes("muse-video-2");
  const isSeedance26 = lower === "seedance-2.6" || lower === "seedance-2.6-flash";
  const isKling45 = lower.startsWith("kling-4.5") || lower.startsWith("kling4.5");
  const isHappyWan = lower === "happywan";
  const isMagi2 = lower === "magi-2";
  const isMiniMaxH3 = lower.includes("minimax-h3");
  const isSeedance = !isSeedance26 && lower.includes("seedance");
  const isWan3 = /wan[.-]?[23]/.test(lower);
  const isGrok = lower.includes("grok");

  const effectiveRes = (resolution || "").trim() || defaultVideoResolution(cleanModel);
  const ar = (aspect_ratio || "").trim();
  const cleanRatio = ar && ar.toLowerCase() !== "auto" ? ar : "";

  const refs = Array.isArray(reference_images)
    ? reference_images.map((u) => extractUrlString(u, "reference_images")).filter(Boolean)
    : [];
  const audios = collectUniqueUrls("audio_urls", audio_url, audio_urls, reference_audios, extraAudios);
  const videos = collectUniqueUrls("video_urls", video_url, video_urls, extraVideos, reference_videos);
  const firstFrame = extractUrlString(image_url, "image_url");
  const lastFrame = extractUrlString(last_frame_url, "last_frame_url");

  const payload = {
    model: cleanModel,
    prompt: cleanPrompt,
  };

  if (isMuseVideo2) {
    if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
      throw new Error(
        "Meta Muse Video 2.0 (muse-video-2) requires an integer duration between 4 and 30 seconds (auto/-1 is not supported)."
      );
    }
    if (effectiveRes.toUpperCase() !== "720P") {
      throw new Error(`Meta Muse Video 2.0 (muse-video-2) supports 720P resolution only (got ${effectiveRes}).`);
    }
    const allowedMuseRatios = new Set(["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"]);
    if (cleanRatio && cleanRatio.toLowerCase() !== "adaptive" && !allowedMuseRatios.has(cleanRatio)) {
      throw new Error(
        `Meta Muse Video 2.0 (muse-video-2) supports aspect ratios 16:9, 9:16, 1:1, 4:3, 3:4, or 21:9 (got ${cleanRatio}; 9:21 is not supported).`
      );
    }
    const uniqueRefs = [...new Set(refs)];
    const uniqueVideos = [...new Set(videos)];
    const uniqueAudios = [...new Set(audios)];
    for (const candidate of [firstFrame, lastFrame, ...uniqueRefs, ...uniqueVideos, ...uniqueAudios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(
          "Meta Muse Video 2.0 (muse-video-2) requires public https:// media URLs (inline data: URIs and non-HTTPS URLs are not supported)."
        );
      }
    }
    if (lastFrame && !firstFrame) {
      throw new Error("Meta Muse Video 2.0 (muse-video-2) requires image_url (first_frame) when last_frame_url is set.");
    }
    if (lastFrame && generate_audio === false) {
      throw new Error(
        "Meta Muse Video 2.0 (muse-video-2) requires generate_audio=true when last_frame_url is set (silent first+last frame is not supported). Set generate_audio=true or omit it."
      );
    }
    if (uniqueRefs.length > 20) {
      throw new Error("Meta Muse Video 2.0 (muse-video-2) supports at most 20 reference images.");
    }
    if (uniqueVideos.length > 5) {
      throw new Error("Meta Muse Video 2.0 (muse-video-2) supports at most 5 reference videos.");
    }
    if (uniqueAudios.length > 5) {
      throw new Error("Meta Muse Video 2.0 (muse-video-2) supports at most 5 reference audios.");
    }
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = "720P";
    if (cleanRatio && cleanRatio.toLowerCase() !== "adaptive") payload.aspect_ratio = cleanRatio;
    if (typeof generate_audio === "boolean") {
      payload.generate_audio = generate_audio;
    } else if (lastFrame) {
      payload.generate_audio = true;
    }
    if (firstFrame) payload.first_frame = firstFrame;
    if (lastFrame) payload.last_frame = lastFrame;
    if (uniqueRefs.length > 0) payload.images = uniqueRefs;
    if (uniqueVideos.length > 0) payload.videos = uniqueVideos;
    if (uniqueAudios.length > 0) payload.audios = uniqueAudios;
    return payload;
  }

  if (isSeedance26) {
    const isFlash = lower === "seedance-2.6-flash";
    const maxImgs = isFlash ? 10 : 30;
    const maxVids = isFlash ? 5 : 10;
    const maxAuds = isFlash ? 5 : 10;
    if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
      throw new Error(`${cleanModel} requires an integer duration between 4 and 30 seconds (auto/-1 is not supported).`);
    }
    if (generate_audio === false) {
      throw new Error(`${cleanModel} always generates native 44.1kHz stereo audio (generate_audio=false is not supported).`);
    }
    const normRes = effectiveRes.toLowerCase();
    const allowedRes = isFlash ? ["720p", "1080p"] : ["720p", "1080p", "4k"];
    if (!allowedRes.includes(normRes)) {
      throw new Error(`${cleanModel} supports ${allowedRes.join("/")} only (got ${effectiveRes}).`);
    }
    if (lastFrame && !firstFrame) {
      throw new Error(`${cleanModel} requires image_url (first_frame) whenever last_frame_url is provided.`);
    }
    if (lastFrame && (refs.length > 0 || videos.length > 0)) {
      throw new Error(`${cleanModel} does not allow mixing first/last frame with reference_images or reference videos.`);
    }
    for (const candidate of [firstFrame, lastFrame, ...refs, ...videos, ...audios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(`${cleanModel} requires public https:// media URLs (inline data: URIs and non-HTTPS URLs are not supported).`);
      }
    }
    if (videos.length > maxVids) {
      throw new Error(`${cleanModel} supports at most ${maxVids} reference videos.`);
    }
    if (audios.length > maxAuds) {
      throw new Error(`${cleanModel} supports at most ${maxAuds} reference audios.`);
    }
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = normRes;
    if (cleanRatio) payload.aspect_ratio = cleanRatio;
    if (lastFrame) {
      payload.first_frame = firstFrame;
      payload.last_frame = lastFrame;
    } else if (firstFrame || refs.length > 0) {
      const allImgs = [...new Set([firstFrame, ...refs].filter(Boolean))];
      if (allImgs.length > maxImgs) {
        throw new Error(`${cleanModel} supports at most ${maxImgs} reference images.`);
      }
      payload.images = allImgs;
    }
    if (videos.length > 0) {
      payload.videos = videos;
    }
    if (audios.length > 0) {
      payload.audios = audios;
    }
    return payload;
  }

  if (isKling45) {
    if (cleanPrompt.length > 2500) {
      throw new Error("Kling 4.5 Preview (kling-4.5-preview) prompt must be at most 2500 characters.");
    }
    if (!Number.isInteger(duration) || duration < 4 || duration > 45) {
      throw new Error("Kling 4.5 Preview (kling-4.5-preview) requires an integer duration between 4 and 45 seconds.");
    }
    if (generate_audio === false) {
      throw new Error("Kling 4.5 Preview always generates native 44.1kHz stereo audio (generate_audio=false is not supported).");
    }
    if (audios.length > 0 || videos.length > 0) {
      throw new Error("Kling 4.5 Preview supports text, first frame, and start/end frame images only (reference audio/video is not supported).");
    }
    if (effectiveRes.toUpperCase() !== "1080P") {
      throw new Error(`Kling 4.5 Preview (kling-4.5-preview) supports 1080P resolution only (got ${effectiveRes}).`);
    }
    if (lastFrame && !firstFrame) {
      throw new Error("Kling 4.5 Preview requires image_url (start_image_url) whenever last_frame_url is provided.");
    }
    for (const candidate of [firstFrame, lastFrame, ...refs]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error("Kling 4.5 Preview requires public https:// image URLs (inline data: URIs and non-HTTPS URLs are not supported).");
      }
    }
    let startImg = firstFrame;
    let endImg = lastFrame;
    for (const u of refs) {
      if (u === startImg || u === endImg) continue;
      if (!startImg) startImg = u;
      else if (!endImg) endImg = u;
      else throw new Error("Kling 4.5 Preview supports at most 2 images (start frame + end frame).");
    }
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = "1080P";
    if (cleanRatio) payload.aspect_ratio = cleanRatio;
    if (startImg) payload.start_image_url = startImg;
    if (endImg) payload.end_image_url = endImg;
    return payload;
  }

  if (isMagi2) {
    const uniqueVideos = [...new Set(videos)];
    const uniqueAudios = [...new Set(audios)];
    for (const candidate of [firstFrame, lastFrame, ...refs, ...uniqueVideos, ...uniqueAudios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(
          "Sand AI MAGI-2 (magi-2) requires public https:// media URLs (inline data: URIs and non-HTTPS URLs are not supported)."
        );
      }
    }
    if (uniqueVideos.length > 5) {
      throw new Error("Sand AI MAGI-2 (magi-2) supports at most 5 reference videos.");
    }
    if (uniqueAudios.length > 5) {
      throw new Error("Sand AI MAGI-2 (magi-2) supports at most 5 reference audios.");
    }
    if (!Number.isInteger(duration) || duration < 4 || duration > 30) {
      throw new Error(
        "Sand AI MAGI-2 (magi-2) requires an integer duration between 4 and 30 seconds (auto/-1 is not supported)."
      );
    }
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = "1080P";
    if (cleanRatio) payload.ratio = cleanRatio;
    if (typeof generate_audio === "boolean") payload.generate_audio = generate_audio;
    if (firstFrame || lastFrame) {
      const imgs = [];
      if (firstFrame) imgs.push({ url: firstFrame, role: "first_frame" });
      if (lastFrame) imgs.push({ url: lastFrame, role: "last_frame" });
      for (const u of refs) {
        if (imgs.length >= 10) break;
        imgs.push({ url: u, role: "reference_image" });
      }
      payload.images = imgs;
    } else if (refs.length > 0) {
      payload.images = refs.slice(0, 10);
    }
    if (uniqueVideos.length > 0) {
      payload.videos = uniqueVideos;
    }
    if (uniqueAudios.length > 0) {
      payload.audios = uniqueAudios;
    }
    return payload;
  }

  if (isHappyWan) {
    if (!Number.isInteger(duration) || duration < 4 || duration > 45) {
      throw new Error(
        "HappyWan (happywan) requires an integer duration between 4 and 45 seconds (auto/-1 is not supported)."
      );
    }
    const normRes = effectiveRes.toUpperCase();
    if (!["480P", "720P", "1080P"].includes(normRes)) {
      throw new Error(`HappyWan (happywan) supports 480P, 720P, or 1080P resolution only (got ${effectiveRes}).`);
    }
    if (lastFrame && !firstFrame) {
      throw new Error("HappyWan (happywan) requires image_url (first_frame) whenever last_frame_url is provided.");
    }
    const uniqueRefs = [...new Set(refs)];
    for (const candidate of [firstFrame, lastFrame, ...uniqueRefs, ...videos, ...audios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(
          "HappyWan (happywan) requires public https:// media URLs (inline data: URIs and non-HTTPS URLs are not supported)."
        );
      }
    }
    const frameSet = new Set([firstFrame, lastFrame].filter(Boolean));
    if (frameSet.size > 0) {
      if (videos.length > 0 || audios.length > 0) {
        throw new Error("HappyWan cannot mix image_url/last_frame_url with reference video_urls or audio_urls.");
      }
      const extraRefs = uniqueRefs.filter((u) => !frameSet.has(u));
      if (extraRefs.length > 0) {
        throw new Error(
          "HappyWan cannot mix image_url/last_frame_url with different reference_images URLs. Use either first/last frames OR reference_images."
        );
      }
    } else if (uniqueRefs.length > 50) {
      throw new Error("HappyWan (happywan) supports at most 50 reference images.");
    }
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = normRes;
    if (cleanRatio) payload.ratio = cleanRatio;
    if (typeof generate_audio === "boolean") payload.audio = generate_audio;
    payload.output_format = "mp4";
    if (firstFrame) payload.first_frame = firstFrame;
    if (lastFrame) payload.last_frame = lastFrame;
    if (frameSet.size === 0) {
      if (uniqueRefs.length > 0) payload.reference_images = uniqueRefs;
      if (videos.length > 0) payload.videos = videos;
      if (audios.length > 0) payload.audios = audios;
    }
    return payload;
  }

  if (isSeedance) {
    const maxDur = lower.includes("1.5") || lower.includes("1.0") ? 12 : lower.includes("2.0") ? 15 : 30;
    if (!Number.isInteger(duration) || (duration !== -1 && (duration < 4 || duration > maxDur))) {
      throw new Error(
        `${cleanModel} requires an integer duration between 4 and ${maxDur} seconds (or -1 for auto).`
      );
    }
    if (lastFrame && !firstFrame) {
      throw new Error(`${cleanModel} requires image_url (first_frame) whenever last_frame_url is provided.`);
    }
    for (const candidate of [...videos, ...audios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(`${cleanModel} requires public https:// reference video/audio URLs.`);
      }
    }
    if (lastFrame && (videos.length > 0 || audios.length > 0)) {
      throw new Error(
        `${cleanModel} does not allow mixing first/last frame with reference video_urls or audio_urls.`
      );
    }
    if (videos.length > 3) {
      throw new Error(`${cleanModel} supports at most 3 reference videos.`);
    }
    if (audios.length > 3) {
      throw new Error(`${cleanModel} supports at most 3 reference audios.`);
    }
    const normRes = effectiveRes.toLowerCase();
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = normRes;
    const meta = { resolution: normRes };
    if (cleanRatio) {
      payload.aspect_ratio = cleanRatio;
      meta.ratio = cleanRatio;
    }
    if (typeof generate_audio === "boolean") {
      payload.generate_audio = generate_audio;
      meta.generate_audio = generate_audio;
    }
    // Never send input_reference alongside metadata.content or multi-image arrays.
    if (lastFrame) {
      const content = [
        { type: "image_url", image_url: { url: firstFrame }, role: "first_frame" },
        { type: "image_url", image_url: { url: lastFrame }, role: "last_frame" },
      ];
      const frameUrls = new Set([firstFrame, lastFrame]);
      for (const url of [...new Set(refs)]) {
        if (!frameUrls.has(url)) {
          content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
        }
      }
      meta.content = content;
    } else if (firstFrame || refs.length > 0) {
      const allImgs = [...new Set([firstFrame, ...refs].filter(Boolean))];
      if (allImgs.length === 1) {
        payload.input_reference = allImgs[0];
        payload.images = allImgs;
      } else if (allImgs.length > 1) {
        payload.images = allImgs;
      }
    }
    if (videos.length > 0) {
      payload.videos = videos;
    }
    if (audios.length > 0) {
      payload.audio_urls = audios;
      const audItems = audios.map((url) => ({
        type: "audio_url",
        audio_url: { url },
        role: "reference_audio",
      }));
      meta.content = Array.isArray(meta.content) ? [...meta.content, ...audItems] : audItems;
    }
    payload.metadata = meta;
    return payload;
  }

  if (isMiniMaxH3) {
    const isH3Max = lower.includes("h3-max") || lower.includes("h3_max");
    const maxDur = isH3Max ? 30 : 15;
    if (!Number.isInteger(duration) || duration < 4 || duration > maxDur) {
      throw new Error(`${cleanModel} requires an integer duration between 4 and ${maxDur} seconds.`);
    }
    const normRes = effectiveRes.toUpperCase();
    const allowedH3Res = isH3Max ? ["768P", "1080P", "2K", "4K"] : ["768P", "1080P", "2K"];
    if (!allowedH3Res.includes(normRes)) {
      const hint = !isH3Max && normRes === "4K" ? " (use MiniMax-H3-Max for 4K)" : "";
      throw new Error(`${cleanModel} supports ${allowedH3Res.join(", ")} resolution only${hint} (got ${effectiveRes}).`);
    }
    for (const candidate of [...videos, ...audios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(`${cleanModel} requires public https:// reference video/audio URLs.`);
      }
    }
    if (!isH3Max && videos.length > 0) {
      throw new Error(
        "MiniMax-H3 does not support reference video_urls (use MiniMax-H3-Max for reference video input)."
      );
    }
    payload.duration = duration;
    payload.seconds = String(duration);
    payload.resolution = normRes;
    const meta = {};
    if (cleanRatio) {
      payload.ratio = cleanRatio;
      meta.ratio = cleanRatio;
    }
    if (firstFrame && !lastFrame && refs.length === 0 && videos.length === 0 && audios.length === 0) {
      payload.input_reference = firstFrame;
    } else if (firstFrame || lastFrame || refs.length > 0 || videos.length > 0 || audios.length > 0) {
      const content = [];
      let imgCount = 0;
      if (firstFrame) {
        content.push({ type: "image_url", image_url: { url: firstFrame }, role: "first_frame" });
        imgCount++;
      }
      if (lastFrame && imgCount < 9) {
        content.push({ type: "image_url", image_url: { url: lastFrame }, role: "last_frame" });
        imgCount++;
      }
      for (const url of refs) {
        if (imgCount >= 9) break;
        content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
        imgCount++;
      }
      for (const url of videos) {
        content.push({ type: "video_url", video_url: { url } });
      }
      for (const url of audios) {
        content.push({ type: "audio_url", audio_url: { url }, role: "reference_audio" });
      }
      meta.content = content;
    }
    if (Object.keys(meta).length > 0) {
      payload.metadata = meta;
    }
    return payload;
  }

  if (isWan3) {
    for (const candidate of [...videos, ...audios]) {
      if (candidate && !/^https:\/\//i.test(candidate)) {
        throw new Error(`${cleanModel} requires public https:// reference video/audio URLs.`);
      }
    }
    if ((firstFrame || lastFrame) && (refs.length > 0 || videos.length > 0 || audios.length > 0)) {
      throw new Error(
        "wan3.0-video does not allow mixing image_url/last_frame_url with reference_images, video_urls, or audio_urls; use either first/last frames or reference media."
      );
    }
    if (lastFrame && !firstFrame) {
      throw new Error("wan3.0-video requires image_url (first_frame) whenever last_frame_url is provided.");
    }
    if (videos.length > 5) {
      throw new Error("wan3.0-video supports at most 5 reference videos.");
    }
    if (audios.length > 5) {
      throw new Error("wan3.0-video supports at most 5 reference audios.");
    }
    if (duration !== 0) {
      payload.duration = duration;
      payload.seconds = String(duration);
    }
    payload.resolution = effectiveRes.toUpperCase();
    if (cleanRatio) payload.ratio = cleanRatio;
    if (typeof generate_audio === "boolean") payload.audio = generate_audio;
    if (firstFrame && !lastFrame && refs.length === 0 && videos.length === 0 && audios.length === 0) {
      payload.input_reference = firstFrame;
    } else if (firstFrame || lastFrame || refs.length > 0 || videos.length > 0 || audios.length > 0) {
      const allImgs = [firstFrame, lastFrame, ...refs].filter(Boolean);
      const media = [];
      if (firstFrame) media.push({ type: "first_frame", url: firstFrame });
      if (lastFrame) media.push({ type: "last_frame", url: lastFrame });
      for (const url of refs) media.push({ type: "reference_image", url });
      for (const url of videos) media.push({ type: "reference_video", url });
      for (const url of audios) media.push({ type: "reference_audio", url });
      if (allImgs.length > 0) payload.images = allImgs;
      if (videos.length > 0) payload.video_urls = videos;
      if (audios.length > 0) payload.audio_urls = audios;
      payload.metadata = { input: { media } };
    }
    return payload;
  }

  if (isGrok) {
    if (videos.length > 0 || audios.length > 0) {
      throw new Error("Grok Imagine Video does not support reference video_urls or audio_urls (images only).");
    }
    const normRes = effectiveRes.toLowerCase();
    if (duration > 0) {
      payload.duration = duration;
      payload.seconds = String(duration);
    }
    payload.resolution = normRes;
    if (cleanRatio && cleanRatio.toLowerCase() !== "adaptive") {
      payload.aspect_ratio = cleanRatio;
    }
    if (typeof generate_audio === "boolean") payload.generate_audio = generate_audio;
    if (refs.length > 0) {
      if (normRes === "1080p") {
        throw new Error("Grok Imagine Video reference-to-video supports 480p or 720p (not 1080p).");
      }
      payload.reference_images = [firstFrame, lastFrame, ...refs].filter(Boolean);
    } else if (firstFrame && lastFrame) {
      payload.image = firstFrame;
      payload.last_frame = lastFrame;
    } else if (firstFrame) {
      payload.image = firstFrame;
    } else if (lastFrame) {
      payload.last_frame = lastFrame;
    }
    return payload;
  }

  // Universal fallback for future new video models (never duplicate image #1)
  for (const candidate of [...videos, ...audios]) {
    if (candidate && !/^https:\/\//i.test(candidate)) {
      throw new Error(`${cleanModel} requires public https:// reference video/audio URLs.`);
    }
  }
  if (duration > 0) {
    payload.duration = duration;
    payload.seconds = String(duration);
  }
  payload.resolution = effectiveRes;
  if (cleanRatio) payload.aspect_ratio = cleanRatio;
  if (typeof generate_audio === "boolean") payload.generate_audio = generate_audio;
  const allImgs = [firstFrame, lastFrame, ...refs].filter(Boolean);
  if (allImgs.length === 1) {
    payload.input_reference = allImgs[0];
  } else if (allImgs.length > 1) {
    payload.images = allImgs;
  }
  if (videos.length > 0) {
    payload.videos = videos;
  }
  if (audios.length > 0) {
    payload.audios = audios;
  }
  return payload;
}

function inspectMjFlag(prompt, flagNames) {
  const tokens = String(prompt || "").split(/[\s,;]+/).filter(Boolean);
  let present = false;
  let active = false;
  for (const raw of tokens) {
    const low = raw.toLowerCase();
    for (const name of flagNames) {
      const prefix = `--${name}`;
      if (low === prefix) {
        present = true;
        active = true;
      } else if (low.startsWith(`${prefix}=`)) {
        present = true;
        const val = low.slice(prefix.length + 1).trim();
        active = !["false", "0", "no", "off"].includes(val);
      }
    }
  }
  return { present, active };
}

function hasActiveMjFlag(prompt, flagNames) {
  return inspectMjFlag(prompt, flagNames).active;
}

function inferMjAspectRatioFromSize(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width === height) {
    return "";
  }
  const ratio = width / height;
  const canonical = [
    ["16:9", 16 / 9],
    ["9:16", 9 / 16],
    ["21:9", 21 / 9],
    ["9:21", 9 / 21],
    ["3:2", 3 / 2],
    ["2:3", 2 / 3],
    ["4:3", 4 / 3],
    ["3:4", 3 / 4],
    ["5:4", 5 / 4],
    ["4:5", 4 / 5],
  ];
  for (const [label, target] of canonical) {
    if (Math.abs(ratio - target) / target <= 0.025) {
      return label;
    }
  }
  const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
  const g = gcd(Math.round(width), Math.round(height)) || 1;
  return `${Math.round(width) / g}:${Math.round(height) / g}`;
}

export function buildImagePayload({
  model,
  prompt,
  size,
  aspect_ratio,
  resolution,
  image,
  images,
  n = 1,
}) {
  const cleanModel = String(model || "").trim();
  const cleanPrompt = String(prompt || "").trim();
  if (!cleanModel || !cleanPrompt) {
    throw new Error("Both model and prompt are required.");
  }
  const lower = cleanModel.toLowerCase();
  const cleanImage = String(image || "").trim();
  const extraImages = Array.isArray(images)
    ? images.map((u) => String(u || "").trim()).filter(Boolean)
    : [];
  const referenceImages = [...new Set([cleanImage, ...extraImages].filter(Boolean))];
  if (referenceImages.length > 14) {
    throw new Error(`${cleanModel} supports at most 14 reference images per request.`);
  }
  const isAsyncMj = ASYNC_MIDJOURNEY_MODELS.has(lower);
  const isSyncMj = lower.startsWith("midjourney-imagine-") && !isAsyncMj;
  const isMj = isAsyncMj || isSyncMj;
  const isSeedream = lower.includes("seedream");
  const isUnifiedClarity = lower.startsWith("gpt-image-2") || lower.startsWith("nano-banana");

  const normRes = String(resolution || "").trim().toUpperCase();
  const sizeMatch = /^\s*(\d{3,5})\s*[xX*×]\s*(\d{3,5})\s*$/.exec(String(size || ""));
  const sizeW = sizeMatch ? Number(sizeMatch[1]) : 0;
  const sizeH = sizeMatch ? Number(sizeMatch[2]) : 0;
  const sizeMaxSide = sizeMatch ? Math.max(sizeW, sizeH) : 0;

  if (isSyncMj && Number(n) !== 1 && Number(n) !== 4) {
    throw new Error(`${cleanModel} returns 4 standalone PNGs per call (omit n or set n=1 / n=4).`);
  }

  if (lower === "midjourney-imagine-v7") {
    const badFlags = [];
    if (hasActiveMjFlag(cleanPrompt, ["hd"])) badFlags.push("--hd");
    if (hasActiveMjFlag(cleanPrompt, ["4k", "uhd"])) badFlags.push("--4k");
    for (const flag of ["--cref", "--stop"]) {
      if (new RegExp(`(?:^|[\\s,;])${flag.replace("-", "\\-")}(?:=[^\\s,;]+)?(?:$|[\\s,;])`, "i").test(cleanPrompt)) {
        badFlags.push(flag);
      }
    }
    if ((normRes === "2K" || normRes === "4K") && !badFlags.includes("--hd")) {
      badFlags.push(`--hd (resolution=${normRes})`);
    }
    if (sizeMaxSide >= 1800 && !badFlags.includes("--hd")) {
      badFlags.push(`--hd (size=${size})`);
    }
    if (badFlags.length > 0) {
      throw new Error(
        `midjourney-imagine-v7 does not support ${badFlags.join(", ")} (HTTP 400 at $0 charge). Remove unsupported flags/2K/4K resolution or switch to midjourney-imagine-v9 or midjourney-imagine-v8.2.`
      );
    }
  }
  if (lower === "midjourney-imagine-v9" || lower === "midjourney-imagine-v8.2") {
    const sizeIs4k = sizeMaxSide >= 3200;
    if (
      normRes === "4K" ||
      hasActiveMjFlag(cleanPrompt, ["4k", "uhd"]) ||
      /4k|uhd/i.test(String(size || "")) ||
      sizeIs4k
    ) {
      throw new Error(
        `${cleanModel} supports 1K (default) and 2K (--hd) only; 4K / >=3200px output is not supported.`
      );
    }
    const hdFlag = inspectMjFlag(cleanPrompt, ["hd"]);
    if (normRes === "1K" && (sizeMaxSide >= 1800 || hdFlag.active)) {
      throw new Error(`${cleanModel} has conflicting resolution (1K) and 2K/--hd parameters.`);
    }
    if ((normRes === "2K" || (sizeMaxSide >= 1800 && sizeMaxSide < 3200)) && hdFlag.present && !hdFlag.active) {
      throw new Error(`${cleanModel} has conflicting resolution/size (2K) and disabled --hd flag.`);
    }
  }
  if (isSyncMj) {
    const maxMjRefs = 4;
    if (referenceImages.length > maxMjRefs) {
      throw new Error(`${cleanModel} supports at most ${maxMjRefs} reference image URL(s).`);
    }
  }
  if (isAsyncMj && referenceImages.length > 0) {
    throw new Error(
      `Async ${cleanModel} (/generations) does not support reference images. Switch to midjourney-imagine-v9 or midjourney-imagine-v8.2 for image/style references.`
    );
  }
  if (isSeedream && Number(n) !== 1) {
    throw new Error(`${cleanModel} requires n=1.`);
  }

  let endpoint = "/v1/images/generations";
  if (isAsyncMj) {
    endpoint = "/generations";
  } else if (!isMj && referenceImages.length > 0) {
    endpoint = "/v1/images/edits";
  }

  let effectivePrompt = cleanPrompt;
  if (isMj) {
    const cleanAr = aspect_ratio && aspect_ratio.trim() && aspect_ratio.trim().toLowerCase() !== "auto"
      ? aspect_ratio.trim()
      : inferMjAspectRatioFromSize(sizeW, sizeH);
    if (cleanAr && !/(?:^|[\s,;])--(?:ar|aspect)(?:=[^\s,;]+)?(?:$|[\s,;])/i.test(effectivePrompt)) {
      effectivePrompt = `${effectivePrompt} --ar ${cleanAr}`;
    }
    if (
      isSyncMj &&
      lower !== "midjourney-imagine-v7" &&
      (normRes === "2K" || (sizeMaxSide >= 1800 && sizeMaxSide < 3200)) &&
      !hasActiveMjFlag(effectivePrompt, ["hd"])
    ) {
      effectivePrompt = `${effectivePrompt} --hd`;
    }
  }

  const body = { model: cleanModel, prompt: effectivePrompt };
  if (isSeedream) {
    body.size = resolveSeedreamSize(size, resolution, aspect_ratio);
    body.n = 1;
  } else if (!isMj) {
    body.n = n;
    if (size && size.trim()) body.size = size.trim();
    if (aspect_ratio && aspect_ratio.trim() && aspect_ratio.trim().toLowerCase() !== "auto") {
      body.aspect_ratio = aspect_ratio.trim();
    }
    if (resolution && resolution.trim() && resolution.trim().toLowerCase() !== "auto") {
      const cleanRes = resolution.trim();
      body.resolution = cleanRes;
      if (isUnifiedClarity) {
        body.imageSize = cleanRes;
        body.quality = cleanRes;
      }
    }
  } else if (isAsyncMj) {
    body.n = 1;
  }

  const useMultipart = !isMj && !isSeedream && referenceImages.length > 0;
  if (referenceImages.length > 0 && !useMultipart) {
    if (isSyncMj && referenceImages.length > 1) {
      body.images = referenceImages;
    } else {
      body.image = referenceImages.length === 1 ? referenceImages[0] : referenceImages;
    }
  }

  return {
    endpoint,
    body,
    useMultipart,
    referenceImage: referenceImages[0] || "",
    referenceImages,
    isAsyncMj,
    isMj,
  };
}

async function apiRequest(path, { method = "GET", body, formData, auth = true, timeoutMs = 120_000 } = {}) {
  const headers = { Accept: "application/json", "User-Agent": `modelpop-mcp-server/${SERVER_VERSION}` };
  if (auth) {
    headers.Authorization = `Bearer ${getApiKey()}`;
  }
  let requestBody;
  if (formData !== undefined) {
    requestBody = formData;
  } else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    requestBody = JSON.stringify(body);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: requestBody,
      signal: controller.signal,
    });
    const text = await resp.text();
    let parsed = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw text
    }
    if (!resp.ok) {
      const msg = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
      const err = new Error(`ModelPop API HTTP ${resp.status} on ${method} ${path}: ${msg.slice(0, 600)}`);
      err.status = resp.status;
      throw err;
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

export function createServer() {
  const server = new McpServer({
    name: "modelpop-mcp-server",
    version: SERVER_VERSION,
  });

  // 1. Live Pricing & Catalog Lookup (no API key required — auto-discovers every new model)
  server.tool(
    "modelpop_list_models",
    "List all currently enabled frontier text, image, and video models (including Midjourney V9 / midjourney-imagine-v9, Meta Muse Video 2.0 / muse-video-2, Claude Fable 5.2 / Opus 5.6 / Sonnet 5.6, GPT-6.3 Astra, Seedance 2.6 / 2.6-Flash, Kling 4.5 Preview, Sand AI Magi-2, HappyWan / Wan 4, Seedance 2.5, MiniMax-H3, Nano Banana 3, GPT Image 2.6, and all newly added models) with live pricing metadata from ModelPop AI (https://modelpop.dev/api/pricing). Does not require an API key.",
    {
      query: z
        .string()
        .optional()
        .describe("Optional case-insensitive substring filter (e.g. 'muse-video-2', 'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'seedance-2.6', 'kling', 'magi-2', 'happywan', 'nano-banana-3', 'midjourney', 'minimax', 'wan', 'claude', 'gpt-image')."),
    },
    {
      title: "List ModelPop AI Models & Live Pricing",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ query }) => {
      const res = await apiRequest("/api/pricing", { auth: false, timeoutMs: 20_000 });
      const rows = Array.isArray(res?.data) ? res.data : [];
      const q = (query || "").trim().toLowerCase();
      const filtered = q
        ? rows.filter((m) => {
            const name = String(m.model_name || "").toLowerCase();
            const desc = extractReadableDescription(m.description).toLowerCase();
            const rawDesc = String(m.description || "").toLowerCase();
            return name.includes(q) || desc.includes(q) || rawDesc.includes(q);
          })
        : rows;
      const summary = filtered.map((m) => ({
        model: m.model_name,
        description: extractReadableDescription(m.description),
        billing_mode: m.billing_mode || "token_ratio",
        billing_expr: m.billing_expr || "",
        endpoints: Array.isArray(m.supported_endpoint_types)
          ? m.supported_endpoint_types
          : m.endpoints && typeof m.endpoints === "object"
            ? Object.keys(m.endpoints)
            : [],
        official_pricing: m.official_pricing || {},
        pricing_url: `${BASE_URL}/pricing/${encodeURIComponent(m.model_name)}`,
      }));
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                source: `${BASE_URL}/api/pricing`,
                matched_count: summary.length,
                models: summary,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 2. General Image Generation (dynamic — supports all current & future image models)
  server.tool(
    "modelpop_generate_image",
    "Generate or edit images via ModelPop AI (/v1/images/generations & /v1/images/edits) using ANY enabled image model returned by modelpop_list_models (e.g. 'nano-banana-3', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'nano-banana-pro', 'nano-banana-2.1', 'Seedream5.5', 'midjourney-imagine-v9', 'midjourney-imagine-v8.2', 'midjourney-imagine-v7', or newly added image models). Supports single (`image`) or multi-image (`images[]`, up to 14 refs; Midjourney V9/V8.2/V7 up to 4 refs) editing. Failed jobs automatically incur $0 charge.",
    {
      model: z
        .string()
        .min(1)
        .default("gpt-image-2.6-flare")
        .describe("Any enabled image model ID from modelpop_list_models (e.g. 'nano-banana-3', 'gpt-image-2.6-flare', 'nano-banana-pro', 'nano-banana-2.1', 'Seedream5.5', 'midjourney-imagine-v9', 'midjourney-imagine-v8.2')."),
      prompt: z.string().min(1).describe("Detailed visual prompt."),
      size: z
        .string()
        .optional()
        .describe("Optional image size (e.g. '1024x1024', '1536x1024', '2048x2048') when supported by the model."),
      aspect_ratio: z
        .string()
        .optional()
        .describe("Optional aspect ratio (e.g. '16:9', '9:16', '1:1', '4:3', '3:4') when supported."),
      resolution: z
        .string()
        .optional()
        .describe("Optional resolution tier (e.g. '1K', '2K', '4K') for NanoBanana / GPT Image / Seedream models."),
      image: z
        .string()
        .url()
        .optional()
        .describe("Optional single reference image URL for image-to-image editing where supported."),
      images: z
        .array(z.string().url())
        .max(14)
        .optional()
        .describe("Optional array of up to 14 public reference image URLs for multi-image editing (e.g. nano-banana-3, nano-banana-pro, gpt-image-2.6, Seedream5.5)."),
      n: z.number().int().min(1).max(4).default(1).describe("Number of outputs (1 for Seedream & async Midjourney; 1 or 4 for sync Midjourney V9/V8.2/V7, which always returns 4 standalone PNGs per call)."),
    },
    {
      title: "Generate or Edit Image",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async ({ model, prompt, size, aspect_ratio, resolution, image, images, n }) => {
      const built = buildImagePayload({ model, prompt, size, aspect_ratio, resolution, image, images, n });
      let res;
      if (built.useMultipart) {
        const form = new FormData();
        for (const [k, v] of Object.entries(built.body)) {
          form.append(k, String(v));
        }
        const fieldName = built.referenceImages.length > 1 ? "image[]" : "image";
        for (let idx = 0; idx < built.referenceImages.length; idx++) {
          const refUrl = built.referenceImages[idx];
          const imgResp = await fetch(refUrl);
          if (!imgResp.ok) {
            throw new Error(`Failed to fetch reference image (${imgResp.status}): ${refUrl}`);
          }
          const rawContentType = (imgResp.headers.get("content-type") || "image/png").split(";")[0].trim().toLowerCase();
          const ext = rawContentType.includes("jpeg") || rawContentType.includes("jpg") ? "jpg" : rawContentType.includes("webp") ? "webp" : "png";
          const mime = /^image\/(png|jpeg|jpg|webp)$/.test(rawContentType) ? (rawContentType === "image/jpg" ? "image/jpeg" : rawContentType) : "image/png";
          const blob = new Blob([await imgResp.arrayBuffer()], { type: mime });
          form.append(fieldName, blob, `reference-${idx + 1}.${ext}`);
        }
        res = await apiRequest(built.endpoint, {
          method: "POST",
          formData: form,
          timeoutMs: 180_000,
        });
      } else {
        res = await apiRequest(built.endpoint, {
          method: "POST",
          body: built.body,
          timeoutMs: built.isMj ? 600_000 : 180_000,
        });
      }
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
      };
    }
  );

  // 3. Dedicated Midjourney REST (No Discord)
  server.tool(
    "modelpop_midjourney_imagine",
    "Call Midjourney over REST without Discord via ModelPop AI. Supports sync 'midjourney-imagine-v9' (4 pre-split PNGs/call, $0.196 1K / $0.300 2K --hd, --thinking/$0), sync 'midjourney-imagine-v8.2' (4 separate HD images, add '--hd' for native 2K), sync 'midjourney-imagine-v7', async 'midjourney-imagine' (4-image grid), or any future Midjourney model ID.",
    {
      model: z
        .string()
        .min(1)
        .default("midjourney-imagine-v9")
        .describe("Midjourney model ID (e.g. 'midjourney-imagine-v9', 'midjourney-imagine-v8.2', 'midjourney-imagine-v7', 'midjourney-imagine')."),
      prompt: z
        .string()
        .min(1)
        .describe("Midjourney prompt (flags like '--ar 16:9', '--hd', '--sref', '--stylize 250' are supported)."),
      image: z
        .string()
        .optional()
        .describe("Optional single reference image URL for image-to-image / style reference."),
      images: z
        .array(z.string().min(1))
        .max(4)
        .optional()
        .describe("Optional reference image URLs (up to 4 on midjourney-imagine-v9 / v8.2 / v7)."),
    },
    {
      title: "Generate Midjourney Image (No Discord)",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async ({ model, prompt, image, images }) => {
      const built = buildImagePayload({ model, prompt, image, images, n: 4 });
      if (built.isAsyncMj) {
        const res = await apiRequest(built.endpoint, {
          method: "POST",
          body: built.body,
          timeoutMs: 60_000,
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  mode: "async_submitted",
                  note: "Poll status using modelpop_get_generation_task with task_type='generation' (or 'auto'). Download URLs within ~24h.",
                  response: res,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const res = await apiRequest(built.endpoint, {
        method: "POST",
        body: built.body,
        timeoutMs: 600_000,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
      };
    }
  );

  // 4. Unified Async Video Generation (dynamic — supports HappyWan, Seedance, MiniMax H3, Wan 3.0, Grok & all future video models!)
  server.tool(
    "modelpop_generate_video",
    "Submit an async AI video generation task on ModelPop AI (POST /v1/videos) using ANY enabled video model from modelpop_list_models — including 'muse-video-2' (Meta Muse Video 2.0, 720P $0.032/s, 4-30s, toggleable audio / required true on first+last frame, up to 20 imgs / 5 videos / 5 audios $0 extra, ~2-6 min async queue), 'seedance-2.6' (720p/1080p/4K, 4-30s + full Omni-Ref video_urls), 'seedance-2.6-flash' (720p/1080p, 4-30s + full Omni-Ref video_urls), 'kling-4.5-preview' (1080P, 4-45s, native audio), 'magi-2' (1080P, 4-30s), 'happywan' (Alibaba Wan 4, 4-45s, native audio, video_urls/audio_urls), 'seedance-2.5', 'seedance-2.5-cn', 'seedance-2.5-flash', 'seedance-2.0', 'MiniMax-H3' (768P/1080P/2K, 4-15s), 'MiniMax-H3-Max' (up to 4K, 4-30s), 'wan3.0-video', 'wan3.0-video-prime', 'grok-imagine-video-1.5', and any newly launched video model. Async render queue note: muse-video-2 (~2-6 min), seedance-2.6 / 2.6-flash, and kling-4.5-preview (~5-15 min) run on async production queues — poll with modelpop_get_generation_task every 15-30s (timeout >= 20 min) and do NOT duplicate-submit while status is queued/in_progress. Failed tasks automatically incur $0 charge.",
    {
      model: z
        .string()
        .min(1)
        .default("happywan")
        .describe("Any enabled video model ID from modelpop_list_models (e.g. 'muse-video-2', 'seedance-2.6', 'seedance-2.6-flash', 'kling-4.5-preview', 'magi-2', 'happywan', 'seedance-2.5', 'MiniMax-H3', 'MiniMax-H3-Max', 'wan3.0-video', 'grok-imagine-video-1.5')."),
      prompt: z.string().min(1).describe("Motion / scene prompt."),
      duration: z
        .number()
        .int()
        .refine((v) => v === -1 || (v >= 1 && v <= 45), {
          message: "Duration must be an integer between 1 and 45 seconds (or -1 for Seedance / Wan 3.0 auto duration).",
        })
        .default(5)
        .describe("Clip duration in seconds (Meta Muse Video 2.0 / Seedance 2.6 / 2.6-Flash / Magi-2: 4-30 integer; Kling 4.5 Preview & HappyWan: 4-45 integer; Seedance 2.5: 4-30 or -1 auto; Seedance 2.0: 4-15 or -1 auto; MiniMax-H3: 4-15; MiniMax-H3-Max: 4-30; Wan 3.0: 2-30; Grok 1.5: 1-15)."),
      resolution: z
        .string()
        .optional()
        .describe("Output resolution tier (e.g. '720P' only for Meta Muse Video 2.0 / muse-video-2; '720p'/'1080p'/'4k' for Seedance 2.6; '720p'/'1080p' for Seedance 2.6-Flash; '1080P' for Kling 4.5 Preview & Magi-2; '480P'/'720P'/'1080P' for HappyWan & Wan 3.0; '768P'/'1080P'/'2K' for MiniMax-H3). Defaults automatically per model."),
      aspect_ratio: z
        .string()
        .optional()
        .describe("Optional aspect ratio (e.g. '16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive')."),
      image_url: z
        .string()
        .url()
        .optional()
        .describe("Optional starting keyframe / first-frame public HTTPS image URL for image-to-video (supported by muse-video-2, seedance-2.6, kling-4.5-preview, magi-2, happywan, etc.)."),
      last_frame_url: z
        .string()
        .url()
        .optional()
        .describe("Optional ending keyframe / last-frame public HTTPS image URL (supported by Meta Muse Video 2.0 / muse-video-2, Seedance 2.6/2.5, Kling 4.5 Preview, Magi-2, HappyWan, MiniMax-H3, Wan 3.0)."),
      reference_images: z
        .array(z.string().url())
        .max(50)
        .optional()
        .describe("Optional array of public HTTPS reference image URLs for subject/character consistency (happywan up to 50; seedance-2.6 up to 30; muse-video-2 up to 20 at $0 extra; seedance-2.6-flash / magi-2 up to 10; MiniMax-H3 up to 9 free)."),
      video_urls: z
        .array(z.string().url())
        .max(10)
        .optional()
        .describe("Optional array of public HTTPS reference video URLs (supported by seedance-2.6 up to 10, seedance-2.6-flash / muse-video-2 / magi-2 / wan3.0-video up to 5, seedance-2.5/2.0 up to 3, happywan, and MiniMax-H3-Max; rejected cleanly on MiniMax-H3 standard, Kling 4.5, and Grok 1.5)."),
      video_url: z
        .string()
        .optional()
        .describe("Alias for a single reference video HTTPS URL (normalized into video_urls)."),
      videos: z
        .array(z.string())
        .optional()
        .describe("Alias for video_urls."),
      reference_videos: z
        .array(z.string())
        .optional()
        .describe("Alias for video_urls."),
      audio_urls: z
        .array(z.string().url())
        .max(10)
        .optional()
        .describe("Optional array of public HTTPS reference audio URLs (supported by seedance-2.6 up to 10, seedance-2.6-flash / muse-video-2 / magi-2 / wan3.0-video up to 5, seedance-2.5/2.0 up to 3, happywan, and MiniMax-H3/H3-Max; rejected cleanly on Kling 4.5 and Grok 1.5)."),
      audio_url: z
        .string()
        .optional()
        .describe("Alias for a single reference audio HTTPS URL (normalized into audio_urls)."),
      audios: z
        .array(z.string())
        .optional()
        .describe("Alias for audio_urls."),
      reference_audios: z
        .array(z.string())
        .optional()
        .describe("Alias for audio_urls."),
      generate_audio: z
        .boolean()
        .optional()
        .describe("Optional native audio toggle where supported (toggleable true/false on Meta Muse Video 2.0 / muse-video-2 [required true when last_frame_url is set], Magi-2, HappyWan; always on for Seedance 2.6 & Kling 4.5 Preview)."),
    },
    {
      title: "Submit Async Video Generation Task",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async (params) => {
      const body = buildVideoPayload(params);
      const res = await apiRequest("/v1/videos", {
        method: "POST",
        body,
        timeoutMs: 120_000,
      });
      const taskId = res?.id || res?.task_id || res?.data?.id || res?.data?.task_id || null;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                mode: "async_submitted",
                task_id: taskId,
                poll_endpoint: taskId ? `/v1/videos/${taskId}` : "/v1/videos/{task_id}",
                note: "Poll status using modelpop_get_generation_task (task_type='video' or 'auto'). Download the returned video URL before expiration.",
                response: res,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 5. Unified Async Task Poller (works for BOTH /v1/videos/{task_id} and /generations/{task_id})
  server.tool(
    "modelpop_get_generation_task",
    "Check the status and output URLs of an async ModelPop AI video or image task. Supports unified video tasks (GET /v1/videos/{task_id} for Meta Muse Video 2.0 / muse-video-2, Seedance 2.6/2.6-Flash, Kling 4.5 Preview, Magi-2, HappyWan, Seedance 2.5, MiniMax-H3, Wan 3.0, Grok, and future video models) and async generation tasks (GET /generations/{task_id} for Midjourney 4-grid). For cost-optimized async queue models, typical completion is ~2-6 min on muse-video-2 and ~5 min (8-15 min peak) on seedance-2.6 / seedance-2.6-flash / kling-4.5-preview — poll every 15-30s up to >= 20 min before treating as stalled.",
    {
      task_id: z.string().min(1).describe("The task_id (or id) returned by modelpop_generate_video or modelpop_midjourney_imagine."),
      task_type: z
        .enum(["auto", "video", "generation"])
        .default("auto")
        .describe("Endpoint to poll: 'video' (/v1/videos/{task_id}), 'generation' (/generations/{task_id}), or 'auto' (tries /v1/videos first, then /generations)."),
    },
    {
      title: "Poll Async Generation Task Status",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    async ({ task_id, task_type }) => {
      const encoded = encodeURIComponent(task_id.trim());
      if (task_type === "video") {
        const res = await apiRequest(`/v1/videos/${encoded}`, { method: "GET", timeoutMs: 30_000 });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      if (task_type === "generation") {
        const res = await apiRequest(`/generations/${encoded}`, { method: "GET", timeoutMs: 30_000 });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      }
      try {
        const res = await apiRequest(`/v1/videos/${encoded}`, { method: "GET", timeoutMs: 30_000 });
        return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
      } catch (err) {
        if (err && (err.status === 404 || err.status === 400)) {
          const res = await apiRequest(`/generations/${encoded}`, { method: "GET", timeoutMs: 30_000 });
          return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
        }
        throw err;
      }
    }
  );

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
