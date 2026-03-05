# AgentBrowserCompany

Validating the Registry Hypothesis: **pre-mapped behavioral knowledge of websites measurably improves agent task completion vs. blind navigation.**

## Architecture

```
Claude (or any LLM)
    │
    │ calls MCP tools
    ▼
┌──────────────────────┐
│  Intent MCP Server   │  ← "search_wikipedia", "find_hn_post"
│  (uniform interface) │
├──────────────────────┤
│  Intent-to-Flow      │  ← looks up pre-mapped flows
│  Registry            │     from maps/*.json
├──────────────────────┤
│  Execution Agent     │  ← follows the plan step-by-step
│  (Playwright + LP)   │     using Lightpanda via CDP
└──────────────────────┘
```

## Quick Start

```bash
pnpm install
pnpm build

# Start Lightpanda (required for lightpanda variants)
lightpanda serve

# Run our agent benchmark
node packages/benchmark/dist/run-ours.js ours-lightpanda-maps
node packages/benchmark/dist/run-ours.js ours-chromium-maps
node packages/benchmark/dist/run-ours.js ours-lightpanda-nomaps

# Run Browser Use baseline (requires Python + browser-use)
pip install browser-use langchain-anthropic
python packages/benchmark/src/run-browser-use.py

# Compare results
node packages/benchmark/dist/compare.js
```

## MCP Server

Add to Claude Desktop config:

```json
{
  "mcpServers": {
    "agentbrowser": {
      "command": "node",
      "args": ["path/to/packages/mcp-server/dist/index.js"],
      "env": {
        "CDP_ENDPOINT": "ws://127.0.0.1:9222",
        "FALLBACK_TO_CHROMIUM": "true"
      }
    }
  }
}
```

**Tools:**
- `list_sites` - List all mapped sites
- `get_map` - Get usability map for a site
- `execute_intent` - Execute a pre-mapped flow on a site

## Map Studio (UI for Crawls + Map Generation)

You can run a local UI to create and manage crawl jobs, then generate intent maps from any URL.

```bash
pnpm build
node packages/map-studio/dist/index.js
```

Open `http://localhost:3033`.

- Enter a URL and optional objectives
- Start a crawl job (agentic crawl via Playwright)
- Inspect generated map JSON
- Save the generated map into `maps/<domain>.json`

Environment variables:
- `ANTHROPIC_API_KEY` - enables LLM-based map generation (recommended)
- `MAP_GEN_MODEL` - override model (default `claude-sonnet-4-20250514`)
- `CDP_ENDPOINT` - browser CDP endpoint (defaults to `ws://127.0.0.1:9222`)
- `MAP_STUDIO_PORT` - UI server port (default `3033`)

## Benchmark Variants

| Variant | Browser | Maps | Purpose |
|---|---|---|---|
| Browser Use (baseline) | Chromium | None | Current state of the art |
| Ours (Lightpanda + maps) | Lightpanda | Yes | Full vision |
| Ours (Chromium + maps) | Chromium | Yes | Isolate map effect |
| Ours (Lightpanda, no maps) | Lightpanda | None | Isolate browser effect |

## Packages

- **`@agentbrowser/registry`** - Intent-to-flow registry + planner
- **`@agentbrowser/agent`** - Execution agent (Playwright + CDP)
- **`@agentbrowser/mcp-server`** - MCP server (stdio transport)
- **`@agentbrowser/benchmark`** - Head-to-head comparison suite
