#!/usr/bin/env node
/**
 * ModelPop AI — Official Model Context Protocol (MCP) Server
 * ==========================================================
 * Gives Claude Code, Cursor, Windsurf, Cline, and Claude Desktop direct access to:
 * - Live ModelPop AI pricing & curated frontier model catalog (GET /api/pricing)
 * - Image generation: GPT Image 2.6 Flare/Sunburst, NanoBanana Pro/2.1, Seedream 5.5
 * - Midjourney REST (No Discord): midjourney-imagine-v8.2 (sync 4 HD / --hd 2K),
 *   midjourney-imagine-v7 (sync 4 images), and midjourney-imagine (async 4-image grid)
 * - Video generation: Grok Imagine Video 1.5, Wan 3.0, Seedance 2.5, MiniMax H3
 *
 * Environment:
 *   MODELPOP_API_KEY   Required for generation tools (create at https://modelpop.dev)
 *   MODELPOP_BASE_URL  Optional override (default: https://modelpop.dev)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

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

async function apiRequest(path, { method = "GET", body, auth = true, timeoutMs = 120_000 } = {}) {
  const headers = { Accept: "application/json", "User-Agent": "modelpop-mcp-server/1.0.0" };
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
      throw new Error(`ModelPop API HTTP ${resp.status} on ${method} ${path}: ${msg.slice(0, 600)}`);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}

const server = new McpServer({
  name: "modelpop-mcp-server",
  version: "1.0.0",
});

// 1. Live Pricing & Catalog Lookup (no API key required)
server.tool(
  "modelpop_list_models",
  "List enabled curated frontier text, image, and video models with live pricing metadata from ModelPop AI (https://modelpop.dev/api/pricing). Does not require an API key.",
  {
    query: z
      .string()
      .optional()
      .describe("Optional case-insensitive substring filter (e.g. 'midjourney', 'seedance', 'wan', 'claude', 'gpt-image')."),
  },
  async ({ query }) => {
    const res = await apiRequest("/api/pricing", { auth: false, timeoutMs: 20_000 });
    const rows = Array.isArray(res?.data) ? res.data : [];
    const q = (query || "").trim().toLowerCase();
    const filtered = q
      ? rows.filter(
          (m) =>
            String(m.model_name || "").toLowerCase().includes(q) ||
            String(m.description || "").toLowerCase().includes(q)
        )
      : rows;
    const summary = filtered.map((m) => ({
      model: m.model_name,
      description: m.description || "",
      billing_mode: m.billing_mode || "token_ratio",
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

// 2. General Image Generation (GPT Image 2.6, NanoBanana Pro/2.1, Seedream 5.5)
server.tool(
  "modelpop_generate_image",
  "Generate images via ModelPop AI (/v1/images/generations) using GPT Image 2.6 Flare/Sunburst, NanoBanana Pro/2.1, Seedream 5.5, or Midjourney V8.2/V7 sync models. Failed jobs automatically incur $0 charge.",
  {
    model: z
      .string()
      .default("gpt-image-2.6-flare")
      .describe("Model ID (e.g. 'gpt-image-2.6-flare', 'nano-banana-pro', 'Seedream5.5', 'midjourney-imagine-v8.2', 'midjourney-imagine-v7')."),
    prompt: z.string().min(1).describe("Detailed visual prompt."),
    size: z
      .string()
      .optional()
      .describe("Optional image size (e.g. '1024x1024', '1536x1024') when supported by the model."),
    n: z.number().int().min(1).max(4).default(1).describe("Number of outputs (keep 1 for Midjourney models)."),
  },
  async ({ model, prompt, size, n }) => {
    const payload = { model, prompt, n };
    if (size) payload.size = size;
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
  "Call Midjourney over REST without Discord via ModelPop AI. Supports sync 'midjourney-imagine-v8.2' (4 separate HD images, add '--hd' for native 2K), sync 'midjourney-imagine-v7', or async 'midjourney-imagine' (returns task_id for polling).",
  {
    model: z
      .enum(["midjourney-imagine-v8.2", "midjourney-imagine-v7", "midjourney-imagine"])
      .default("midjourney-imagine-v8.2")
      .describe("Midjourney model variant."),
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
    if (model === "midjourney-imagine") {
      // Async 4-image grid submission (<1s)
      const body = { model, prompt, n: 1 };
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
                note: "Poll status using modelpop_get_generation_task with the returned task_id. Download URLs within ~24h.",
                response: res,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    const body = { model, prompt, n: 1 };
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

// 4. Video Generation Submission (Grok Imagine Video 1.5 / Wan 3.0)
server.tool(
  "modelpop_generate_video",
  "Submit an AI video generation task on ModelPop AI (Grok Imagine Video 1.5 or Wan 3.0). Failed async video jobs automatically incur $0 charge.",
  {
    model: z
      .enum(["grok-imagine-video-1.5", "wan3.0-video", "wan3.0-video-prime"])
      .default("grok-imagine-video-1.5")
      .describe("Video model ID."),
    prompt: z.string().min(1).describe("Motion / scene prompt."),
    duration: z.number().int().min(4).max(15).default(5).describe("Clip duration in seconds."),
    resolution: z.string().default("720p").describe("Resolution (e.g. '480p', '720p', '1080p')."),
    image_url: z.string().url().optional().describe("Optional starting keyframe image URL for image-to-video."),
  },
  async ({ model, prompt, duration, resolution, image_url }) => {
    const endpoint = model.startsWith("grok") ? "/v1/videos/generations" : "/v1/videos";
    const body = { model, prompt, duration, resolution };
    if (image_url) body.image_url = image_url;
    const res = await apiRequest(endpoint, {
      method: "POST",
      body,
      timeoutMs: 120_000,
    });
    return {
      content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
    };
  }
);

// 5. Async Generation Task Poller (for Midjourney async /generations/{task_id})
server.tool(
  "modelpop_get_generation_task",
  "Check the status and output URLs of an asynchronous ModelPop AI generation task (GET /generations/{task_id}).",
  {
    task_id: z.string().min(1).describe("The task_id returned by an async generation request."),
  },
  async ({ task_id }) => {
    const res = await apiRequest(`/generations/${encodeURIComponent(task_id)}`, {
      method: "GET",
      timeoutMs: 30_000,
    });
    return {
      content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
