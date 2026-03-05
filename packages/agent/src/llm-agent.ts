import type { Page } from "playwright-core";
import Anthropic from "@anthropic-ai/sdk";
import { Agent, type AgentOptions } from "./index.js";
import type { Flow } from "@agentbrowser/registry";

interface DomSnapshot {
  url: string;
  title: string;
  elements: string[];
  bodyText: string;
}

type BrowseAction =
  | { type: "navigate"; url: string }
  | { type: "click"; snapId: string }
  | { type: "fill"; snapId: string; value: string }
  | { type: "extract"; snapId?: string }
  | { type: "done"; answer: string };

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LLMAgentResult {
  answer: string;
  rawData: Record<string, unknown> | undefined;
  tokenUsage: TokenUsage;
  wallTimeMs: number;
  stepsCount: number;
  success: boolean;
  error?: string;
}

export class LLMAgent {
  private agent: Agent;
  private client: Anthropic;
  private model: string;
  private totalUsage: TokenUsage = { inputTokens: 0, outputTokens: 0 };

  constructor(
    agentOptions: AgentOptions = {},
    options?: { apiKey?: string; model?: string }
  ) {
    this.agent = new Agent(agentOptions);
    this.client = new Anthropic({ apiKey: options?.apiKey });
    this.model = options?.model ?? "claude-haiku-4-5-20251001";
  }

  getAgent(): Agent {
    return this.agent;
  }

  getTokenUsage(): TokenUsage {
    return { ...this.totalUsage };
  }

  resetTokenUsage(): void {
    this.totalUsage = { inputTokens: 0, outputTokens: 0 };
  }

  async ask(question: string, site: string): Promise<LLMAgentResult> {
    this.resetTokenUsage();
    const start = Date.now();

    // Step 1: Use LLM to pick the right flow and extract params
    const intentResult = await this.resolveIntent(question, site);
    if (!intentResult) {
      // No map or matching flow — fall back to LLM-driven browsing
      return this.browseWithLLM(question, site, start);
    }

    // Step 2: Execute the flow via the registry agent
    const execResult = await this.agent.executeIntent(
      intentResult.flowName,
      site,
      intentResult.params
    );

    if (!execResult.success) {
      // Still try to synthesize with whatever data we have
      const answer = await this.synthesizeAnswer(
        question,
        execResult.data ?? {},
        execResult.error
      );
      return {
        answer,
        rawData: execResult.data,
        tokenUsage: this.getTokenUsage(),
        wallTimeMs: Date.now() - start,
        stepsCount: execResult.steps.length,
        success: false,
        error: execResult.error,
      };
    }

    // Step 3: Synthesize a human-readable answer from raw data
    const answer = await this.synthesizeAnswer(question, execResult.data ?? {});

    return {
      answer,
      rawData: execResult.data,
      tokenUsage: this.getTokenUsage(),
      wallTimeMs: Date.now() - start,
      stepsCount: execResult.steps.length,
      success: true,
    };
  }

  async resolveIntent(
    question: string,
    site: string
  ): Promise<{ flowName: string; params: Record<string, string> } | null> {
    const registry = this.agent.getRegistry();
    const map = registry.getMap(site);
    if (!map) return null;

    const flowDescriptions = map.flows
      .map((f: Flow) => {
        const params = this.extractFlowParams(f);
        return `- name: "${f.name}"\n  description: "${f.description}"\n  parameters: ${params.length > 0 ? params.join(", ") : "none"}`;
      })
      .join("\n");

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: `You are a flow-selection assistant. Given a user question and available flows for the site "${site}", pick the best flow and extract parameters.

Available flows:
${flowDescriptions}

User question: "${question}"

Respond with ONLY valid JSON (no markdown, no explanation):
{"flow": "<flow_name>", "params": {"<param>": "<value>", ...}}

If no flow matches, respond: {"flow": null, "params": {}}`,
        },
      ],
    });

    this.trackUsage(response.usage);

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";
    try {
      const parsed = JSON.parse(stripMarkdownFences(text));
      if (!parsed.flow) return null;
      return { flowName: parsed.flow, params: parsed.params ?? {} };
    } catch {
      return null;
    }
  }

  async synthesizeAnswer(
    question: string,
    rawData: Record<string, unknown>,
    error?: string
  ): Promise<string> {
    const dataStr = JSON.stringify(rawData, null, 2).slice(0, 4000);
    const errorContext = error ? `\nNote: execution had an error: ${error}` : "";

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 500,
      messages: [
        {
          role: "user",
          content: `Given the following data extracted from a web page, answer the user's question concisely and accurately.

Question: "${question}"

Extracted data:
${dataStr}${errorContext}

Provide a direct, concise answer. If the data doesn't contain enough information, say so.`,
        },
      ],
    });

    this.trackUsage(response.usage);

    return response.content[0].type === "text"
      ? response.content[0].text
      : "Unable to synthesize answer.";
  }

  private async browseWithLLM(
    question: string,
    site: string,
    startTime: number,
    maxSteps = 10
  ): Promise<LLMAgentResult> {
    const page = await this.agent.getPage();
    const startUrl = `https://${site}`;
    const history: Array<{ action: string; result: string }> = [];
    let stepsCount = 0;

    try {
      await page.goto(startUrl);
      await page.waitForLoadState("domcontentloaded").catch(() => {});
    } catch (err) {
      return {
        answer: `Failed to navigate to ${startUrl}: ${(err as Error).message}`,
        rawData: undefined,
        tokenUsage: this.getTokenUsage(),
        wallTimeMs: Date.now() - startTime,
        stepsCount: 0,
        success: false,
        error: `Navigation failed: ${(err as Error).message}`,
      };
    }

    for (let step = 0; step < maxSteps; step++) {
      stepsCount++;

      const snapshot = await this.extractDomSnapshot(page);
      const action = await this.pickAction(question, snapshot, history);

      if (action.type === "done") {
        console.log(`  [browse] Done at step ${step + 1}`);
        return {
          answer: action.answer,
          rawData: { history, finalUrl: snapshot.url },
          tokenUsage: this.getTokenUsage(),
          wallTimeMs: Date.now() - startTime,
          stepsCount,
          success: true,
        };
      }

      console.log(`  [browse] Step ${step + 1}: ${this.describeAction(action)}`);
      const result = await this.executeAction(page, action);
      console.log(`  [browse]   → ${result}`);
      history.push({
        action: this.describeAction(action),
        result,
      });
    }

    // Max steps reached — ask LLM to synthesize from what we have
    const snapshot = await this.extractDomSnapshot(page);
    const finalAnswer = await this.synthesizeFallbackAnswer(
      question,
      snapshot,
      history
    );

    return {
      answer: finalAnswer,
      rawData: { history, finalUrl: snapshot.url },
      tokenUsage: this.getTokenUsage(),
      wallTimeMs: Date.now() - startTime,
      stepsCount,
      success: true,
    };
  }

  private async extractDomSnapshot(page: Page): Promise<DomSnapshot> {
    const snapshot = await page.evaluate(() => {
      const elements: string[] = [];
      let id = 0;

      const interactiveSelectors = "a[href], button, input, select, textarea, [role='button'], [role='link'], [role='tab'], [onclick]";
      const interactiveEls = document.querySelectorAll(interactiveSelectors);

      for (const el of interactiveEls) {
        if (id >= 80) break; // cap to keep snapshot small

        const htmlEl = el as HTMLElement;
        if (htmlEl.offsetParent === null && htmlEl.tagName !== "INPUT") continue; // skip hidden

        const snapId = `e${id}`;
        try {
          htmlEl.setAttribute("data-snap-id", snapId);
        } catch {
          // setAttribute may fail in rare cases
        }

        const tag = el.tagName.toLowerCase();
        const type = el.getAttribute("type") ?? "";
        const text = (htmlEl.innerText || el.getAttribute("aria-label") || el.getAttribute("placeholder") || "").slice(0, 60).trim();
        const href = el.getAttribute("href") ?? "";

        let desc = `[${snapId}] <${tag}`;
        if (type) desc += ` type="${type}"`;
        if (href) desc += ` href="${href.slice(0, 80)}"`;
        desc += `>`;
        if (text) desc += ` ${text}`;

        elements.push(desc);
        id++;
      }

      const bodyText = (document.body?.innerText || "").slice(0, 3000);

      return {
        url: window.location.href,
        title: document.title,
        elements,
        bodyText,
      };
    });

    return snapshot;
  }

  private async pickAction(
    question: string,
    snapshot: DomSnapshot,
    history: Array<{ action: string; result: string }>
  ): Promise<BrowseAction> {
    const historyStr =
      history.length > 0
        ? history
            .map((h, i) => `Step ${i + 1}: ${h.action} → ${h.result}`)
            .join("\n")
        : "None yet";

    const elementsStr = snapshot.elements.join("\n");

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 300,
      messages: [
        {
          role: "user",
          content: `You are a browser automation agent. Navigate a website to answer the user's question.

Question: "${question}"

Current page:
URL: ${snapshot.url}
Title: ${snapshot.title}

Interactive elements:
${elementsStr}

Visible text (truncated):
${snapshot.bodyText.slice(0, 1500)}

Previous actions:
${historyStr}

Choose ONE action. Respond with ONLY valid JSON (no markdown):

Actions:
- {"type":"navigate","url":"<full_url>"} — go to a URL
- {"type":"click","snapId":"<eN>"} — click an element
- {"type":"fill","snapId":"<eN>","value":"<text>"} — type into an input, then press Enter
- {"type":"extract"} — the page has the answer, extract it from visible text
- {"type":"done","answer":"<your_answer>"} — provide the final answer

If you can already answer from the visible text, use "done" directly.`,
        },
      ],
    });

    this.trackUsage(response.usage);

    const text =
      response.content[0].type === "text" ? response.content[0].text : "";
    try {
      return JSON.parse(stripMarkdownFences(text)) as BrowseAction;
    } catch {
      // Try to extract JSON object from the response
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          return JSON.parse(jsonMatch[0]) as BrowseAction;
        } catch {
          // fall through
        }
      }
      console.warn(`  [browse] Failed to parse action: ${text.slice(0, 200)}`);
      return { type: "done", answer: "Failed to parse LLM action." };
    }
  }

  private async executeAction(
    page: Page,
    action: BrowseAction
  ): Promise<string> {
    try {
      switch (action.type) {
        case "navigate": {
          await page.goto(action.url);
          await page.waitForLoadState("domcontentloaded").catch(() => {});
          return `Navigated to ${page.url()}`;
        }
        case "click": {
          const el = page.locator(`[data-snap-id="${action.snapId}"]`);
          await el.click({ timeout: 5000 });
          await page.waitForLoadState("domcontentloaded").catch(() => {});
          return `Clicked ${action.snapId}`;
        }
        case "fill": {
          const el = page.locator(`[data-snap-id="${action.snapId}"]`);
          await el.fill(action.value, { timeout: 5000 });
          await el.press("Enter");
          await page.waitForLoadState("domcontentloaded").catch(() => {});
          return `Filled ${action.snapId} with "${action.value}" and pressed Enter`;
        }
        case "extract": {
          const text = await page.evaluate(() =>
            (document.body?.innerText || "").slice(0, 3000)
          );
          return `Extracted text (${text.length} chars)`;
        }
        default:
          return "Unknown action type";
      }
    } catch (err) {
      return `Error: ${(err as Error).message}`;
    }
  }

  private describeAction(action: BrowseAction): string {
    switch (action.type) {
      case "navigate":
        return `navigate(${action.url})`;
      case "click":
        return `click(${action.snapId})`;
      case "fill":
        return `fill(${action.snapId}, "${action.value}")`;
      case "extract":
        return `extract()`;
      case "done":
        return `done`;
    }
  }

  private async synthesizeFallbackAnswer(
    question: string,
    snapshot: DomSnapshot,
    history: Array<{ action: string; result: string }>
  ): Promise<string> {
    const historyStr = history
      .map((h, i) => `Step ${i + 1}: ${h.action} → ${h.result}`)
      .join("\n");

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 500,
      messages: [
        {
          role: "user",
          content: `You were browsing a website to answer a question but ran out of steps.

Question: "${question}"

Current page URL: ${snapshot.url}
Current page title: ${snapshot.title}

Visible text:
${snapshot.bodyText.slice(0, 2000)}

Actions taken:
${historyStr}

Based on all available information, provide the best answer you can. If you cannot answer, explain what you found.`,
        },
      ],
    });

    this.trackUsage(response.usage);

    return response.content[0].type === "text"
      ? response.content[0].text
      : "Unable to synthesize answer from browsing session.";
  }

  private extractFlowParams(flow: Flow): string[] {
    const params = new Set<string>();
    for (const state of flow.states) {
      for (const action of state.actions) {
        if (action.value) {
          const matches = action.value.matchAll(/\{\{(\w+)\}\}/g);
          for (const match of matches) {
            params.add(match[1]);
          }
        }
      }
    }
    return Array.from(params);
  }

  private trackUsage(usage: { input_tokens: number; output_tokens: number }): void {
    this.totalUsage.inputTokens += usage.input_tokens;
    this.totalUsage.outputTokens += usage.output_tokens;
  }

  async close(): Promise<void> {
    await this.agent.close();
  }
}

function stripMarkdownFences(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?\s*```$/);
  return match ? match[1].trim() : trimmed;
}
