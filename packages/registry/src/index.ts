import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UsabilityMap, Flow } from "./types.js";
import { generatePlan } from "./planner.js";

export type { UsabilityMap, Flow, State, Action, DataField } from "./types.js";
export type {
  ExecutionPlan,
  ExecutionStep,
  ExecutionResult,
  StepResult,
} from "./types.js";
export { generatePlan } from "./planner.js";

export class Registry {
  private maps: Map<string, UsabilityMap> = new Map();

  constructor(mapsDir?: string) {
    if (mapsDir) {
      this.loadMaps(mapsDir);
    }
  }

  loadMaps(dir: string): void {
    const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
    for (const file of files) {
      const raw = readFileSync(join(dir, file), "utf-8");
      const map: UsabilityMap = JSON.parse(raw);
      this.maps.set(map.site, map);
    }
  }

  addMap(map: UsabilityMap): void {
    this.maps.set(map.site, map);
  }

  getMap(site: string): UsabilityMap | undefined {
    return this.maps.get(site);
  }

  listSites(): string[] {
    return Array.from(this.maps.keys());
  }

  resolveIntent(
    intent: string,
    site: string,
    params?: Record<string, string>
  ) {
    const map = this.maps.get(site);
    if (!map) return null;

    const flow = this.findMatchingFlow(intent, map);
    if (!flow) return null;

    return generatePlan(intent, site, flow, params);
  }

  private findMatchingFlow(intent: string, map: UsabilityMap): Flow | null {
    const lower = intent.toLowerCase();

    // Exact name match
    for (const flow of map.flows) {
      if (flow.name.toLowerCase() === lower) return flow;
    }

    // Keyword match against flow name and description
    const words = lower.split(/\s+/).filter((w) => w.length > 2);
    let bestFlow: Flow | null = null;
    let bestScore = 0;

    for (const flow of map.flows) {
      const haystack =
        `${flow.name} ${flow.description}`.toLowerCase();
      let score = 0;
      for (const word of words) {
        if (haystack.includes(word)) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        bestFlow = flow;
      }
    }

    return bestScore > 0 ? bestFlow : null;
  }

  static defaultMapsDir(): string {
    const thisFile = fileURLToPath(import.meta.url);
    // From packages/registry/dist/index.js → maps/
    return join(thisFile, "..", "..", "..", "..", "maps");
  }
}
