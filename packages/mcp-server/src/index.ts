#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Registry } from "@agentbrowser/registry";
import { Agent } from "@agentbrowser/agent";

const mapsDir = process.env.MAPS_DIR ?? Registry.defaultMapsDir();
const cdpEndpoint = process.env.CDP_ENDPOINT ?? "ws://127.0.0.1:9222";
const fallback = process.env.FALLBACK_TO_CHROMIUM === "true";

const agent = new Agent({
  mapsDir,
  browser: {
    cdpEndpoint,
    fallbackToChromium: fallback,
    headless: true,
  },
});

const registry = agent.getRegistry();

const server = new McpServer({
  name: "agentbrowser",
  version: "0.1.0",
});

server.tool(
  "list_sites",
  "List all sites with pre-mapped usability flows",
  {},
  async () => {
    const sites = registry.listSites();
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify({ sites }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "get_map",
  "Get the usability map for a specific site",
  { site: z.string().describe("The site domain (e.g., 'wikipedia.org')") },
  async ({ site }) => {
    const map = registry.getMap(site);
    if (!map) {
      return {
        content: [
          {
            type: "text" as const,
            text: `No map found for site: ${site}. Available: ${registry.listSites().join(", ")}`,
          },
        ],
        isError: true,
      };
    }
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(map, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "execute_intent",
  "Execute an intent on a mapped site using the pre-defined flow",
  {
    intent: z.string().describe("What you want to do (e.g., 'search_article', 'get_top_posts')"),
    site: z.string().describe("The site domain (e.g., 'wikipedia.org')"),
    params: z
      .record(z.string())
      .optional()
      .describe("Parameters for the flow (e.g., {query: 'Tokyo'})"),
  },
  async ({ intent, site, params }) => {
    try {
      const result = await agent.executeIntent(intent, site, params);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: !result.success,
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Execution error: ${(err as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("MCP server failed to start:", err);
  process.exit(1);
});
