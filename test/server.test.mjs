import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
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

test("buildVideoPayload supports happywan 2-45s, -1 auto, first/last frame & reference images", () => {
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
  assert.equal(p.first_frame, "https://example.com/start.png");
  assert.equal(p.last_frame, "https://example.com/end.png");
  assert.deepEqual(p.reference_images, ["https://example.com/ref1.png"]);
  assert.equal(p.image_url, undefined);

  const autoDur = buildVideoPayload({ model: "happywan", prompt: "Auto clip", duration: -1 });
  assert.equal(autoDur.duration, -1);
  assert.equal(autoDur.resolution, "720P");
});

test("buildVideoPayload builds strict Metaso/Seedance/Wan3/Future payloads without invalid image_url", () => {
  const h3 = buildVideoPayload({
    model: "MiniMax-H3",
    prompt: "Ocean waves",
    duration: 10,
    aspect_ratio: "16:9",
    image_url: "https://example.com/a.png",
  });
  assert.equal(h3.resolution, "768P");
  assert.equal(h3.ratio, "16:9");
  assert.equal(h3.input_reference, "https://example.com/a.png");
  assert.equal(h3.image_url, undefined);
  assert.equal(h3.generate_audio, undefined);

  const sd = buildVideoPayload({
    model: "seedance-2.5",
    prompt: "Cyberpunk street",
    duration: 15,
    aspect_ratio: "9:16",
    generate_audio: true,
  });
  assert.equal(sd.resolution, "720p");
  assert.equal(sd.aspect_ratio, "9:16");
  assert.equal(sd.generate_audio, true);
  assert.equal(sd.metadata, undefined);

  const future = buildVideoPayload({
    model: "future-video-model-9",
    prompt: "Future model works Day 1",
    duration: 8,
    image_url: "https://example.com/kf.png",
  });
  assert.equal(future.model, "future-video-model-9");
  assert.equal(future.input_reference, "https://example.com/kf.png");
  assert.equal(defaultVideoResolution("future-video-model-9"), "720p");
});

test("MCP stdio server exposes dynamic tools and discovers happywan live from /api/pricing", async () => {
  const proc = spawn(process.execPath, [ENTRY], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, MODELPOP_API_KEY: "" },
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
    const videoTool = list.result.tools.find((t) => t.name === "modelpop_generate_video");
    assert.ok(videoTool, "modelpop_generate_video tool must exist");
    // Must be free-form string (NOT closed enum!) so happywan and all future models work Day 1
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
  } finally {
    proc.kill();
  }
});
