#!/usr/bin/env node

import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crawlSite } from "./crawler.js";
import { generateIntentMap } from "./map-generator.js";
import { UI_HTML } from "./ui.js";
import type { CrawlJob } from "./types.js";

const port = Number(process.env.MAP_STUDIO_PORT ?? 3033);
const jobs = new Map<string, CrawlJob>();

const __dirname = dirname(fileURLToPath(import.meta.url));
const mapsDir = join(__dirname, "..", "..", "..", "maps");

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/") {
      return sendHtml(res, 200, UI_HTML);
    }

    if (req.method === "GET" && url.pathname === "/api/crawls") {
      const list = Array.from(jobs.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return sendJson(res, 200, list);
    }

    if (req.method === "POST" && url.pathname === "/api/crawls") {
      const body = await readJsonBody(req) as { url?: string; objectives?: string; maxPages?: number };
      if (!body.url) return sendJson(res, 400, { error: "url is required" });

      const job: CrawlJob = {
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: "queued",
        input: {
          url: body.url,
          objectives: body.objectives ?? "",
          maxPages: Math.max(1, Math.min(body.maxPages ?? 4, 8)),
        },
      };
      jobs.set(job.id, job);

      runJob(job.id).catch(() => {});
      return sendJson(res, 201, job);
    }

    const jobMatch = url.pathname.match(/^\/api\/crawls\/([^/]+)$/);
    if (req.method === "GET" && jobMatch) {
      const job = jobs.get(jobMatch[1]);
      if (!job) return sendJson(res, 404, { error: "job not found" });
      return sendJson(res, 200, job);
    }

    const saveMatch = url.pathname.match(/^\/api\/crawls\/([^/]+)\/save-map$/);
    if (req.method === "POST" && saveMatch) {
      const job = jobs.get(saveMatch[1]);
      if (!job) return sendJson(res, 404, { error: "job not found" });
      if (!job.generatedMap) return sendJson(res, 400, { error: "job has no generated map" });

      mkdirSync(mapsDir, { recursive: true });
      const safeSite = job.generatedMap.site.replace(/[^a-z0-9.-]/gi, "_");
      const outPath = join(mapsDir, `${safeSite}.json`);
      writeFileSync(outPath, JSON.stringify(job.generatedMap, null, 2));
      return sendJson(res, 200, { ok: true, path: outPath });
    }

    return sendJson(res, 404, { error: "not found" });
  } catch (err) {
    return sendJson(res, 500, { error: (err as Error).message });
  }
});

server.listen(port, () => {
  console.log(`Map Studio running at http://localhost:${port}`);
  console.log("Tip: set ANTHROPIC_API_KEY for high-quality map generation.");
});

async function runJob(id: string): Promise<void> {
  const job = jobs.get(id);
  if (!job) return;
  job.status = "running";
  job.updatedAt = new Date().toISOString();

  try {
    const crawl = await crawlSite(job.input.url, {
      maxPages: job.input.maxPages,
      cdpEndpoint: process.env.CDP_ENDPOINT,
      fallbackToChromium: true,
      headless: true,
    });
    job.crawl = crawl;
    job.generatedMap = await generateIntentMap(crawl, job.input.objectives);
    job.status = "completed";
    job.updatedAt = new Date().toISOString();
  } catch (err) {
    job.status = "failed";
    job.error = (err as Error).message;
    job.updatedAt = new Date().toISOString();
  }
}

function sendHtml(res: import("node:http").ServerResponse, code: number, html: string): void {
  res.writeHead(code, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}

function sendJson(res: import("node:http").ServerResponse, code: number, payload: unknown): void {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: import("node:http").IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf-8").trim();
  return raw ? JSON.parse(raw) : {};
}
