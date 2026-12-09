# ModelPop AI MCP Server (`modelpop-mcp-server`)

[![ModelPop AI MCP Server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/modelpop-ai/modelpop-mcp-server/badges/score.svg)](https://glama.ai/mcp/servers/modelpop-ai/modelpop-mcp-server)

Official **Model Context Protocol (MCP)** server for **[ModelPop AI](https://modelpop.dev)** — give **Claude Code**, **Cursor**, **Windsurf**, **Cline**, and **Claude Desktop** native tools to generate **Alibaba HappyWan (Wan 4)**, **Midjourney V8.2 / V7 (no Discord)**, **Seedance 2.5**, **MiniMax H3**, **GPT Image 2.6**, **NanoBanana Pro**, **Grok Imagine Video 1.5**, and **Wan 3.0** directly inside your AI coding agent or chat workspace.

- **One API key, prepaid USD pay-as-you-go** (`$0` monthly subscription, `0%` platform top-up fee, non-expiring credits)
- **Automatic `$0` refund** on failed image or async video tasks — live 30-day delivery & ledger-verified `$0` refund proof at [`modelpop.dev/api/public/reliability`](https://modelpop.dev/api/public/reliability) and [90-day independent monitor](https://modelpop-ai.github.io/status/)
- **Curated frontier-only catalog** — live pricing verifiable anytime via [`modelpop.dev/api/pricing`](https://modelpop.dev/api/pricing)

---

## Included MCP Tools

| Tool | Description | Auth Required |
| :--- | :--- | :--- |
| `modelpop_list_models` | Query live enabled models, descriptions, and official reference pricing from `/api/pricing` | No |
| `modelpop_midjourney_imagine` | Call **Midjourney V8.2** (sync 4 separate HD images, `--hd` native 2K), **V7**, or async **Imagine** over REST with zero Discord bot | Yes (`MODELPOP_API_KEY`) |
| `modelpop_generate_image` | Generate images with `gpt-image-2.6-flare`, `nano-banana-pro`, `Seedream5.5`, or Midjourney sync models | Yes (`MODELPOP_API_KEY`) |
| `modelpop_generate_video` | Submit text-to-video or image-to-video tasks (`happywan`, `grok-imagine-video-1.5`, `wan3.0-video`, `wan3.0-video-prime`, `MiniMax-H3`, `seedance-2.5`) | Yes (`MODELPOP_API_KEY`) |
| `modelpop_get_generation_task` | Poll status and output URLs for async generation tasks (`GET /generations/{task_id}`) | Yes (`MODELPOP_API_KEY`) |

---

## Quickstart

### 1. Clone & Install

```bash
git clone https://github.com/modelpop-ai/modelpop-mcp-server.git
cd modelpop-mcp-server
npm install
```

### 2. Configure in Claude Code

```bash
claude mcp add modelpop \
  -e MODELPOP_API_KEY="sk-your-modelpop-key" \
  -- node /absolute/path/to/modelpop-mcp-server/src/index.mjs
```

### 3. Configure in Cursor / Windsurf / Claude Desktop (`mcp.json`)

```json
{
  "mcpServers": {
    "modelpop": {
      "command": "node",
      "args": ["/absolute/path/to/modelpop-mcp-server/src/index.mjs"],
      "env": {
        "MODELPOP_API_KEY": "sk-your-modelpop-key"
      }
    }
  }
}
```

### 4. Example Prompts to Try

- *"List all available Midjourney and video models on ModelPop with live pricing."*
- *"Use ModelPop Midjourney V8.2 (`--hd --ar 16:9`) to generate a minimalist Scandinavian coffee studio hero shot."*
- *"Generate a 5-second 720p cinematic product video with `grok-imagine-video-1.5` from this keyframe image."*

---

## Links

- **Website & Web AI Studio:** [https://modelpop.dev](https://modelpop.dev)
- **Live Pricing & Model Catalog:** [https://modelpop.dev/pricing](https://modelpop.dev/pricing)
- **API Examples, Cost Calculator & n8n Workflows:** [modelpop-ai/modelpop-examples](https://github.com/modelpop-ai/modelpop-examples)
- **Support:** `support@modelpop.dev`

## License

MIT
