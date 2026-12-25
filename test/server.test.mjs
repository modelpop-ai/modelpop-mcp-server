import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildImagePayload,
  buildVideoPayload,
  defaultVideoResolution,
  extractReadableDescription,
  SERVER_VERSION,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENTRY = path.resolve(__dirname, "../src/index.mjs");

test("extractReadableDescription unpacks localized JSON maps cleanly", () => {
  assert.equal(
    extractReadableDescription('{"en":"Alibaba Wan 4","zh-CN":"阿里万相4"}'),
    "Alibaba Wan 4"
  );
  assert.equal(extractReadableDescription("Plain description"), "Plain description");
  assert.equal(extractReadableDescription(""), "");
});

test("buildVideoPayload supports happywan 2-45s, -1 auto, first/last frame & rejects data URI", () => {
  const p = buildVideoPayload({
    model: "happywan",
    prompt: "Cinematic drone over snow peaks",
    duration: 20,
    resolution: "1080P",
    aspect_ratio: "16:9",
    image_url: "https://example.com/start.png",
    last_frame_url: "https://example.com/end.png",
    reference_images: ["https://example.com/ref1.png"],
    generate_audio: true,
  });
  assert.equal(p.model, "happywan");
  assert.equal(p.duration, 20);
  assert.equal(p.seconds, "20");
  assert.equal(p.resolution, "1080P");
  assert.equal(p.ratio, "16:9");
  assert.equal(p.audio, true);
  assert.equal(p.output_format, "mp4");
  assert.equal(p.first_frame, "https://example.com/start.png");
  assert.equal(p.last_frame, "https://example.com/end.png");
  assert.deepEqual(p.reference_images, ["https://example.com/ref1.png"]);
  assert.equal(p.image_url, undefined);

  const autoDur = buildVideoPayload({ model: "happywan", prompt: "Auto clip", duration: -1 });
  assert.equal(autoDur.duration, -1);
  assert.equal(autoDur.resolution, "720P");

  assert.throws(
    () => buildVideoPayload({ model: "happywan", prompt: "Bad", image_url: "data:image/png;base64,AAAA" }),
    /public https:\/\//i
  );

  // Sand AI MAGI-2 (magi-2): 1080P, 4-30s integer only, ratio + generate_audio + first/last frame roles
  const magi = buildVideoPayload({
    model: "magi-2",
    prompt: "Sunrise over pine ridge",
    duration: 5,
    aspect_ratio: "9:16",
    generate_audio: false,
    image_url: "https://example.com/start.png",
    last_frame_url: "https://example.com/end.png",
  });
  assert.equal(magi.model, "magi-2");
  assert.equal(magi.resolution, "1080P");
  assert.equal(magi.duration, 5);
  assert.equal(magi.ratio, "9:16");
  assert.equal(magi.aspect_ratio, undefined);
  assert.equal(magi.generate_audio, false);
  assert.deepEqual(magi.images, [
    { url: "https://example.com/start.png", role: "first_frame" },
    { url: "https://example.com/end.png", role: "last_frame" },
  ]);
  assert.equal("watermark" in magi, false);

  const magiRef = buildVideoPayload({
    model: "magi-2",
    prompt: "Multi-reference scene",
    duration: 8,
    reference_images: ["https://example.com/c1.png", "https://example.com/c2.png"],
    video_urls: ["https://example.com/v1.mp4", "https://example.com/v1.mp4", "https://example.com/v2.mp4"],
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.deepEqual(magiRef.images, ["https://example.com/c1.png", "https://example.com/c2.png"]);
  assert.deepEqual(magiRef.videos, ["https://example.com/v1.mp4", "https://example.com/v2.mp4"]);
  assert.deepEqual(magiRef.audios, ["https://example.com/a1.mp3"]);

  assert.throws(
    () => buildVideoPayload({ model: "magi-2", prompt: "Bad", duration: -1 }),
    /4 and 30/i
  );
  for (const badUrl of ["data:image/png;base64,AAAA", "DATA:image/png;base64,AAAA", "http://example.com/a.png"]) {
    assert.throws(
      () => buildVideoPayload({ model: "magi-2", prompt: "Bad", duration: 6, image_url: badUrl }),
      /public https:\/\//i
    );
  }
  assert.throws(
    () => buildVideoPayload({ model: "magi-2", prompt: "Bad vid", duration: 6, video_urls: ["http://example.com/v.mp4"] }),
    /public https:\/\//i
  );
  assert.throws(
    () => buildVideoPayload({ model: "magi-2", prompt: "Bad aud", duration: 6, audio_urls: ["data:audio/mp3;base64,AAAA"] }),
    /public https:\/\//i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "magi-2",
        prompt: "Too many vids",
        duration: 6,
        video_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/v${i}.mp4`),
      }),
    /at most 5 reference videos/i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "magi-2",
        prompt: "Too many auds",
        duration: 6,
        audio_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/a${i}.mp3`),
      }),
    /at most 5 reference audios/i
  );
});

test("buildVideoPayload enforces exact Seedance, MiniMax-H3, Wan 3.0, Grok 1.5 & future contracts", () => {
  // 1) Seedance single first_frame & multi-ref emit input_reference + images WITHOUT metadata.content;
  //    two-frame transitions (first + last frame) emit metadata.content roles.
  const sdSingle = buildVideoPayload({
    model: "seedance-2.5-cn",
    prompt: "Cyberpunk rain",
    duration: -1,
    resolution: "4K",
    image_url: "https://example.com/f1.png",
    generate_audio: true,
  });
  assert.equal(sdSingle.duration, -1);
  assert.equal(sdSingle.resolution, "4k");
  assert.equal(sdSingle.metadata.resolution, "4k");
  assert.equal(sdSingle.metadata.ratio, undefined);
  assert.equal(sdSingle.aspect_ratio, undefined);
  assert.equal(sdSingle.metadata.generate_audio, true);
  assert.equal(sdSingle.input_reference, "https://example.com/f1.png");
  assert.deepEqual(sdSingle.images, ["https://example.com/f1.png"]);
  assert.equal(sdSingle.metadata.content, undefined);

  const sdTwoFrame = buildVideoPayload({
    model: "seedance-2.5-flash",
    prompt: "Dawn to night",
    duration: 5,
    resolution: "480p",
    aspect_ratio: "adaptive",
    image_url: "https://example.com/f1.png",
    last_frame_url: "https://example.com/f2.png",
  });
  assert.equal(sdTwoFrame.input_reference, "https://example.com/f1.png");
  assert.equal(sdTwoFrame.images, undefined);
  assert.equal(sdTwoFrame.metadata.ratio, "adaptive");
  assert.deepEqual(sdTwoFrame.metadata.content, [
    { type: "image_url", image_url: { url: "https://example.com/f1.png" }, role: "first_frame" },
    { type: "image_url", image_url: { url: "https://example.com/f2.png" }, role: "last_frame" },
  ]);

  // 2) MiniMax-H3 mirrors ratio into metadata.ratio, never duplicates first frame, and caps total at 9
  const h3Single = buildVideoPayload({
    model: "MiniMax-H3",
    prompt: "Ocean waves",
    duration: 10,
    aspect_ratio: "16:9",
    image_url: "https://example.com/a.png",
  });
  assert.equal(h3Single.resolution, "768P");
  assert.equal(h3Single.ratio, "16:9");
  assert.equal(h3Single.metadata.ratio, "16:9");
  assert.equal(h3Single.input_reference, "https://example.com/a.png");
  assert.equal(h3Single.metadata.content, undefined);

  const h3Multi = buildVideoPayload({
    model: "MiniMax-H3-Max",
    prompt: "Ocean waves",
    duration: 6,
    resolution: "1080p",
    aspect_ratio: "9:16",
    image_url: "https://example.com/start.png",
    last_frame_url: "https://example.com/end.png",
    reference_images: Array.from({ length: 9 }, (_, i) => `https://example.com/r${i}.png`),
  });
  assert.equal(h3Multi.input_reference, undefined);
  assert.equal(h3Multi.metadata.ratio, "9:16");
  assert.equal(h3Multi.metadata.content.length, 9);
  assert.equal(h3Multi.metadata.content[0].role, "first_frame");
  assert.equal(h3Multi.metadata.content[1].role, "last_frame");

  // 3) Grok 1.5 reference_images never duplicates image #1, omits adaptive, rejects 1080p refs
  const grokRef = buildVideoPayload({
    model: "grok-imagine-video-1.5",
    prompt: "City walk",
    duration: 5,
    resolution: "720p",
    aspect_ratio: "adaptive",
    reference_images: ["https://example.com/r1.png", "https://example.com/r2.png"],
  });
  assert.deepEqual(grokRef.reference_images, ["https://example.com/r1.png", "https://example.com/r2.png"]);
  assert.equal(grokRef.input_reference, undefined);
  assert.equal(grokRef.image, undefined);
  assert.equal(grokRef.aspect_ratio, undefined);

  assert.throws(
    () =>
      buildVideoPayload({
        model: "grok-imagine-video-1.5",
        prompt: "Bad 1080p ref",
        resolution: "1080p",
        reference_images: ["https://example.com/r1.png"],
      }),
    /480p or 720p/i
  );

  // 4) Wan 3.0 allows -1 smart duration and rejects illegal frames+refs mix & orphan last_frame
  const wan3 = buildVideoPayload({
    model: "wan3.0-video",
    prompt: "Mountain fog",
    duration: -1,
    resolution: "1080p",
    image_url: "https://example.com/f1.png",
    last_frame_url: "https://example.com/f2.png",
  });
  assert.equal(wan3.duration, -1);
  assert.equal(wan3.resolution, "1080P");
  assert.deepEqual(wan3.metadata.input.media, [
    { type: "first_frame", url: "https://example.com/f1.png" },
    { type: "last_frame", url: "https://example.com/f2.png" },
  ]);
  assert.throws(
    () =>
      buildVideoPayload({
        model: "wan3.0-video",
        prompt: "Mix",
        image_url: "https://example.com/f1.png",
        reference_images: ["https://example.com/r1.png"],
      }),
    /mixing/i
  );
  assert.throws(
    () => buildVideoPayload({ model: "wan3.0-video", prompt: "Orphan", last_frame_url: "https://example.com/f2.png" }),
    /first_frame/i
  );

  // 5) Seedance 2.6, 2.6-Flash & Kling 4.5 Preview exact contracts
  const sd26 = buildVideoPayload({
    model: "seedance-2.6",
    prompt: "Golden hour coastline",
    duration: 6,
    resolution: "4K",
    aspect_ratio: "16:9",
    image_url: "https://example.com/s1.png",
    last_frame_url: "https://example.com/s2.png",
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.equal(sd26.resolution, "4k");
  assert.equal(sd26.duration, 6);
  assert.equal(sd26.first_frame, "https://example.com/s1.png");
  assert.equal(sd26.last_frame, "https://example.com/s2.png");
  assert.deepEqual(sd26.audios, ["https://example.com/a1.mp3"]);
  const sd26Ref = buildVideoPayload({
    model: "seedance-2.6-flash",
    prompt: "Follow @Video1 motion",
    duration: 5,
    resolution: "720p",
    reference_images: ["https://example.com/r1.png"],
    video_urls: ["https://example.com/v1.mp4"],
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.deepEqual(sd26Ref.images, ["https://example.com/r1.png"]);
  assert.deepEqual(sd26Ref.videos, ["https://example.com/v1.mp4"]);
  assert.deepEqual(sd26Ref.audios, ["https://example.com/a1.mp3"]);
  assert.throws(() => buildVideoPayload({ model: "seedance-2.6-flash", prompt: "x", resolution: "4k", duration: 5 }), /720p\/1080p/);
  assert.throws(
    () =>
      buildVideoPayload({
        model: "seedance-2.6-flash",
        prompt: "x",
        duration: 5,
        video_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/v${i}.mp4`),
      }),
    /at most 5 reference videos/i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "seedance-2.6",
        prompt: "x",
        duration: 5,
        image_url: "https://example.com/s1.png",
        last_frame_url: "https://example.com/s2.png",
        video_urls: ["https://example.com/v1.mp4"],
      }),
    /mixing/i
  );
  assert.throws(() => buildVideoPayload({ model: "seedance-2.6", prompt: "x", duration: 5, generate_audio: false }), /stereo audio/i);

  const kling45 = buildVideoPayload({
    model: "kling-4.5-preview",
    prompt: "Rainy neon street",
    duration: 45,
    aspect_ratio: "9:16",
    image_url: "https://example.com/k1.png",
    last_frame_url: "https://example.com/k2.png",
  });
  assert.equal(defaultVideoResolution("kling-4.5-preview"), "1080P");
  assert.equal(kling45.resolution, "1080P");
  assert.equal(kling45.duration, 45);
  assert.equal(kling45.start_image_url, "https://example.com/k1.png");
  assert.equal(kling45.end_image_url, "https://example.com/k2.png");
  assert.throws(() => buildVideoPayload({ model: "kling-4.5-preview", prompt: "x", resolution: "480p", duration: 5 }), /1080P/);
  assert.throws(() => buildVideoPayload({ model: "kling-4.5-preview", prompt: "x", duration: 46 }), /4 and 45/);
  assert.throws(() => buildVideoPayload({ model: "kling-4.5-preview", prompt: "x", duration: 5, audio_urls: ["https://example.com/a.mp3"] }), /audio\/video/i);
  assert.throws(() => buildVideoPayload({ model: "kling-4.5-preview", prompt: "x", duration: 5, video_urls: ["https://example.com/v.mp4"] }), /audio\/video/i);

  // 6) Future video models work Day 1 without duplicating image #1
  const futureMulti = buildVideoPayload({
    model: "future-video-model-9",
    prompt: "Future model works Day 1",
    duration: 8,
    image_url: "https://example.com/kf1.png",
    last_frame_url: "https://example.com/kf2.png",
  });
  assert.equal(futureMulti.input_reference, undefined);
  assert.deepEqual(futureMulti.images, ["https://example.com/kf1.png", "https://example.com/kf2.png"]);
  assert.equal(defaultVideoResolution("future-video-model-9"), "720p");
});

test("buildImagePayload enforces Seedream size/n=1, unified clarity /edits, and Midjourney V7/async guards", () => {
  const sr = buildImagePayload({
    model: "Seedream5.5",
    prompt: "Ceramic cup",
    resolution: "1.5K",
    aspect_ratio: "16:9",
    image: "https://example.com/ref.png",
    n: 1,
  });
  assert.equal(sr.endpoint, "/v1/images/edits");
  assert.equal(sr.useMultipart, false);
  assert.equal(sr.body.size, "2048x1152");
  assert.equal(sr.body.image, "https://example.com/ref.png");
  assert.equal(sr.body.resolution, undefined);
  assert.throws(() => buildImagePayload({ model: "Seedream5.5", prompt: "x", n: 2 }), /n=1/);

  const nbEdit = buildImagePayload({
    model: "nano-banana-3",
    prompt: "Add morning fog",
    resolution: "4K",
    images: ["https://example.com/ref1.png", "https://example.com/ref2.png"],
    n: 1,
  });
  assert.equal(nbEdit.endpoint, "/v1/images/edits");
  assert.equal(nbEdit.useMultipart, true);
  assert.deepEqual(nbEdit.referenceImages, ["https://example.com/ref1.png", "https://example.com/ref2.png"]);
  assert.equal(nbEdit.body.resolution, "4K");
  assert.equal(nbEdit.body.imageSize, "4K");
  assert.equal(nbEdit.body.quality, "4K");

  const srMulti = buildImagePayload({
    model: "Seedream5.5",
    prompt: "Blend ceramic styles",
    resolution: "2K",
    aspect_ratio: "16:9",
    images: ["https://example.com/s1.png", "https://example.com/s2.png"],
    n: 1,
  });
  assert.equal(srMulti.endpoint, "/v1/images/edits");
  assert.equal(srMulti.useMultipart, false);
  assert.deepEqual(srMulti.body.image, ["https://example.com/s1.png", "https://example.com/s2.png"]);

  const mjV82 = buildImagePayload({
    model: "midjourney-imagine-v8.2",
    prompt: "minimalist studio",
    aspect_ratio: "16:9",
    resolution: "2K",
    image: "https://example.com/ref.png",
  });
  assert.equal(mjV82.endpoint, "/v1/images/generations");
  assert.equal(mjV82.useMultipart, false);
  assert.equal(mjV82.body.prompt, "minimalist studio --ar 16:9 --hd");
  assert.equal(mjV82.body.image, "https://example.com/ref.png");
  assert.equal(mjV82.body.resolution, undefined);
  assert.equal(mjV82.body.aspect_ratio, undefined);

  assert.throws(
    () => buildImagePayload({ model: "midjourney-imagine-v7", prompt: "forest", resolution: "2K" }),
    /2K/i
  );
  assert.throws(
    () => buildImagePayload({ model: "midjourney-imagine-v7", prompt: "forest --stop 80" }),
    /--stop/
  );
  assert.throws(
    () => buildImagePayload({ model: "midjourney-imagine-fast", prompt: "forest", image: "https://example.com/r.png" }),
    /does not support reference images/i
  );
});

test("MCP stdio server exposes dynamic tools and discovers happywan + endpoints from /api/pricing", async () => {
  const mockPricingServer = http.createServer((req, res) => {
    if (req.url === "/api/pricing") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          success: true,
          data: [
            {
              model_name: "happywan",
              description: '{"en":"Alibaba HappyWan (Wan 4) native audio video","zh-CN":"阿里万相4"}',
              billing_mode: "tiered_expr",
              billing_expr: 'tier("720P", u("seconds") * 0.056)',
              supported_endpoint_types: ["openai-video"],
              official_pricing: { "720P": "0.10" },
            },
            {
              model_name: "midjourney-imagine",
              description: '{"en":"Midjourney async 4-image grid"}',
              billing_mode: "tiered_expr",
              billing_expr: 'tier("base", u("images") * 0.045)',
              supported_endpoint_types: ["async-generation"],
              official_pricing: { images: "0.0667" },
            },
          ],
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => mockPricingServer.listen(0, "127.0.0.1", resolve));
  const addr = mockPricingServer.address();
  const mockBaseUrl = `http://127.0.0.1:${addr.port}`;

  const proc = spawn(process.execPath, [ENTRY], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, MODELPOP_API_KEY: "", MODELPOP_BASE_URL: mockBaseUrl },
  });

  let buf = "";
  const pending = new Map();
  proc.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  const rpc = (id, method, params = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout on ${method}`)), 15_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  try {
    const init = await rpc(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "test", version: "1.0.0" },
    });
    assert.equal(init.result.serverInfo.version, SERVER_VERSION);

    const list = await rpc(2, "tools/list");
    assert.equal(list.result.tools.length, 5, "all 5 MCP tools must be registered");
    for (const tool of list.result.tools) {
      assert.ok(tool.annotations, `${tool.name} must expose MCP tool annotations`);
      assert.equal(typeof tool.annotations.readOnlyHint, "boolean", `${tool.name} must define readOnlyHint`);
      assert.equal(typeof tool.annotations.destructiveHint, "boolean", `${tool.name} must define destructiveHint`);
      assert.equal(
        tool.inputSchema.additionalProperties,
        undefined,
        `${tool.name} must NOT emit additionalProperties (breaks Gemini/Vertex/OpenAI strict tool schemas)`
      );
      assert.equal(
        JSON.stringify(tool.inputSchema).includes('"anyOf"'),
        false,
        `${tool.name} inputSchema must NOT emit anyOf`
      );
    }
    const listTool = list.result.tools.find((t) => t.name === "modelpop_list_models");
    const pollTool = list.result.tools.find((t) => t.name === "modelpop_get_generation_task");
    const videoTool = list.result.tools.find((t) => t.name === "modelpop_generate_video");
    assert.equal(listTool.annotations.readOnlyHint, true);
    assert.equal(pollTool.annotations.readOnlyHint, true);
    assert.equal(videoTool.annotations.readOnlyHint, false);
    assert.ok(videoTool, "modelpop_generate_video tool must exist");
    assert.equal(videoTool.inputSchema.properties.model.type, "string");
    assert.equal(videoTool.inputSchema.properties.model.enum, undefined);

    const hwRes = await rpc(3, "tools/call", {
      name: "modelpop_list_models",
      arguments: { query: "happywan" },
    });
    const parsed = JSON.parse(hwRes.result.content[0].text);
    assert.ok(parsed.matched_count >= 1, "Live /api/pricing must return happywan");
    assert.equal(parsed.models[0].model, "happywan");
    assert.ok(!parsed.models[0].description.startsWith("{"), "Description must be unpacked cleanly");
    assert.ok(parsed.models[0].endpoints.length > 0, "Endpoints must populate from supported_endpoint_types");
  } finally {
    proc.kill();
    mockPricingServer.close();
  }
});

test("buildVideoPayload supports muse-video-2 (720P, 4-30s, first/last frame, 20 imgs / 5 videos / 5 audios, https only)", () => {
  const payload = buildVideoPayload({
    model: "muse-video-2",
    prompt: "Golden sunrise dolly shot over misty pines",
    duration: 6,
    aspect_ratio: "16:9",
    generate_audio: true,
    image_url: "https://example.com/start.png",
    last_frame_url: "https://example.com/end.png",
    reference_images: ["https://example.com/ref1.png", "https://example.com/ref2.png"],
    video_urls: ["https://example.com/ref-motion.mp4"],
    audio_urls: ["https://example.com/ref-bgm.mp3"],
  });
  assert.deepEqual(payload, {
    model: "muse-video-2",
    prompt: "Golden sunrise dolly shot over misty pines",
    duration: 6,
    seconds: "6",
    resolution: "720P",
    aspect_ratio: "16:9",
    generate_audio: true,
    first_frame: "https://example.com/start.png",
    last_frame: "https://example.com/end.png",
    images: ["https://example.com/ref1.png", "https://example.com/ref2.png"],
    videos: ["https://example.com/ref-motion.mp4"],
    audios: ["https://example.com/ref-bgm.mp3"],
  });

  assert.throws(() => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: -1 }), /4 and 30/);
  assert.throws(() => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 31 }), /4 and 30/);
  assert.throws(() => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 5, resolution: "1080p" }), /720P/);
  assert.throws(() => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 5, last_frame_url: "https://example.com/end.png" }), /first_frame/);
  assert.throws(() => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 5, video_urls: ["http://example.com/v.mp4"] }), /https:\/\//);
  assert.throws(
    () => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 5, reference_images: Array.from({ length: 21 }, (_, i) => `https://example.com/${i}.png`) }),
    /20 reference images/
  );
  assert.throws(
    () => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 5, video_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/${i}.mp4`) }),
    /5 reference videos/
  );
  assert.throws(
    () => buildVideoPayload({ model: "muse-video-2", prompt: "x", duration: 5, audio_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/${i}.mp3`) }),
    /5 reference audios/
  );
});

test("buildVideoPayload zero-silent-drop video_urls/audio_urls parity with Hosted /mcp (dfb296f)", () => {
  // 1) HappyWan forwards deduped videos/audios (incl. reference_audios alias), rejects http/DATA & frame+video mix
  const hw = buildVideoPayload({
    model: "happywan",
    prompt: "motion transfer",
    duration: 5,
    resolution: "720p",
    video_urls: ["https://example.com/v1.mp4", "https://example.com/v1.mp4"],
    reference_audios: ["https://example.com/a1.mp3"],
  });
  assert.deepEqual(hw.videos, ["https://example.com/v1.mp4"]);
  assert.deepEqual(hw.audios, ["https://example.com/a1.mp3"]);
  assert.throws(
    () => buildVideoPayload({ model: "happywan", prompt: "x", image_url: "DATA:image/png;base64,AAAA" }),
    /https:\/\//i
  );
  assert.throws(
    () => buildVideoPayload({ model: "happywan", prompt: "x", video_urls: ["http://example.com/v.mp4"] }),
    /https:\/\//i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "happywan",
        prompt: "mix",
        image_url: "https://example.com/f1.png",
        video_urls: ["https://example.com/v1.mp4"],
      }),
    /cannot mix/i
  );

  // 2) Seedance 2.5 forwards videos + audio_urls + metadata.content audio_url, caps <=3, rejects last_frame+media mix
  const sd25 = buildVideoPayload({
    model: "seedance-2.5",
    prompt: "restyle motion",
    duration: 5,
    resolution: "720p",
    video_urls: ["https://example.com/v1.mp4"],
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.deepEqual(sd25.videos, ["https://example.com/v1.mp4"]);
  assert.deepEqual(sd25.audio_urls, ["https://example.com/a1.mp3"]);
  assert.deepEqual(sd25.metadata.content, [
    { type: "audio_url", audio_url: { url: "https://example.com/a1.mp3" }, role: "reference_audio" },
  ]);
  assert.throws(
    () =>
      buildVideoPayload({
        model: "seedance-2.5",
        prompt: "mix",
        image_url: "https://example.com/f1.png",
        last_frame_url: "https://example.com/f2.png",
        video_urls: ["https://example.com/v1.mp4"],
      }),
    /mixing/i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "seedance-2.5",
        prompt: "too many vids",
        video_urls: Array.from({ length: 4 }, (_, i) => `https://example.com/v${i}.mp4`),
      }),
    /at most 3 reference videos/i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "seedance-2.5",
        prompt: "too many auds",
        audio_urls: Array.from({ length: 4 }, (_, i) => `https://example.com/a${i}.mp3`),
      }),
    /at most 3 reference audios/i
  );
  assert.throws(
    () => buildVideoPayload({ model: "seedance-2.5", prompt: "http vid", video_urls: ["http://example.com/v.mp4"] }),
    /https:\/\//i
  );

  // 3) Wan 3.0 dual-writes video_urls/audio_urls + metadata.input.media WITHOUT empty images[], caps <=5, rejects mix
  const wanV2V = buildVideoPayload({
    model: "wan3.0-video",
    prompt: "character dance",
    duration: 5,
    resolution: "720p",
    video_urls: ["https://example.com/v1.mp4"],
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.equal("images" in wanV2V, false);
  assert.deepEqual(wanV2V.video_urls, ["https://example.com/v1.mp4"]);
  assert.deepEqual(wanV2V.audio_urls, ["https://example.com/a1.mp3"]);
  assert.deepEqual(wanV2V.metadata.input.media, [
    { type: "reference_video", url: "https://example.com/v1.mp4" },
    { type: "reference_audio", url: "https://example.com/a1.mp3" },
  ]);
  assert.throws(
    () =>
      buildVideoPayload({
        model: "wan3.0-video",
        prompt: "mix",
        image_url: "https://example.com/f1.png",
        video_urls: ["https://example.com/v1.mp4"],
      }),
    /mixing/i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "wan3.0-video",
        prompt: "too many vids",
        video_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/v${i}.mp4`),
      }),
    /at most 5 reference videos/i
  );
  assert.throws(
    () =>
      buildVideoPayload({
        model: "wan3.0-video",
        prompt: "too many auds",
        audio_urls: Array.from({ length: 6 }, (_, i) => `https://example.com/a${i}.mp3`),
      }),
    /at most 5 reference audios/i
  );

  // 4) MiniMax-H3-Max forwards video_url + audio_url into metadata.content (keeping 9-img cap independent); standard MiniMax-H3 rejects video_urls
  const h3MaxV2V = buildVideoPayload({
    model: "MiniMax-H3-Max",
    prompt: "extend clip",
    duration: 6,
    resolution: "768P",
    image_url: "https://example.com/f1.png",
    last_frame_url: "https://example.com/f2.png",
    reference_images: Array.from({ length: 9 }, (_, i) => `https://example.com/r${i}.png`),
    video_urls: ["https://example.com/v1.mp4"],
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.equal(h3MaxV2V.input_reference, undefined);
  assert.equal(h3MaxV2V.metadata.content.length, 11);
  assert.deepEqual(h3MaxV2V.metadata.content[9], {
    type: "video_url",
    video_url: { url: "https://example.com/v1.mp4" },
  });
  assert.deepEqual(h3MaxV2V.metadata.content[10], {
    type: "audio_url",
    audio_url: { url: "https://example.com/a1.mp3" },
    role: "reference_audio",
  });
  assert.throws(
    () =>
      buildVideoPayload({
        model: "MiniMax-H3",
        prompt: "no v2v on std",
        video_urls: ["https://example.com/v1.mp4"],
      }),
    /MiniMax-H3-Max/i
  );
  const h3StdAudio = buildVideoPayload({
    model: "MiniMax-H3",
    prompt: "audio ref",
    audio_urls: ["https://example.com/a1.mp3"],
  });
  assert.deepEqual(h3StdAudio.metadata.content, [
    { type: "audio_url", audio_url: { url: "https://example.com/a1.mp3" }, role: "reference_audio" },
  ]);

  // 5) Grok 1.5 rejects video_urls and audio_urls; Kling 4.5 rejects videos/reference_audios aliases
  assert.throws(
    () => buildVideoPayload({ model: "grok-imagine-video-1.5", prompt: "x", video_urls: ["https://example.com/v1.mp4"] }),
    /images only/i
  );
  assert.throws(
    () => buildVideoPayload({ model: "grok-imagine-video-1.5", prompt: "x", audio_urls: ["https://example.com/a1.mp3"] }),
    /images only/i
  );
  assert.throws(
    () => buildVideoPayload({ model: "kling-4.5-preview", prompt: "x", videos: ["https://example.com/v1.mp4"] }),
    /audio\/video/i
  );
  assert.throws(
    () => buildVideoPayload({ model: "kling-4.5-preview", prompt: "x", reference_audios: ["https://example.com/a1.mp3"] }),
    /audio\/video/i
  );

  // 6) Future video model fallback forwards videos & audios, enforces https://, and unwraps {url} / rejects non-string garbage
  const futureV2V = buildVideoPayload({
    model: "future-video-model-9",
    prompt: "future v2v",
    video_urls: [{ url: "https://example.com/v1.mp4" }, { video_url: { url: "https://example.com/v1.mp4" } }],
    audio_urls: [{ audio_url: { url: "https://example.com/a1.mp3" } }],
  });
  assert.deepEqual(futureV2V.videos, ["https://example.com/v1.mp4"]);
  assert.deepEqual(futureV2V.audios, ["https://example.com/a1.mp3"]);

  assert.throws(
    () => buildVideoPayload({ model: "future-video-model-9", prompt: "x", video_urls: ["http://example.com/v.mp4"] }),
    /https:\/\//i
  );
  for (const badEntry of [[{ foo: 1 }], [123], [true], 123]) {
    assert.throws(
      () => buildVideoPayload({ model: "future-video-model-9", prompt: "x", video_urls: badEntry }),
      /URL strings/i
    );
  }
  assert.throws(
    () =>
      buildVideoPayload({
        model: "happywan",
        prompt: "too many refs",
        reference_images: Array.from({ length: 51 }, (_, i) => `https://example.com/r${i}.png`),
      }),
    /at most 50 reference images/i
  );
});

test("MCP stdio tools/call enforces zero-silent-drop forwarding and $0 boundary rejections (incl. videos alias)", async () => {
  const receivedBodies = [];
  const mockApi = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.method === "POST" && req.url === "/v1/videos") {
        receivedBodies.push(JSON.parse(raw));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: `vid_${receivedBodies.length}`, status: "queued" }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise((resolve) => mockApi.listen(0, "127.0.0.1", resolve));
  const mockBaseUrl = `http://127.0.0.1:${mockApi.address().port}`;

  const proc = spawn(process.execPath, [ENTRY], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, MODELPOP_API_KEY: "sk-test-e2e-key", MODELPOP_BASE_URL: mockBaseUrl },
  });

  let buf = "";
  const pending = new Map();
  proc.stdout.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });

  const rpc = (id, method, params = {}) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout on ${method} #${id}`)), 15_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  try {
    await rpc(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "redteam-e2e", version: "1.0.0" },
    });

    // Valid V2V/A2V forwarding over real stdio JSON-RPC (4 models)
    const validCases = [
      {
        args: { model: "happywan", prompt: "motion", duration: 5, resolution: "720p", video_urls: ["https://example.com/v1.mp4"], audio_urls: ["https://example.com/a1.mp3"] },
        check: (b) => { assert.deepEqual(b.videos, ["https://example.com/v1.mp4"]); assert.deepEqual(b.audios, ["https://example.com/a1.mp3"]); },
      },
      {
        args: { model: "seedance-2.5", prompt: "restyle", duration: 5, resolution: "720p", video_urls: ["https://example.com/v1.mp4"], audio_urls: ["https://example.com/a1.mp3"] },
        check: (b) => { assert.deepEqual(b.videos, ["https://example.com/v1.mp4"]); assert.deepEqual(b.audio_urls, ["https://example.com/a1.mp3"]); assert.equal(b.metadata.content[0].type, "audio_url"); },
      },
      {
        args: { model: "wan3.0-video", prompt: "dance", duration: 5, resolution: "720p", video_urls: ["https://example.com/v1.mp4"], audio_urls: ["https://example.com/a1.mp3"] },
        check: (b) => { assert.deepEqual(b.video_urls, ["https://example.com/v1.mp4"]); assert.deepEqual(b.audio_urls, ["https://example.com/a1.mp3"]); assert.equal(b.metadata.input.media.length, 2); },
      },
      {
        args: { model: "MiniMax-H3-Max", prompt: "extend", duration: 6, resolution: "768P", video_urls: ["https://example.com/v1.mp4"], audio_urls: ["https://example.com/a1.mp3"] },
        check: (b) => { assert.equal(b.metadata.content.length, 2); assert.equal(b.metadata.content[0].type, "video_url"); assert.equal(b.metadata.content[1].type, "audio_url"); },
      },
    ];

    let id = 10;
    for (const tc of validCases) {
      const before = receivedBodies.length;
      const res = await rpc(id++, "tools/call", { name: "modelpop_generate_video", arguments: tc.args });
      assert.equal(res.result.isError, undefined, `expected success for ${tc.args.model}: ${JSON.stringify(res)}`);
      assert.equal(receivedBodies.length, before + 1);
      tc.check(receivedBodies[receivedBodies.length - 1]);
    }

    // 7 boundary rejections over real stdio JSON-RPC MUST return isError:true and NEVER hit /v1/videos!
    const rejectCases = [
      { model: "MiniMax-H3", prompt: "no v2v", video_urls: ["https://example.com/v1.mp4"] },
      { model: "grok-imagine-video-1.5", prompt: "no v2v", video_urls: ["https://example.com/v1.mp4"] },
      { model: "grok-imagine-video-1.5", prompt: "no a2v", audio_urls: ["https://example.com/a1.mp3"] },
      { model: "happywan", prompt: "mix", image_url: "https://example.com/f1.png", video_urls: ["https://example.com/v1.mp4"] },
      { model: "wan3.0-video", prompt: "mix", image_url: "https://example.com/f1.png", video_urls: ["https://example.com/v1.mp4"] },
      { model: "seedance-2.5", prompt: "mix flf", image_url: "https://example.com/f1.png", last_frame_url: "https://example.com/f2.png", video_urls: ["https://example.com/v1.mp4"] },
      { model: "kling-4.5-preview", prompt: "no videos alias", videos: ["https://example.com/v1.mp4"] },
    ];

    const countBeforeRejects = receivedBodies.length;
    for (const badArgs of rejectCases) {
      const res = await rpc(id++, "tools/call", { name: "modelpop_generate_video", arguments: badArgs });
      assert.equal(res.result.isError, true, `expected isError:true for ${JSON.stringify(badArgs)}, got ${JSON.stringify(res)}`);
      assert.equal(receivedBodies.length, countBeforeRejects, `must NOT call /v1/videos for ${JSON.stringify(badArgs)}`);
    }
  } finally {
    proc.kill();
    mockApi.close();
  }
});
