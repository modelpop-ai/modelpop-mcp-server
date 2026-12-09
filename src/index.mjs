#!/usr/bin/env node
/**
 * ModelPop AI — Official Model Context Protocol (MCP) Server (v1.1.0)
 * ===================================================================
 * Gives Claude Code, Cursor, Windsurf, Cline, and Claude Desktop direct access to
 * ModelPop AI's entire live frontier catalog (including every newly added model):
 * - Live catalog & pricing lookup (GET /api/pricing) — auto-discovers new models
 * - Image generation (/v1/images/generations): GPT Image 2.6, NanoBanana Pro/2.1,
 *   Seedream 5.5, Midjourney V8.2/V7, and any future image model
 * - Midjourney REST (No Discord): sync V8.2 (--hd 2K), V7, or async 4-image grid
 * - Unified Async Video (/v1/videos): HappyWan (Wan 4, 2-45s), Seedance 2.5/2.0,
 *   MiniMax H3 / H3-Max, Wan 3.0 / Prime, Grok Imagine Video 1.5, and any future video model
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

export const SERVER_VERSION = "1.1.0";
const BASE_URL = (process.env.MODELPOP_BASE_URL || "https://modelpop.dev").replace(/\/+$/, "");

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
  if (lower.includes("minimax-h3")) return "768P";
  if (lower === "happywan" || /wan[.-]?[234]/.test(lower)) return "720P";
  return "720p";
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
  generate_audio,
}) {
  const cleanModel = String(model || "").trim();
  const lower = cleanModel.toLowerCase();
  const isHappyWan = lower === "happywan";
  const isMiniMaxH3 = lower.includes("minimax-h3");
  const isSeedance = lower.includes("seedance") || lower.includes("artsdance");
  const isWan3 = /wan[.-]?[23]/.test(lower);

  const effectiveRes = (resolution || "").trim() || defaultVideoResolution(cleanModel);
  const payload = {
    model: cleanModel,
    prompt: String(prompt || "").trim(),
    duration,
    seconds: String(duration),
    resolution: effectiveRes,
  };

  if (aspect_ratio && aspect_ratio.trim()) {
    const ar = aspect_ratio.trim();
    if (isHappyWan || isMiniMaxH3 || isWan3) {
      payload.ratio = ar;
    } else {
      payload.aspect_ratio = ar;
    }
  }

  if (typeof generate_audio === "boolean") {
    if (isHappyWan || isWan3) {
      payload.audio = generate_audio;
    } else if (!isMiniMaxH3) {
      payload.generate_audio = generate_audio;
    }
  }

  const refs = Array.isArray(reference_images)
    ? reference_images.map((u) => String(u || "").trim()).filter(Boolean)
    : [];
  const firstFrame = (image_url || "").trim();
  const lastFrame = (last_frame_url || "").trim();

  if (isHappyWan) {
    if (firstFrame) payload.first_frame = firstFrame;
    if (lastFrame) payload.last_frame = lastFrame;
    if (refs.length > 0) payload.reference_images = refs;
    return payload;
  }

  if (isSeedance || isMiniMaxH3) {
    if (firstFrame && !lastFrame && refs.length === 0) {
      payload.input_reference = firstFrame;
    } else if (firstFrame || lastFrame || refs.length > 0) {
      const content = [];
      if (firstFrame) {
        payload.input_reference = firstFrame;
        content.push({ type: "image_url", image_url: { url: firstFrame }, role: "first_frame" });
      }
      if (lastFrame) {
        content.push({ type: "image_url", image_url: { url: lastFrame }, role: "last_frame" });
      }
      for (const url of refs) {
        content.push({ type: "image_url", image_url: { url }, role: "reference_image" });
      }
      payload.metadata = { content };
    }
    return payload;
  }

  if (isWan3) {
    if (firstFrame && !lastFrame && refs.length === 0) {
      payload.input_reference = firstFrame;
    } else if (firstFrame || lastFrame || refs.length > 0) {
      const allImgs = [firstFrame, lastFrame, ...refs].filter(Boolean);
      payload.images = allImgs;
      const media = [];
      if (firstFrame) media.push({ type: "first_frame", url: firstFrame });
      if (lastFrame) media.push({ type: "last_frame", url: lastFrame });
      for (const url of refs) media.push({ type: "reference_image", url });
      payload.metadata = { input: { media } };
    }
    return payload;
  }

  // Universal fallback for Grok Imagine Video 1.5 and any future new video model
  const allImgs = [firstFrame, lastFrame, ...refs].filter(Boolean);
  if (allImgs.length === 1) {
    payload.input_reference = allImgs[0];
    payload.image = allImgs[0];
  } else if (allImgs.length > 1) {
    payload.input_reference = allImgs[0];
    payload.images = allImgs;
  }
  return payload;
}

async function apiRequest(path, { method = "GET", body, auth = true, timeoutMs = 120_000 } = {}) {
  const headers = { Accept: "application/json", "User-Agent": `modelpop-mcp-server/${SERVER_VERSION}` };
  if (auth) {
    headers.Authorization = `Bearer ${getApiKey()}`;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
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
    "List all currently enabled frontier text, image, and video models (including newly added models like HappyWan / Wan 4, Seedance 2.5, MiniMax-H3) with live pricing metadata from ModelPop AI (https://modelpop.dev/api/pricing). Does not require an API key.",
    {
      query: z
        .string()
        .optional()
        .describe("Optional case-insensitive substring filter (e.g. 'happywan', 'midjourney', 'seedance', 'minimax', 'wan', 'claude', 'gpt-image', 'nano-banana')."),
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
        endpoints: m.endpoints && typeof m.endpoints === "object" ? Object.keys(m.endpoints) : [],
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
    "Generate images via ModelPop AI (/v1/images/generations) using ANY enabled image model returned by modelpop_list_models (e.g. 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'nano-banana-pro', 'nano-banana-2.1', 'Seedream5.5', 'midjourney-imagine-v8.2', 'midjourney-imagine-v7', or newly added image models). Failed jobs automatically incur $0 charge.",
    {
      model: z
        .string()
        .min(1)
        .default("gpt-image-2.6-flare")
        .describe("Any enabled image model ID from modelpop_list_models (e.g. 'gpt-image-2.6-flare', 'nano-banana-pro', 'nano-banana-2.1', 'Seedream5.5', 'midjourney-imagine-v8.2')."),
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
        .describe("Optional resolution tier (e.g. '1K', '2K', '4K') for NanoBanana / Seedream models."),
      image: z
        .string()
        .url()
        .optional()
        .describe("Optional reference image URL for image-to-image generation where supported."),
      n: z.number().int().min(1).max(4).default(1).describe("Number of outputs (keep 1 for Midjourney models)."),
    },
    async ({ model, prompt, size, aspect_ratio, resolution, image, n }) => {
      const payload = { model: model.trim(), prompt, n };
      if (size) payload.size = size;
      if (aspect_ratio) payload.aspect_ratio = aspect_ratio;
      if (resolution) payload.resolution = resolution;
      if (image) payload.image = image;
      const isMj = model.toLowerCase().includes("midjourney");
      const res = await apiRequest("/v1/images/generations", {
        method: "POST",
        body: payload,
        timeoutMs: isMj ? 600_000 : 180_000,
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
      };
    }
  );

  // 3. Dedicated Midjourney REST (No Discord)
  server.tool(
    "modelpop_midjourney_imagine",
    "Call Midjourney over REST without Discord via ModelPop AI. Supports sync 'midjourney-imagine-v8.2' (4 separate HD images, add '--hd' for native 2K), sync 'midjourney-imagine-v7', async 'midjourney-imagine' (4-image grid), or any future Midjourney model ID.",
    {
      model: z
        .string()
        .min(1)
        .default("midjourney-imagine-v8.2")
        .describe("Midjourney model ID (e.g. 'midjourney-imagine-v8.2', 'midjourney-imagine-v7', 'midjourney-imagine')."),
      prompt: z
        .string()
        .min(1)
        .describe("Midjourney prompt (flags like '--ar 16:9', '--hd', '--sref', '--stylize 250' are supported)."),
      image: z
        .string()
        .optional()
        .describe("Optional single reference image URL for image-to-image / style reference."),
    },
    async ({ model, prompt, image }) => {
      const cleanModel = model.trim();
      if (cleanModel === "midjourney-imagine") {
        const body = { model: cleanModel, prompt, n: 1 };
        if (image) body.image = image;
        const res = await apiRequest("/generations", {
          method: "POST",
          body,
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

      const body = { model: cleanModel, prompt, n: 1 };
      if (image) body.image = image;
      const res = await apiRequest("/v1/images/generations", {
        method: "POST",
        body,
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
    "Submit an async AI video generation task on ModelPop AI (POST /v1/videos) using ANY enabled video model from modelpop_list_models — including 'happywan' (Alibaba Wan 4, 2-45s or -1 auto, native audio), 'seedance-2.5', 'seedance-2.5-cn', 'seedance-2.5-flash', 'seedance-2.0', 'MiniMax-H3', 'MiniMax-H3-Max', 'wan3.0-video', 'wan3.0-video-prime', 'grok-imagine-video-1.5', and any newly launched video model. Failed tasks automatically incur $0 charge.",
    {
      model: z
        .string()
        .min(1)
        .default("happywan")
        .describe("Any enabled video model ID from modelpop_list_models (e.g. 'happywan', 'seedance-2.5', 'MiniMax-H3', 'wan3.0-video', 'wan3.0-video-prime', 'grok-imagine-video-1.5')."),
      prompt: z.string().min(1).describe("Motion / scene prompt."),
      duration: z
        .number()
        .int()
        .refine((v) => v === -1 || (v >= 2 && v <= 45), {
          message: "Duration must be an integer between 2 and 45 seconds (or -1 for HappyWan smart auto duration).",
        })
        .default(5)
        .describe("Clip duration in seconds (HappyWan: 2-45 or -1 auto; Seedance 2.5 / Wan 3.0 / MiniMax-H3: 4-30; Grok 1.5: 3-15)."),
      resolution: z
        .string()
        .optional()
        .describe("Output resolution tier (e.g. '480P'/'720P'/'1080P' for HappyWan & Wan 3.0; '768P'/'1080P'/'2K' for MiniMax-H3; '480p'/'720p'/'1080p' for Seedance/Grok). Defaults automatically per model."),
      aspect_ratio: z
        .string()
        .optional()
        .describe("Optional aspect ratio (e.g. '16:9', '9:16', '1:1', '4:3', '3:4', '21:9', 'adaptive')."),
      image_url: z
        .string()
        .url()
        .optional()
        .describe("Optional starting keyframe / first-frame image URL for image-to-video."),
      last_frame_url: z
        .string()
        .url()
        .optional()
        .describe("Optional ending keyframe / last-frame image URL (supported by HappyWan, Seedance, MiniMax-H3, Wan 3.0)."),
      reference_images: z
        .array(z.string().url())
        .max(10)
        .optional()
        .describe("Optional array of public reference image URLs for subject/character consistency."),
      generate_audio: z
        .boolean()
        .optional()
        .describe("Optional native audio toggle where supported (e.g. HappyWan, Seedance, Wan 3.0)."),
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
    "Check the status and output URLs of an async ModelPop AI video or image task. Supports unified video tasks (GET /v1/videos/{task_id} for HappyWan, Seedance, MiniMax-H3, Wan 3.0, Grok, and future video models) and async generation tasks (GET /generations/{task_id} for Midjourney 4-grid).",
    {
      task_id: z.string().min(1).describe("The task_id (or id) returned by modelpop_generate_video or modelpop_midjourney_imagine."),
      task_type: z
        .enum(["auto", "video", "generation"])
        .default("auto")
        .describe("Endpoint to poll: 'video' (/v1/videos/{task_id}), 'generation' (/generations/{task_id}), or 'auto' (tries /v1/videos first, then /generations)."),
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
