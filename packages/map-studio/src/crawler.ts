import { chromium, type Browser, type Page } from "playwright-core";
import type { CrawlResult, PageSnapshot } from "./types.js";

interface CrawlOptions {
  cdpEndpoint?: string;
  fallbackToChromium?: boolean;
  headless?: boolean;
  maxPages?: number;
}

export async function crawlSite(startUrl: string, options: CrawlOptions = {}): Promise<CrawlResult> {
  const browser = await connectBrowser(options);
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    const normalized = normalizeUrl(startUrl);
    const root = new URL(normalized);
    const maxPages = Math.max(1, Math.min(options.maxPages ?? 4, 8));
    const queue: string[] = [normalized];
    const seen = new Set<string>();
    const snapshots: PageSnapshot[] = [];

    while (queue.length > 0 && snapshots.length < maxPages) {
      const next = queue.shift();
      if (!next || seen.has(next)) continue;
      seen.add(next);

      try {
        await page.goto(next, { waitUntil: "domcontentloaded", timeout: 20000 });
        const shot = await snapshotPage(page);
        snapshots.push(shot);

        const links = shot.links
          .map((l) => l.href)
          .filter((href) => {
            try {
              const u = new URL(href);
              return u.hostname === root.hostname;
            } catch {
              return false;
            }
          })
          .slice(0, 12);

        for (const link of links) {
          if (!seen.has(link) && !queue.includes(link)) {
            queue.push(link);
          }
          if (queue.length > 50) break;
        }
      } catch {
        continue;
      }
    }

    return {
      startUrl: normalized,
      site: root.hostname,
      pages: snapshots,
    };
  } finally {
    await browser.close();
  }
}

async function connectBrowser(options: CrawlOptions): Promise<Browser> {
  const endpoint = options.cdpEndpoint ?? process.env.CDP_ENDPOINT ?? "ws://127.0.0.1:9222";

  try {
    return await chromium.connectOverCDP(endpoint);
  } catch (err) {
    if (options.fallbackToChromium ?? true) {
      return chromium.launch({ headless: options.headless ?? true });
    }
    throw err;
  }
}

async function snapshotPage(page: Page): Promise<PageSnapshot> {
  return page.evaluate(() => {
    const trim = (v: string, n: number) => v.trim().replace(/\s+/g, " ").slice(0, n);
    const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
      .map((el) => trim(el.textContent || "", 120))
      .filter(Boolean)
      .slice(0, 20);

    const links = Array.from(document.querySelectorAll("a[href]"))
      .map((a) => ({
        text: trim((a.textContent || "") || a.getAttribute("aria-label") || "", 100),
        href: (a as HTMLAnchorElement).href,
      }))
      .filter((l) => l.href)
      .slice(0, 80);

    const buttons = Array.from(document.querySelectorAll("button, [role='button'], input[type='submit']"))
      .map((el) =>
        trim(
          (el as HTMLElement).innerText ||
            el.getAttribute("aria-label") ||
            el.getAttribute("value") ||
            "",
          80
        )
      )
      .filter(Boolean)
      .slice(0, 30);

    const inputs = Array.from(document.querySelectorAll("input, textarea, select"))
      .map((el) => ({
        type: el.getAttribute("type") || el.tagName.toLowerCase(),
        placeholder: trim(el.getAttribute("placeholder") || "", 100),
        ariaLabel: trim(el.getAttribute("aria-label") || "", 100),
      }))
      .slice(0, 40);

    return {
      url: window.location.href,
      title: document.title,
      headings,
      links,
      buttons,
      inputs,
      bodyText: trim(document.body?.innerText || "", 3000),
    };
  });
}

function normalizeUrl(raw: string): string {
  const val = raw.trim();
  if (!val) throw new Error("URL is required");
  if (/^https?:\/\//i.test(val)) return val;
  return `https://${val}`;
}
