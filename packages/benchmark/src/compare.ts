import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { BenchmarkResult } from "./tasks.js";
import type { FairBenchmarkResult } from "./tasks-fair.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const benchDir = join(__dirname, "..");

function loadResults(): Map<string, BenchmarkResult[]> {
  const resultsByVariant = new Map<string, BenchmarkResult[]>();
  const files = readdirSync(benchDir).filter(
    (f) =>
      f.startsWith("results-") &&
      f.endsWith(".json") &&
      f !== "results-fair.json"
  );

  for (const file of files) {
    const data: BenchmarkResult[] = JSON.parse(
      readFileSync(join(benchDir, file), "utf-8")
    );
    if (data.length > 0) {
      resultsByVariant.set(data[0].variant, data);
    }
  }

  return resultsByVariant;
}

function loadFairResults(): FairBenchmarkResult[] | null {
  const fairPath = join(benchDir, "results-fair.json");
  if (!existsSync(fairPath)) return null;
  return JSON.parse(readFileSync(fairPath, "utf-8"));
}

function generateReport(allResults: Map<string, BenchmarkResult[]>): string {
  const lines: string[] = [];

  lines.push("# Benchmark Results\n");
  lines.push(`Generated: ${new Date().toISOString()}\n`);

  // Summary table
  lines.push("## Summary\n");
  lines.push(
    "| Variant | Browser | Maps | Success Rate | Avg Steps | Avg Time (ms) |"
  );
  lines.push(
    "|---------|---------|------|-------------|-----------|---------------|"
  );

  for (const [variant, results] of allResults) {
    const total = results.length;
    const passed = results.filter((r) => r.success).length;
    const avgSteps =
      results.reduce((sum, r) => sum + r.stepsCount, 0) / total;
    const avgTime =
      results.reduce((sum, r) => sum + r.wallTimeMs, 0) / total;
    const browser = results[0]?.browser ?? "unknown";
    const maps = results[0]?.usedMaps ? "Yes" : "No";

    lines.push(
      `| ${variant} | ${browser} | ${maps} | ${passed}/${total} (${((passed / total) * 100).toFixed(0)}%) | ${avgSteps.toFixed(1)} | ${avgTime.toFixed(0)} |`
    );
  }

  // Per-task breakdown
  lines.push("\n## Per-Task Results\n");

  const allTaskIds = new Set<string>();
  for (const results of allResults.values()) {
    for (const r of results) allTaskIds.add(r.taskId);
  }

  for (const taskId of allTaskIds) {
    lines.push(`### ${taskId}\n`);
    lines.push("| Variant | Success | Steps | Time (ms) | Errors |");
    lines.push("|---------|---------|-------|-----------|--------|");

    for (const [variant, results] of allResults) {
      const r = results.find((r) => r.taskId === taskId);
      if (r) {
        lines.push(
          `| ${variant} | ${r.success ? "PASS" : "FAIL"} | ${r.stepsCount} | ${r.wallTimeMs} | ${r.errors.join("; ") || "-"} |`
        );
      }
    }
    lines.push("");
  }

  // Conclusions
  lines.push("## Analysis\n");
  const variants = Array.from(allResults.keys());
  if (variants.length >= 2) {
    const rates = variants.map((v) => {
      const results = allResults.get(v)!;
      return {
        variant: v,
        rate: results.filter((r) => r.success).length / results.length,
        avgTime:
          results.reduce((s, r) => s + r.wallTimeMs, 0) / results.length,
        avgSteps:
          results.reduce((s, r) => s + r.stepsCount, 0) / results.length,
      };
    });
    rates.sort((a, b) => b.rate - a.rate || a.avgTime - b.avgTime);

    lines.push(`Best success rate: **${rates[0].variant}** (${(rates[0].rate * 100).toFixed(0)}%)`);
    lines.push(`Fewest avg steps: **${rates.sort((a, b) => a.avgSteps - b.avgSteps)[0].variant}** (${rates[0].avgSteps.toFixed(1)})`);
    lines.push(`Fastest avg time: **${rates.sort((a, b) => a.avgTime - b.avgTime)[0].variant}** (${rates[0].avgTime.toFixed(0)}ms)`);
  }

  return lines.join("\n");
}

function generateFairReport(results: FairBenchmarkResult[]): string {
  const lines: string[] = [];

  lines.push("\n---\n");
  lines.push("# Fair Benchmark Results (LLM vs LLM)\n");
  lines.push(
    "Both systems use an LLM for reasoning. This isolates the value of pre-mapped flows.\n"
  );

  const byVariant = new Map<string, FairBenchmarkResult[]>();
  for (const r of results) {
    const arr = byVariant.get(r.variant) ?? [];
    arr.push(r);
    byVariant.set(r.variant, arr);
  }

  const estimateCost = (input: number, output: number): number =>
    (input * 0.8 + output * 4.0) / 1_000_000;

  lines.push("## Summary\n");
  lines.push(
    "| Variant | Avg Quality (0-3) | Avg Tokens | Est. Cost | Avg Time (ms) | Avg Steps |"
  );
  lines.push(
    "|---------|-------------------|------------|-----------|---------------|-----------|"
  );

  for (const [variant, vResults] of byVariant) {
    const n = vResults.length;
    const avgQ = vResults.reduce((s, r) => s + r.answerQuality, 0) / n;
    const totalIn = vResults.reduce((s, r) => s + r.inputTokens, 0);
    const totalOut = vResults.reduce((s, r) => s + r.outputTokens, 0);
    const avgTok = (totalIn + totalOut) / n;
    const cost = estimateCost(totalIn, totalOut);
    const avgTime = vResults.reduce((s, r) => s + r.wallTimeMs, 0) / n;
    const avgSteps = vResults.reduce((s, r) => s + r.stepsCount, 0) / n;

    lines.push(
      `| ${variant} | ${avgQ.toFixed(1)} | ${avgTok.toFixed(0)} | $${cost.toFixed(4)} | ${avgTime.toFixed(0)} | ${avgSteps.toFixed(1)} |`
    );
  }

  lines.push("\n## Per-Task Results\n");
  lines.push(
    "| Task | Variant | Quality | Tokens | Time (ms) | Answer (truncated) |"
  );
  lines.push(
    "|------|---------|---------|--------|-----------|-------------------|"
  );

  for (const r of results) {
    const shortAnswer = r.answer
      .slice(0, 50)
      .replace(/\n/g, " ")
      .replace(/\|/g, "\\|");
    const tokens = r.inputTokens + r.outputTokens;
    lines.push(
      `| ${r.taskId} | ${r.variant} | ${r.answerQuality}/3 | ${tokens} | ${r.wallTimeMs} | ${shortAnswer}... |`
    );
  }

  return lines.join("\n");
}

function main() {
  const allResults = loadResults();
  const fairResults = loadFairResults();

  if (allResults.size === 0 && !fairResults) {
    console.error("No result files found. Run benchmarks first.");
    process.exit(1);
  }

  let report = "";
  if (allResults.size > 0) {
    report += generateReport(allResults);
  }
  if (fairResults && fairResults.length > 0) {
    report += generateFairReport(fairResults);
  }

  console.log(report);

  const outPath = join(benchDir, "REPORT.md");
  writeFileSync(outPath, report);
  console.log(`\nReport written to ${outPath}`);
}

main();
