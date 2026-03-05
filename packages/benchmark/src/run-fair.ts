import { LLMAgent } from "@agentbrowser/agent";
import { Registry } from "@agentbrowser/registry";
import { FAIR_TASKS, FALLBACK_TASKS, type FairBenchmarkResult } from "./tasks-fair.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { Judge } from "./judge.js";
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const benchDir = join(__dirname, "..");

async function runOurAgent(): Promise<FairBenchmarkResult[]> {
  console.log("\n=== Running: Ours (maps + LLM) ===\n");
  const results: FairBenchmarkResult[] = [];

  const agent = new LLMAgent(
    {
      mapsDir: Registry.defaultMapsDir(),
      browser: {
        fallbackToChromium: true,
        headless: true,
      },
    },
    { model: "claude-haiku-4-5-20251001" }
  );

  try {
    for (const task of FAIR_TASKS) {
      console.log(`Task: ${task.id} — "${task.question}"`);
      const errors: string[] = [];

      try {
        const result = await agent.ask(task.question, task.site);

        if (result.error) errors.push(result.error);

        results.push({
          taskId: task.id,
          variant: "ours-maps-llm",
          answer: result.answer,
          answerQuality: -1, // judged later
          inputTokens: result.tokenUsage.inputTokens,
          outputTokens: result.tokenUsage.outputTokens,
          wallTimeMs: result.wallTimeMs,
          stepsCount: result.stepsCount,
          success: result.success,
          errors,
        });

        console.log(
          `  ${result.success ? "OK" : "FAIL"} (${result.wallTimeMs}ms, ${result.stepsCount} steps, ${result.tokenUsage.inputTokens + result.tokenUsage.outputTokens} tokens)`
        );
      } catch (err) {
        errors.push((err as Error).message);
        results.push({
          taskId: task.id,
          variant: "ours-maps-llm",
          answer: "",
          answerQuality: 0,
          inputTokens: 0,
          outputTokens: 0,
          wallTimeMs: 0,
          stepsCount: 0,
          success: false,
          errors,
        });
        console.log(`  ERROR: ${(err as Error).message}`);
      }
    }
  } finally {
    await agent.close();
  }

  return results;
}

async function runOurAgentFallback(): Promise<FairBenchmarkResult[]> {
  console.log("\n=== Running: Ours (LLM fallback, no maps) ===\n");
  const results: FairBenchmarkResult[] = [];

  // Use an empty temp dir as mapsDir so no maps are found — forces fallback
  const emptyMapsDir = mkdtempSync(join(tmpdir(), "agentbrowser-nomaps-"));

  const allTasks = [...FAIR_TASKS, ...FALLBACK_TASKS];

  const agent = new LLMAgent(
    {
      mapsDir: emptyMapsDir,
      browser: {
        fallbackToChromium: true,
        headless: true,
      },
    },
    { model: "claude-haiku-4-5-20251001" }
  );

  try {
    for (const task of allTasks) {
      console.log(`Task: ${task.id} — "${task.question}"`);
      const errors: string[] = [];

      try {
        const result = await agent.ask(task.question, task.site);

        if (result.error) errors.push(result.error);

        results.push({
          taskId: task.id,
          variant: "ours-llm-fallback",
          answer: result.answer,
          answerQuality: -1,
          inputTokens: result.tokenUsage.inputTokens,
          outputTokens: result.tokenUsage.outputTokens,
          wallTimeMs: result.wallTimeMs,
          stepsCount: result.stepsCount,
          success: result.success,
          errors,
        });

        console.log(
          `  ${result.success ? "OK" : "FAIL"} (${result.wallTimeMs}ms, ${result.stepsCount} steps, ${result.tokenUsage.inputTokens + result.tokenUsage.outputTokens} tokens)`
        );
      } catch (err) {
        errors.push((err as Error).message);
        results.push({
          taskId: task.id,
          variant: "ours-llm-fallback",
          answer: "",
          answerQuality: 0,
          inputTokens: 0,
          outputTokens: 0,
          wallTimeMs: 0,
          stepsCount: 0,
          success: false,
          errors,
        });
        console.log(`  ERROR: ${(err as Error).message}`);
      }
    }
  } finally {
    await agent.close();
  }

  return results;
}

function runBrowserUse(): FairBenchmarkResult[] {
  console.log("\n=== Running: Browser Use ===\n");

  // __dirname is dist/ at runtime, but the .py file lives in src/
  const scriptPath = join(__dirname, "..", "src", "run-browser-use.py");
  // Prefer venv python if available, otherwise system python3
  const venvPython = join(benchDir, ".venv", "bin", "python3");
  const pythonBin = existsSync(venvPython) ? venvPython : "python3";

  try {
    execFileSync(pythonBin, [scriptPath, "--fair"], {
      stdio: "inherit",
      timeout: 1_800_000, // 30 min total
      env: { ...process.env },
    });
  } catch (err) {
    console.error("Browser Use run failed or timed out:", (err as Error).message);
    console.log("Checking for partial results...");
  }

  // Read browser-use results (may be partial if timed out)
  const buResultsPath = join(benchDir, "results-fair-browser-use.json");
  if (!existsSync(buResultsPath)) {
    console.error("No Browser Use results file found");
    return FAIR_TASKS.map((task) => ({
      taskId: task.id,
      variant: "browser-use" as const,
      answer: "",
      answerQuality: 0,
      inputTokens: 0,
      outputTokens: 0,
      wallTimeMs: 0,
      stepsCount: 0,
      success: false,
      errors: ["Browser Use did not produce results"],
    }));
  }

  try {
    const raw = JSON.parse(
      readFileSync(buResultsPath, "utf-8")
    ) as Array<{
      taskId: string;
      answer: string;
      inputTokens: number;
      outputTokens: number;
      wallTimeMs: number;
      stepsCount: number;
      success: boolean;
      errors: string[];
    }>;
    const completed = new Set(raw.map((r) => r.taskId));
    const results: FairBenchmarkResult[] = raw.map((r) => ({
      ...r,
      variant: "browser-use" as const,
      answerQuality: -1,
    }));
    // Fill in missing tasks
    for (const task of FAIR_TASKS) {
      if (!completed.has(task.id)) {
        results.push({
          taskId: task.id,
          variant: "browser-use",
          answer: "",
          answerQuality: 0,
          inputTokens: 0,
          outputTokens: 0,
          wallTimeMs: 0,
          stepsCount: 0,
          success: false,
          errors: ["Task did not complete (timeout)"],
        });
      }
    }
    return results;
  } catch {
    console.error("Could not parse Browser Use results file");
    return [];
  }
}

async function judgeAllResults(
  results: FairBenchmarkResult[]
): Promise<void> {
  console.log("\n=== Judging answers ===\n");
  const judge = new Judge();

  for (const result of results) {
    if (result.answerQuality >= 0) continue; // already judged

    const task = FAIR_TASKS.find((t) => t.id === result.taskId);
    if (!task) continue;

    const judgeResult = await judge.score(task.question, result.answer);
    result.answerQuality = judgeResult.score;
    console.log(
      `  ${result.variant} / ${result.taskId}: score=${judgeResult.score} — ${judgeResult.reasoning}`
    );
  }
}

function printReport(results: FairBenchmarkResult[]): void {
  console.log("\n=== Fair Benchmark Results ===\n");

  const byVariant = new Map<string, FairBenchmarkResult[]>();
  for (const r of results) {
    const arr = byVariant.get(r.variant) ?? [];
    arr.push(r);
    byVariant.set(r.variant, arr);
  }

  // Cost estimation (Haiku pricing: $0.80/$4.00 per MTok)
  const estimateCost = (input: number, output: number): number =>
    (input * 0.8 + output * 4.0) / 1_000_000;

  console.log(
    "| Variant | Avg Quality | Avg Tokens | Est. Cost | Avg Time (ms) | Avg Steps |"
  );
  console.log(
    "|---------|-------------|------------|-----------|---------------|-----------|"
  );

  for (const [variant, vResults] of byVariant) {
    const n = vResults.length;
    const avgQuality =
      vResults.reduce((s, r) => s + r.answerQuality, 0) / n;
    const totalInput = vResults.reduce((s, r) => s + r.inputTokens, 0);
    const totalOutput = vResults.reduce((s, r) => s + r.outputTokens, 0);
    const avgTokens = (totalInput + totalOutput) / n;
    const totalCost = estimateCost(totalInput, totalOutput);
    const avgTime = vResults.reduce((s, r) => s + r.wallTimeMs, 0) / n;
    const avgSteps = vResults.reduce((s, r) => s + r.stepsCount, 0) / n;

    console.log(
      `| ${variant} | ${avgQuality.toFixed(1)}/3 | ${avgTokens.toFixed(0)} | $${totalCost.toFixed(4)} | ${avgTime.toFixed(0)} | ${avgSteps.toFixed(1)} |`
    );
  }

  // Per-task breakdown
  console.log("\nPer-task:");
  console.log(
    "| Task | Variant | Quality | Answer (truncated) | Tokens | Time |"
  );
  console.log(
    "|------|---------|---------|-------------------|--------|------|"
  );

  for (const r of results) {
    const shortAnswer = r.answer.slice(0, 60).replace(/\n/g, " ");
    const tokens = r.inputTokens + r.outputTokens;
    console.log(
      `| ${r.taskId} | ${r.variant} | ${r.answerQuality}/3 | ${shortAnswer}... | ${tokens} | ${r.wallTimeMs}ms |`
    );
  }
}


async function main() {
  const skipBrowserUse = process.argv.includes("--skip-browser-use");
  const withFallback = process.argv.includes("--with-fallback");

  let allResults: FairBenchmarkResult[] = [];

  // Run our agent
  const oursResults = await runOurAgent();
  allResults.push(...oursResults);

  // Run LLM fallback variant (if requested)
  if (withFallback) {
    const fallbackResults = await runOurAgentFallback();
    allResults.push(...fallbackResults);
  }

  // Run browser-use (unless skipped)
  if (!skipBrowserUse) {
    const buResults = runBrowserUse();
    allResults.push(...buResults);
  } else {
    console.log("\nSkipping Browser Use (--skip-browser-use flag)");
  }

  // Judge all answers
  await judgeAllResults(allResults);

  // Print report
  printReport(allResults);

  // Save results
  const outPath = join(benchDir, "results-fair.json");
  writeFileSync(outPath, JSON.stringify(allResults, null, 2));
  console.log(`\nResults written to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
