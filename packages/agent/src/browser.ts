import { chromium, type Browser, type Page } from "playwright-core";

export interface BrowserOptions {
  /** CDP endpoint URL. Defaults to Lightpanda at ws://127.0.0.1:9222 */
  cdpEndpoint?: string;
  /** If true, fall back to launching Chromium when CDP connection fails */
  fallbackToChromium?: boolean;
  /** Launch Chromium headless if falling back */
  headless?: boolean;
}

export class BrowserConnection {
  private browser: Browser | null = null;
  private page: Page | null = null;
  private usingFallback = false;

  constructor(private options: BrowserOptions = {}) {}

  get isConnected(): boolean {
    return this.browser !== null && this.browser.isConnected();
  }

  get isFallback(): boolean {
    return this.usingFallback;
  }

  async connect(): Promise<Page> {
    const endpoint = this.options.cdpEndpoint ?? "ws://127.0.0.1:9222";

    try {
      this.browser = await chromium.connectOverCDP(endpoint);
      const contexts = this.browser.contexts();
      const context = contexts.length > 0
        ? contexts[0]
        : await this.browser.newContext();
      const pages = context.pages();
      this.page = pages.length > 0 ? pages[0] : await context.newPage();
      this.usingFallback = false;
      return this.page;
    } catch (err) {
      if (this.options.fallbackToChromium) {
        console.warn(
          `Failed to connect to CDP at ${endpoint}, falling back to Chromium:`,
          (err as Error).message
        );
        this.browser = await chromium.launch({
          headless: this.options.headless ?? true,
        });
        const context = await this.browser.newContext();
        this.page = await context.newPage();
        this.usingFallback = true;
        return this.page;
      }
      throw err;
    }
  }

  getPage(): Page {
    if (!this.page) throw new Error("Not connected. Call connect() first.");
    return this.page;
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.page = null;
    }
  }
}
