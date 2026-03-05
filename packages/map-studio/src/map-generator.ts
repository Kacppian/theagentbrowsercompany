import Anthropic from "@anthropic-ai/sdk";
import type { CrawlResult, UsabilityMap } from "./types.js";

export async function generateIntentMap(crawl: CrawlResult, objectives: string): Promise<UsabilityMap> {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const model = process.env.MAP_GEN_MODEL ?? "claude-sonnet-4-20250514";

  if (!process.env.ANTHROPIC_API_KEY) {
    return fallbackMap(crawl, objectives);
  }

  const compact = crawl.pages.map((p) => ({
    url: p.url,
    title: p.title,
    headings: p.headings.slice(0, 8),
    links: p.links.slice(0, 12),
    buttons: p.buttons.slice(0, 12),
    inputs: p.inputs.slice(0, 12),
    bodyText: p.bodyText.slice(0, 1200),
  }));

  const prompt = `You are generating a JSON usability map for browser automation.

Target site: ${crawl.site}
Start URL: ${crawl.startUrl}
User objectives: ${objectives || "General navigation, search, and extraction"}

Crawled pages (JSON):
${JSON.stringify(compact, null, 2)}

Output ONLY valid JSON for this schema:
{
  "site": "${crawl.site}",
  "lastCrawled": "YYYY-MM-DD",
  "flows": [
    {
      "name": "snake_case",
      "description": "...",
      "states": [
        {
          "name": "snake_case",
          "description": "...",
          "url": "optional",
          "actions": [
            {
              "name": "snake_case",
              "type": "click|fill|select|navigate|wait|extract",
              "selector": "optional",
              "ariaLabel": "optional",
              "value": "optional"
            }
          ],
          "data": [
            { "name": "field_name", "selector": "css", "type": "text|number|list|table" }
          ]
        }
      ]
    }
  ]
}

Rules:
- Build 3-6 practical flows the agent can execute.
- Prefer URL navigation when possible, then extraction selectors.
- Use robust, semantic selectors over brittle ones.
- Include at least one search/query flow if inputs exist.
- Include at least one generic extraction flow.
- Do not include markdown fences.`;

  const response = await client.messages.create({
    model,
    max_tokens: 3000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content[0]?.type === "text" ? response.content[0].text : "";
  const parsed = JSON.parse(stripMarkdownFences(text)) as UsabilityMap;

  validateMap(parsed, crawl.site);
  return parsed;
}

function validateMap(map: UsabilityMap, site: string): void {
  if (!map || typeof map !== "object") throw new Error("Map is not an object");
  if (map.site !== site) throw new Error(`Map site mismatch: expected ${site}, got ${map.site}`);
  if (!Array.isArray(map.flows) || map.flows.length === 0) throw new Error("Map has no flows");
  for (const flow of map.flows) {
    if (!flow.name || !Array.isArray(flow.states) || flow.states.length === 0) {
      throw new Error(`Invalid flow: ${flow.name || "unknown"}`);
    }
    for (const state of flow.states) {
      if (!Array.isArray(state.actions) || state.actions.length === 0) {
        throw new Error(`State has no actions: ${state.name || "unknown"}`);
      }
    }
  }
}

function fallbackMap(crawl: CrawlResult, objectives: string): UsabilityMap {
  const first = crawl.pages[0];
  const searchLike = first?.inputs.find((i) => /search|query|find/i.test(`${i.placeholder} ${i.ariaLabel}`));

  const flows: UsabilityMap["flows"] = [
    {
      name: "open_homepage",
      description: "Open the homepage and extract high-level content",
      states: [
        {
          name: "home",
          description: "Homepage",
          url: crawl.startUrl,
          actions: [
            { name: "navigate_home", type: "navigate" as const, value: crawl.startUrl },
            { name: "extract_page_text", type: "extract" as const, selector: "body" },
          ],
          data: [
            { name: "title", selector: "title", type: "text" as const },
            { name: "main_text", selector: "body", type: "text" as const },
            { name: "links", selector: "a[href]", type: "list" as const },
          ],
        },
      ],
    },
  ];

  if (searchLike) {
    flows.push({
      name: "search_site",
      description: `Search the site using visible search input. Objectives: ${objectives || "general lookup"}`,
      states: [
        {
          name: "home",
          description: "Homepage with search",
          actions: [
            { name: "navigate_home", type: "navigate", value: crawl.startUrl },
            {
              name: "fill_search",
              type: "fill",
              ariaLabel: searchLike.ariaLabel || undefined,
              selector: searchLike.ariaLabel ? undefined : "input[type='search'], input[name*='search'], input[placeholder*='Search']",
              value: "{{query}}",
            },
            { name: "extract_results", type: "extract", selector: "main, body" },
          ],
          data: [
            { name: "results_text", selector: "main, body", type: "text" },
          ],
        },
      ],
    });
  }

  return {
    site: crawl.site,
    lastCrawled: new Date().toISOString().slice(0, 10),
    flows,
  };
}

function stripMarkdownFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  return match ? match[1].trim() : trimmed;
}
