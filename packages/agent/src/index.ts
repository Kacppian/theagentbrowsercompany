import type { Page } from "playwright-core";
import { Registry, type ExecutionPlan, type ExecutionResult } from "@agentbrowser/registry";
import { BrowserConnection, type BrowserOptions } from "./browser.js";
import { Executor, type ExecutorOptions } from "./executor.js";

export { BrowserConnection, type BrowserOptions } from "./browser.js";
export { Executor, type ExecutorOptions } from "./executor.js";
export { LLMAgent, type LLMAgentResult, type TokenUsage } from "./llm-agent.js";

export interface AgentOptions {
  browser?: BrowserOptions;
  executor?: ExecutorOptions;
  mapsDir?: string;
}

export class Agent {
  private registry: Registry;
  private connection: BrowserConnection;
  private executor: Executor | null = null;

  constructor(private options: AgentOptions = {}) {
    this.registry = new Registry(options.mapsDir ?? Registry.defaultMapsDir());
    this.connection = new BrowserConnection(options.browser);
  }

  getRegistry(): Registry {
    return this.registry;
  }

  async connect(): Promise<void> {
    const page = await this.connection.connect();
    this.executor = new Executor(page, this.options.executor);
  }

  async executeIntent(
    intent: string,
    site: string,
    params?: Record<string, string>
  ): Promise<ExecutionResult> {
    if (!this.executor) {
      await this.connect();
    }

    const plan = this.registry.resolveIntent(intent, site, params);
    if (!plan) {
      return {
        success: false,
        steps: [],
        error: `No matching flow found for intent "${intent}" on site "${site}"`,
      };
    }

    return this.executePlan(plan);
  }

  async executePlan(plan: ExecutionPlan): Promise<ExecutionResult> {
    if (!this.executor) {
      await this.connect();
    }
    return this.executor!.execute(plan);
  }

  async getPage(): Promise<Page> {
    if (!this.executor) {
      await this.connect();
    }
    return this.connection.getPage();
  }

  isFallback(): boolean {
    return this.connection.isFallback;
  }

  async close(): Promise<void> {
    await this.connection.close();
  }
}
