# ModelPop AI (ModelPopAI) MCP Server (`modelpop-mcp-server`)

[![ModelPop AI MCP Server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/modelpop-ai/modelpop-mcp-server/badges/score.svg)](https://glama.ai/mcp/servers/modelpop-ai/modelpop-mcp-server) [![mcptry](https://mcptry.com/badge/io.github.modelpop-ai/modelpop-mcp-server)](https://mcptry.com/servers/io.github.modelpop-ai/modelpop-mcp-server) [![npm version](https://img.shields.io/npm/v/modelpop-mcp-server.svg)](https://www.npmjs.com/package/modelpop-mcp-server) [![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-modelpop-ai-modelpop-mcp-server-7a07c7a8/badge.svg)](https://www.tensorblock.co/mcp/servers/github-modelpop-ai-modelpop-mcp-server-7a07c7a8) [![M8ven Verified](https://m8ven.ai/badge/mcp/modelpop-ai-modelpop-mcp-server-347hcm?variant=verified&v=a91686d62cfec2aa1432c5c389fd42a9)](https://m8ven.ai/mcp/modelpop-ai-modelpop-mcp-server-347hcm?s=readme) [![ModelPop AI MCP on mcprush](https://mcprush.com/badge/modelpop-ai-mcp/score.svg)](https://mcprush.com/to/modelpop-ai-mcp?ref=badge) [![ModelPop AI MCP Server — listed on Serverdex](https://serverdex.io/brand/badge.svg)](https://serverdex.io/server/io-github-modelpop-ai-modelpop-mcp-server?utm_source=badge) [![Modelpop Mcp Server on AI Agents Listing](https://aiagentslisting.com/modelpop-mcp-server/badge.svg?claim=aa74e1700e933a4250e93d05ae6f224a)](https://aiagentslisting.com/mcp/modelpop-mcp-server)

Official **Model Context Protocol (MCP)** server for **[ModelPop AI (ModelPopAI)](https://modelpop.dev/)** (published on **[npm](https://www.npmjs.com/package/modelpop-mcp-server)** & **[Official MCP Registry](https://registry.modelcontextprotocol.io/v0/servers?search=modelpop)** as `io.github.modelpop-ai/modelpop-mcp-server`, ranked **#1 / 5,658** in Design & Creative on **[mcptry 100/100](https://mcptry.com/servers/io.github.modelpop-ai/modelpop-mcp-server)**) — give **Claude Code**, **Cursor**, **Windsurf**, **Cline**, and **Claude Desktop** dynamic native tools to call **Meta Muse Video 2.0 (`muse-video-2`, `$0.032/s` 720P 4–30s, `-60%` vs Meta official, 20 imgs/5 videos/5 audios `$0` extra)**, **ByteDance Seedance 2.6 (`seedance-2.6` 720p/1080p/4K & `seedance-2.6-flash`, 25%–33% off BytePlus, 3-tier cross-site redundant, full Omni-Reference incl. `video_urls`)**, **Kling 4.5 Preview (`kling-4.5-preview`, 1080P 4–45s native audio, `$0.149/s`, 2-tier redundant)**, **Sand AI Magi-2 (`magi-2`, 1080P native audio-video, 4–30s, `$0.072/s`)**, **Google Nano Banana 3 (`nano-banana-3` 1K/2K/4K, transparency & 14-ref edits)**, **Alibaba HappyWan (Wan 4)**, **Midjourney V9 / V8.2 / V7 (no Discord)**, **Seedance 2.5 / 2.0**, **MiniMax H3 / H3-Max**, **GPT Image 2.6**, **NanoBanana Pro / 2.1**, **Seedream 5.5**, **Grok Imagine Video 1.5**, **Wan 3.0 / Prime**, and **every newly added model** automatically via live catalog discovery — sharing one prepaid USD balance with frontier text LLMs (`claude-fable-5-2` `$2.48/$12.40`, `claude-opus-5-6` `$1.25/$6.25`, `claude-sonnet-5-6` `$0.62/$3.10`, all `-69%`, and `gpt-6.3-astra` `$1.80/$9.00`).

- **MCP `2025-03-26` tool annotations & dynamic routing (`v1.1.14`)**: All 5 tools publish `readOnlyHint` / `destructiveHint` / `openWorldHint` metadata, and `modelpop_generate_video` + `modelpop_generate_image` accept any model ID returned by `modelpop_list_models` (no hardcoded closed allowlist), with dedicated validated payload builders and zero-silent-drop `video_urls` / `audio_urls` forwarding or explicit boundary validation across `muse-video-2`, `seedance-2.6` / `2.6-flash`, `kling-4.5-preview`, `magi-2`, `happywan`, `MiniMax-H3` / `H3-Max`, `seedance-2.5`, `wan3.0`, and `grok-1.5` plus automatic unified `/v1/videos` submission & polling (`GET /v1/videos/{task_id}` and `GET /generations/{task_id}`).
- **One API key, prepaid USD pay-as-you-go** (`$5 / $20 / $50 / $100` via Waffo Pancake MoR — Visa, Mastercard, AMEX, JCB, Apple Pay, Google Pay, Alipay, WeChat Pay & 18 global/local wallets · `$0` monthly subscription, `0%` platform top-up fee, non-expiring credits, native **`Idempotency-Key`** 24h duplicate-charge protection; consumed API credits are strictly non-refundable, while remaining unused balance is refundable pro-rata within 14 calendar days)
- **No charge for failed generations (automatic `$0` refund)** on failed image or async video tasks — live 30-day delivery & ledger-verified `$0` refund proof at [`modelpop.dev/api/public/reliability`](https://modelpop.dev/api/public/reliability) and [90-day independent monitor](https://modelpop-ai.github.io/status/)
- **Curated frontier-only catalog** — live pricing verifiable anytime via [`modelpop.dev/api/pricing`](https://modelpop.dev/api/pricing)

---

## Included MCP Tools

| Tool | Description | Auth Required |
| :--- | :--- | :--- |
| `modelpop_list_models` | Query live enabled models, readable descriptions, endpoints, and official reference pricing from `/api/pricing` | No |
| `modelpop_midjourney_imagine` | Call **Midjourney V9** (sync 4 pre-split PNGs/call: `$0.196` 1K / `$0.300` native 2K `--hd`, `--thinking` `$0` extra), **V8.2** (sync 4 separate HD images, `--hd` native 2K), **V7**, or async **Imagine** (`$0.045/grid`) over REST with zero Discord bot | Yes (`MODELPOP_API_KEY`) |
| `modelpop_generate_image` | Generate or edit images with any enabled image model (`nano-banana-3` 1K/2K `$0.019` · 4K `$0.024`, `gpt-image-2.6-flare`, `nano-banana-pro`, `nano-banana-2.1`, `Seedream5.5`, Midjourney sync, or future image models), supporting optional `size`, `aspect_ratio`, `resolution`, `image`, and multi-image `images[]` (up to 14 refs) | Yes (`MODELPOP_API_KEY`) |
| `modelpop_generate_video` | Submit async text-to-video, first/last-frame, or multi-reference (`reference_images`, `video_urls`, `audio_urls`) video tasks to unified `POST /v1/videos` for **any** enabled video model (`muse-video-2` `$0.032/s` 720P 4–30s w/ `$0` ref surcharge, `seedance-2.6` 720p/1080p/4K 4–30s 3-tier redundant, `seedance-2.6-flash`, `kling-4.5-preview` 1080P 4–45s 2-tier redundant, `magi-2` 1080P 4–30s, `happywan` 4–45s, `seedance-2.5`, `MiniMax-H3` 4–15s (`H3-Max` 4–30s), `wan3.0-video`, `grok-imagine-video-1.5`, and all future launches) | Yes (`MODELPOP_API_KEY`) |
| `modelpop_get_generation_task` | Poll status and output URLs for async video tasks (`GET /v1/videos/{task_id}`) and async generation tasks (`GET /generations/{task_id}`) with automatic fallback (`task_type="auto"`) | Yes (`MODELPOP_API_KEY`) |

---

## Quickstart

### Option A (Fastest · Zero-Install Hosted Streamable HTTP MCP)

Connect directly to ModelPop's hosted remote MCP endpoint (**`https://modelpop.dev/mcp`**, MCP `2025-03-26` Streamable HTTP) — **no `npm`, `npx`, Node.js, or local clone required**:

#### Claude Code (1-Line Remote HTTP)

```bash
claude mcp add --transport http modelpop https://modelpop.dev/mcp \
  --header "Authorization: Bearer sk-your-modelpop-key"
```

#### Cursor / Windsurf / Cline (`mcp.json`)

```json
{
  "mcpServers": {
    "modelpop": {
      "url": "https://modelpop.dev/mcp",
      "headers": {
        "Authorization": "Bearer sk-your-modelpop-key"
      }
    }
  }
}
```

- **Machine-Readable MCP & A2A Discovery Manifests:** [`/.well-known/mcp.json`](https://modelpop.dev/.well-known/mcp.json) · [`/.well-known/mcp/server-card.json`](https://modelpop.dev/.well-known/mcp/server-card.json) · [`/.well-known/agent-card.json`](https://modelpop.dev/.well-known/agent-card.json)
- *(No API key is required to test `initialize`, `tools/list`, or `modelpop_list_models`.)*

---

### Option B (Local `stdio` via 1-Line `npx`)

#### 1. Configure in Claude Code

```bash
claude mcp add modelpop \
  -e MODELPOP_API_KEY="sk-your-modelpop-key" \
  -- npx -y modelpop-mcp-server
```

#### 2. Configure in Cursor / Windsurf / Claude Desktop (`mcp.json`)

```json
{
  "mcpServers": {
    "modelpop": {
      "command": "npx",
      "args": ["-y", "modelpop-mcp-server"],
      "env": {
        "MODELPOP_API_KEY": "sk-your-modelpop-key"
      }
    }
  }
}
```

*(Prefer running from source? `git clone https://github.com/modelpop-ai/modelpop-mcp-server.git && cd modelpop-mcp-server && npm install` and point `command` to `node /absolute/path/to/modelpop-mcp-server/src/index.mjs`.)*

### 3. Example Prompts to Try

- *"List all available video models on ModelPop with live pricing."*
- *"Generate a 6-second 1080P cinematic clip with synchronized native audio using `magi-2` (`$0.072/s`) or `happywan` on ModelPop."*
- *"Use ModelPop Midjourney V8.2 (`--hd --ar 16:9`) to generate a minimalist Scandinavian coffee studio hero shot."*
- *"Generate a 5-second 720p video with `seedance-2.5` or `MiniMax-H3` from this keyframe image and poll until ready."*

---

## Links

- **Website & Web AI Studio:** [https://modelpop.dev](https://modelpop.dev) · [Web AI Studio](https://modelpop.dev/studio)
- **Hosted Remote Streamable HTTP MCP:** [https://modelpop.dev/mcp](https://modelpop.dev/mcp) ([discovery manifest](https://modelpop.dev/.well-known/mcp.json))
- **Interactive API Cost & Savings Calculator:** [https://modelpop.dev/calculator](https://modelpop.dev/calculator)
- **Live Pricing & 12 Provider Hubs:** [https://modelpop.dev/pricing](https://modelpop.dev/pricing) · [https://modelpop.dev/providers](https://modelpop.dev/providers) ([Meta Muse Video 2.0](https://modelpop.dev/providers/meta))
- **Official Agent Skills (`npx skills add modelpop-ai/skills` · [skills-hub.ai Grade A 100/100](https://skills-hub.ai/skills/modelpop-api)):** [modelpop-ai/skills](https://github.com/modelpop-ai/skills)
- **109 Verified Prompts & 13 Model API Spec Hubs (`Accept: text/markdown`):** [https://modelpop.dev/prompts](https://modelpop.dev/prompts) ([Seedance 2.6](https://modelpop.dev/prompts/model/seedance-2.6) · [Kling 4.5](https://modelpop.dev/prompts/model/kling-4.5) · [Magi-2](https://modelpop.dev/prompts/model/magi-2) · [HappyWan](https://modelpop.dev/prompts/model/happywan) · [Nano Banana 3/Pro](https://modelpop.dev/prompts/model/nano-banana) · [Seedance 2.5](https://modelpop.dev/prompts/model/seedance-2.5) · [MiniMax-H3](https://modelpop.dev/prompts/model/minimax-h3) · [GPT Image 2.6](https://modelpop.dev/prompts/model/gpt-image-2.6) · [Midjourney REST](https://modelpop.dev/prompts/model/midjourney))
- **Engineering Guides & RSS 2.0 Feed:** [https://modelpop.dev/blog](https://modelpop.dev/blog) · [https://modelpop.dev/rss.xml](https://modelpop.dev/rss.xml)
- **Claude Opus 5.6 vs Sonnet 5.6 Pricing & Migration Guide (-69%):** [https://modelpop.dev/blog/claude-opus-5-6-vs-sonnet-5-6-api-pricing-migration-2026](https://modelpop.dev/blog/claude-opus-5-6-vs-sonnet-5-6-api-pricing-migration-2026)
- **Seedance 2.6 vs Kling 4.5 Preview API Pricing Guide:** [https://modelpop.dev/blog/seedance-2-6-vs-kling-4-5-api-pricing-guide-2026](https://modelpop.dev/blog/seedance-2-6-vs-kling-4-5-api-pricing-guide-2026)
- **Nano Banana 3 Pricing Audit ($0.019 1K/2K · $0.024 4K):** [https://modelpop.dev/blog/nano-banana-3-api-pricing-comparison-guide-2026](https://modelpop.dev/blog/nano-banana-3-api-pricing-comparison-guide-2026)
- **HappyWan (Wan 4) vs Seedance 2.5 Audit:** [https://modelpop.dev/blog/happywan-vs-seedance-2-5-video-api-pricing-comparison-2026](https://modelpop.dev/blog/happywan-vs-seedance-2-5-video-api-pricing-comparison-2026)
- **API Examples, Cost Calculator & Adapters:** [modelpop-ai/modelpop-examples](https://github.com/modelpop-ai/modelpop-examples)
- **Official ComfyUI Custom Nodes:** [modelpop-ai/comfyui-modelpop](https://github.com/modelpop-ai/comfyui-modelpop)
- **Official n8n Community Node:** [modelpop-ai/n8n-nodes-modelpop](https://github.com/modelpop-ai/n8n-nodes-modelpop)
- **Support:** `support@modelpop.dev`

## License

MIT
