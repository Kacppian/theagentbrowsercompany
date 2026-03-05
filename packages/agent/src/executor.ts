import type { Page } from "playwright-core";
import type {
  ExecutionPlan,
  ExecutionResult,
  StepResult,
  ExecutionStep,
  DataField,
} from "@agentbrowser/registry";

export interface ExecutorOptions {
  /** Timeout per step in ms */
  stepTimeout?: number;
  /** Whether to extract data fields from states */
  extractData?: boolean;
}

export class Executor {
  constructor(
    private page: Page,
    private options: ExecutorOptions = {}
  ) {}

  async execute(plan: ExecutionPlan): Promise<ExecutionResult> {
    const stepResults: StepResult[] = [];
    const extractedData: Record<string, unknown> = {};
    const timeout = this.options.stepTimeout ?? 10000;

    for (const step of plan.steps) {
      const start = Date.now();
      try {
        const extracted = await this.executeStep(step, timeout);
        if (extracted) {
          Object.assign(extractedData, extracted);
        }
        stepResults.push({
          step,
          success: true,
          duration: Date.now() - start,
          extracted: extracted ?? undefined,
        });
      } catch (err) {
        stepResults.push({
          step,
          success: false,
          duration: Date.now() - start,
          error: (err as Error).message,
        });
        return {
          success: false,
          steps: stepResults,
          data: extractedData,
          error: `Step "${step.description}" failed: ${(err as Error).message}`,
        };
      }
    }

    return {
      success: true,
      steps: stepResults,
      data: extractedData,
    };
  }

  private async executeStep(
    step: ExecutionStep,
    timeout: number
  ): Promise<Record<string, unknown> | null> {
    const { action } = step;

    switch (action.type) {
      case "navigate": {
        if (!action.value) throw new Error("Navigate action requires a value (URL)");
        await this.page.goto(action.value, { timeout, waitUntil: "domcontentloaded" });
        return null;
      }

      case "click": {
        const selector = action.ariaLabel
          ? `[aria-label="${action.ariaLabel}"]`
          : action.selector;
        if (!selector) throw new Error("Click action requires selector or ariaLabel");
        await this.page.click(selector, { timeout });
        await this.page.waitForLoadState("domcontentloaded", { timeout });
        return null;
      }

      case "fill": {
        const selector = action.ariaLabel
          ? `[aria-label="${action.ariaLabel}"]`
          : action.selector;
        if (!selector) throw new Error("Fill action requires selector or ariaLabel");
        if (action.value === undefined) throw new Error("Fill action requires a value");
        await this.page.fill(selector, action.value, { timeout });
        return null;
      }

      case "select": {
        const selector = action.selector;
        if (!selector) throw new Error("Select action requires selector");
        if (action.value === undefined) throw new Error("Select action requires a value");
        await this.page.selectOption(selector, action.value, { timeout });
        return null;
      }

      case "wait": {
        const selector = action.selector;
        if (!selector) throw new Error("Wait action requires selector");
        await this.page.waitForSelector(selector, { timeout });
        return null;
      }

      case "extract": {
        const selector = action.selector;
        if (!selector) throw new Error("Extract action requires selector");
        const element = await this.page.$(selector);
        if (!element) throw new Error(`Element not found: ${selector}`);
        const text = await element.textContent();
        return { [action.name]: text?.trim() ?? "" };
      }

      default:
        throw new Error(`Unknown action type: ${action.type}`);
    }
  }

  async extractDataFields(
    fields: DataField[]
  ): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {};

    for (const field of fields) {
      try {
        if (field.type === "list") {
          const elements = await this.page.$$(field.selector);
          result[field.name] = await Promise.all(
            elements.map(async (el) => {
              const text = await el.textContent();
              return text?.trim() ?? "";
            })
          );
        } else if (field.type === "table") {
          const el = await this.page.$(field.selector);
          result[field.name] = el ? await el.textContent() : null;
        } else {
          const el = await this.page.$(field.selector);
          const text = el ? await el.textContent() : null;
          if (field.type === "number") {
            result[field.name] = text ? parseFloat(text.replace(/[^0-9.-]/g, "")) : null;
          } else {
            result[field.name] = text?.trim() ?? null;
          }
        }
      } catch {
        result[field.name] = null;
      }
    }

    return result;
  }
}
