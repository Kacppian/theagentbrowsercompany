# AgentBrowser: The Intent Layer Between AI Agents and the Internet

## The Problem

Every AI agent that needs to interact with the outside world — research assistants, sales tools, monitoring systems, data pipelines — faces the same fragmented mess. Some services have APIs. Some have MCP servers. Most have only a website. The agent developer is left stitching together a different integration for every service, and when a site redesigns its UI or an API changes, everything breaks.

The current solutions each solve a piece of this but not the whole thing. MCPs give structured access to individual services, but every MCP is a separate integration — there are already hundreds, each with its own schema, auth model, and quirks. Browser agents (Browser Use, etc.) can navigate any site but are slow (~60s per question), expensive (~$0.03+), and fragile. Web scraping is brittle by design. No one is solving the unified problem: **an agent should be able to express an intent — "find the top post on Reddit" — and the system should figure out the best way to fulfill it, whether that's an MCP call, an API, or driving a browser.**

## What We're Building

A unified intent-resolution layer that sits between AI agents and the internet. The agent says what it wants. We figure out how to get it — routing through the fastest, cheapest, most reliable path available.

Three execution tiers, one interface:

**Tier 1 — MCP / API (instant):** If a structured integration exists for the service (an MCP server, a REST API), route through it. Fastest and most reliable. The agent developer doesn't need to know which MCP to install or how its schema works — our registry maps intents to the right tool automatically.

**Tier 2 — Mapped Browser (fast path):** For sites with no API but high traffic, we maintain declarative "maps" — pre-built navigation flows. The LLM picks the right flow, the engine executes it mechanically. Two LLM calls, ~4 seconds, ~$0.006 per query.

**Tier 3 — LLM-Driven Browser (universal fallback):** For anything unmapped, the LLM drives a browser step-by-step using text-only DOM snapshots — no screenshots, no vision models. More expensive (~$0.04) but works on any website without prior setup. Still 7x faster than screenshot-based competitors.

The key insight: **agents shouldn't have to know how websites work.** They express intent, we resolve it. Maps and MCPs are optimizations that make known paths fast. The browser fallback ensures nothing is out of reach.

## Semantic Resilience — Why Maps Don't Break

Traditional scrapers break when a site changes its HTML. Our maps are semantically defined — they describe *what* to do ("click the search box", "extract the first result"), not *how* the DOM is structured. When a site redesigns, the LLM re-interprets the semantic description against the new DOM. A button that moved from a `<div>` to a `<button>`, or a class name that changed from `search-input` to `SearchBox_input__x7k2` — these don't break semantic maps the way they break CSS selectors.

When a semantic drift is too large for automatic resolution, the failed execution gets flagged, and the map can be updated — either by us, by the community, or eventually by an LLM that proposes a fix. **This creates a network effect: every query is an implicit test of our maps. More users means faster detection of drift, faster fixes, and higher reliability for everyone.** Sites with the most queries get the most testing and the most resilient maps.

## Why This Matters Now

Three things converged:

1. **LLMs got cheap and structured enough** — Haiku at $0.80/MTok can reliably pick the right DOM element from a text list. A year ago this wasn't possible.
2. **The MCP ecosystem exploded** — there are hundreds of MCP servers but no unifying layer. Developers are drowning in integrations.
3. **Every company is building agents** — and every agent needs web access. This is becoming infrastructure, not a feature.

## Market

**Direct competitors:** Browser Use (YC-backed, screenshot-based), Browserbase (browser infrastructure), Apify (scraping platform), individual MCP servers. Each solves one slice. No one is building the unified intent layer.

**Customers:** Any company building AI agents that interact with the web. AI research tools, sales intelligence, competitive monitoring, customer support agents, and the massive "AI assistant" category. The wedge is developer tools — an SDK and API that any agent framework plugs into.

## Business Model

**Usage-based infrastructure pricing.** Developers call our API or SDK with an intent + target site. We charge per query, tiered by execution path:

- MCP/API routes: cheapest (near-zero marginal cost)
- Mapped browser: mid-tier
- Unmapped browser fallback: highest tier

This creates a natural incentive loop: high-traffic sites get mapped, which lowers our cost to serve them, which improves margins over time. The registry of maps + MCP integrations is a compounding asset — it gets more valuable with every site added and every query processed.

## Network Effects

1. **Map quality improves with usage** — every query implicitly tests a map. More users = faster drift detection = more reliable maps for everyone.
2. **Coverage expands with demand** — the most-queried unmapped sites surface organically, prioritizing what to map next.
3. **Community/marketplace potential** — developers can contribute maps for niche sites, creating long-tail coverage no single team could build.

## Current State

Working prototype with SDK, benchmark suite, and 5 site maps. Head-to-head benchmarks against Browser Use show we match or beat on answer quality while being 7-15x faster and 5x cheaper on mapped sites. The LLM browser fallback works on unmapped sites at comparable cost to Browser Use but 7x the speed.

## What's Next

1. Harden the browser fallback — handle Cloudflare, SPAs, and edge cases
2. Build the MCP routing layer — unify the top 20 MCP servers behind our intent interface
3. Ship as a hosted API — developers shouldn't need to run Playwright themselves
4. Expand maps to 30-50 top sites (covering the majority of agent web queries)
5. Build drift detection and auto-repair pipeline
