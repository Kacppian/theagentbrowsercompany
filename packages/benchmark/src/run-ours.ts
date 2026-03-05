import { Agent } from "@agentbrowser/agent";
import { Registry } from "@agentbrowser/registry";
import {
  BENCHMARK_TASKS,
  type BenchmarkResult,
  type BenchmarkVariant,
} from "./tasks.js";
import { writeFileSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const __dirname = dirname(fileURLToPath(import.meta.url));

interface RunOptions {
  variant: BenchmarkVariant;
  useLightpanda: boolean;
  useMaps: boolean;
}

async function runBenchmark(opts: RunOptions): Promise<BenchmarkResult[]> {
  const results: BenchmarkResult[] = [];

  // When not using maps, point to an empty temp directory so no maps are loaded
  const mapsDir = opts.useMaps
    ? Registry.defaultMapsDir()
    : mkdtempSync(join(tmpdir(), "empty-maps-"));

  const agent = new Agent({
    mapsDir,
    browser: {
      cdpEndpoint: opts.useLightpanda ? "ws://127.0.0.1:9222" : undefined,
      fallbackToChromium: true,
      headless: true,
    },
  });

  try {
    await agent.connect();
    console.log(
      `Connected. Browser: ${agent.isFallback() ? "chromium" : "lightpanda"}`
    );

    for (const task of BENCHMARK_TASKS) {
      console.log(`\nRunning task: ${task.id} - ${task.description}`);
      const start = Date.now();
      const errors: string[] = [];

      try {
        const result = await agent.executeIntent(
          task.intent,
          task.site,
          task.params
        );

        const wallTimeMs = Date.now() - start;
        const answer = result.data
          ? JSON.stringify(result.data).slice(0, 500)
          : undefined;

        if (!result.success) {
          errors.push(result.error ?? "Unknown error");
        }

        results.push({
          taskId: task.id,
          variant: opts.variant,
          success: result.success,
          answer,
          stepsCount: result.steps.length,
          wallTimeMs,
          errors,
          browser: agent.isFallback() ? "chromium" : "lightpanda",
          usedMaps: opts.useMaps,
        });

        console.log(
          `  ${result.success ? "PASS" : "FAIL"} (${wallTimeMs}ms, ${result.steps.length} steps)`
        );
      } catch (err) {
        const wallTimeMs = Date.now() - start;
        errors.push((err as Error).message);
        results.push({
          taskId: task.id,
          variant: opts.variant,
          success: false,
          stepsCount: 0,
          wallTimeMs,
          errors,
          browser: agent.isFallback() ? "chromium" : "lightpanda",
          usedMaps: opts.useMaps,
        });
        console.log(`  ERROR: ${(err as Error).message}`);
      }
    }
  } finally {
    await agent.close();
  }

  return results;
}

async function main() {
  const variant = (process.argv[2] ?? "ours-lightpanda-maps") as BenchmarkVariant;

  const opts: RunOptions = {
    variant,
    useLightpanda: variant.includes("lightpanda"),
    useMaps: variant.includes("maps") && !variant.includes("nomaps"),
  };

  console.log(`=== Running benchmark: ${variant} ===`);
  console.log(`  Browser: ${opts.useLightpanda ? "lightpanda" : "chromium"}`);
  console.log(`  Maps: ${opts.useMaps ? "yes" : "no"}`);

  const results = await runBenchmark(opts);

  const outPath = join(__dirname, "..", `results-${variant}.json`);
  writeFileSync(outPath, JSON.stringify(results, null, 2));
  console.log(`\nResults written to ${outPath}`);

  const passed = results.filter((r) => r.success).length;
  console.log(`\n${passed}/${results.length} tasks passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
