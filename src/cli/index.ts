import { access } from "node:fs/promises";
import { Command } from "commander";
import { loadConfigFile, loadRunReportFile } from "../config/loader.js";
import { compareRuns, shouldFailGate } from "../compare/diff.js";
import { formatRunJson, writeTextFile } from "../reporters/json.js";
import { formatJUnitReport } from "../reporters/junit.js";
import { formatMarkdownReport } from "../reporters/markdown.js";
import { formatTerminalReport } from "../reporters/terminal.js";
import { runSuite } from "../runner/http-runner.js";
import type { BudgetThresholds, FailOnMode, PerfGateRunReport } from "../types.js";

const CLI_VERSION = "0.1.0";

const STARTER_CONFIG = `# PerfGate API latency & contract regression gate configuration
# Docs & Playground: https://aedriansagap.github.io/perfgate

baseUrl: "\${PERFGATE_BASE_URL:-http://127.0.0.1:8787}"

defaults:
  warmup: 2
  samples: 20
  concurrency: 4
  timeoutMs: 5000
  headers:
    Accept: "application/json"

budgets:
  maxP95Ms: 250
  maxErrorRatePct: 0
  maxRegressionPct: 20
  warnRegressionPct: 10
  minDeltaMs: 5

targets:
  - id: health
    method: GET
    path: /api/health
    expect:
      status: 200
      json:
        required: ["status"]
        types:
          status: string
    budgets:
      maxP95Ms: 80

  - id: items
    method: GET
    path: /api/items
    samples: 25
    expect:
      status: [200]
      maxBytes: 102400
    budgets:
      maxP95Ms: 180
      maxRegressionPct: 15
`;

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function parseFailOn(raw: string): FailOnMode {
  if (raw === "fail" || raw === "warn" || raw === "never") {
    return raw;
  }
  throw new Error(`Invalid --fail-on value "${raw}". Expected one of: fail, warn, never.`);
}

export function createProgram(): Command {
  const program = new Command();

  program
    .name("perfgate")
    .description("CI latency & API contract regression gate")
    .version(CLI_VERSION);

  program
    .command("init")
    .description("Scaffold a starter perfgate.yml configuration file")
    .option("-c, --config <path>", "Target config file path", "perfgate.yml")
    .option("-f, --force", "Overwrite existing file", false)
    .action(async (opts: { config: string; force: boolean }) => {
      if (!opts.force && (await fileExists(opts.config))) {
        console.error(
          `Refusing to overwrite existing "${opts.config}". Pass --force to replace it.`
        );
        process.exitCode = 1;
        return;
      }
      await writeTextFile(opts.config, STARTER_CONFIG);
      console.log(`Created ${opts.config}`);
      console.log("Next steps:");
      console.log(`  1. Edit ${opts.config} for your API endpoints.`);
      console.log(`  2. Capture a baseline: perfgate baseline --config ${opts.config}`);
      console.log(
        `  3. Run a regression check: perfgate check --config ${opts.config} --baseline .perfgate/baseline.json`
      );
    });

  program
    .command("validate")
    .description("Validate perfgate.yml syntax, environment variables, and schema")
    .option("-c, --config <path>", "Path to config YAML", "perfgate.yml")
    .option("--base-url <url>", "Override baseUrl")
    .action(async (opts: { config: string; baseUrl?: string }) => {
      const config = await loadConfigFile(opts.config, {
        baseUrlOverride: opts.baseUrl,
      });
      console.log(
        `Valid config (${config.targets.length} target${config.targets.length === 1 ? "" : "s"}, baseUrl=${config.baseUrl}).`
      );
    });

  program
    .command("baseline")
    .description("Benchmark targets and write a versioned baseline JSON snapshot")
    .option("-c, --config <path>", "Path to config YAML", "perfgate.yml")
    .option("--base-url <url>", "Override baseUrl")
    .option("-o, --out <path>", "Output baseline JSON path", ".perfgate/baseline.json")
    .action(async (opts: { config: string; baseUrl?: string; out: string }) => {
      const config = await loadConfigFile(opts.config, {
        baseUrlOverride: opts.baseUrl,
      });

      const runReport = await runSuite(config);
      await writeTextFile(opts.out, formatRunJson(runReport));

      const budgetsByTargetId = Object.fromEntries(
        config.targets.map((t) => [t.id, t.budgets])
      );
      const comparison = compareRuns(runReport, null, {
        budgetsByTargetId,
        defaultBudgets: config.budgets,
      });
      process.stdout.write(formatTerminalReport(comparison));
      console.log(`Saved baseline snapshot to ${opts.out}`);

      if (comparison.overallStatus === "fail") {
        process.exitCode = 1;
      }
    });

  program
    .command("check")
    .description("Run API latency & contract checks against budgets and an optional baseline")
    .option("-c, --config <path>", "Path to config YAML", "perfgate.yml")
    .option("--base-url <url>", "Override baseUrl")
    .option("-b, --baseline <path>", "Path to baseline JSON report")
    .option("-o, --out <path>", "Write raw current run JSON report")
    .option("-m, --markdown <path>", "Write Markdown PR/summary report")
    .option("-j, --junit <path>", "Write JUnit XML report")
    .option("--comment-tag <tag>", "Sticky PR comment tag for Markdown output", "default")
    .option("--fail-on <mode>", "Exit non-zero on: fail | warn | never", "fail")
    .option("--json", "Print comparison report JSON to stdout instead of terminal table", false)
    .action(
      async (opts: {
        config: string;
        baseUrl?: string;
        baseline?: string;
        out?: string;
        markdown?: string;
        junit?: string;
        commentTag: string;
        failOn: string;
        json: boolean;
      }) => {
        const failOn = parseFailOn(opts.failOn);
        const config = await loadConfigFile(opts.config, {
          baseUrlOverride: opts.baseUrl,
        });

        let baseline: PerfGateRunReport | null = null;
        if (opts.baseline) {
          if (await fileExists(opts.baseline)) {
            baseline = await loadRunReportFile(opts.baseline);
          } else {
            console.warn(
              `Warning: baseline file "${opts.baseline}" not found — running absolute budget checks only.`
            );
          }
        }

        const current = await runSuite(config);
        if (opts.out) {
          await writeTextFile(opts.out, formatRunJson(current));
        }

        const budgetsByTargetId = Object.fromEntries(
          config.targets.map((t) => [t.id, t.budgets])
        );
        const comparison = compareRuns(current, baseline, {
          budgetsByTargetId,
          defaultBudgets: config.budgets,
        });

        if (opts.markdown) {
          await writeTextFile(
            opts.markdown,
            formatMarkdownReport(comparison, { commentTag: opts.commentTag })
          );
        }

        if (opts.junit) {
          await writeTextFile(opts.junit, formatJUnitReport(comparison));
        }

        if (opts.json) {
          process.stdout.write(`${JSON.stringify(comparison, null, 2)}\n`);
        } else {
          process.stdout.write(formatTerminalReport(comparison));
        }

        if (shouldFailGate(comparison.overallStatus, failOn)) {
          process.exitCode = 1;
        }
      }
    );

  program
    .command("diff")
    .description("Compare two previously saved PerfGate run JSON files offline")
    .argument("<baseline>", "Path to baseline run JSON")
    .argument("<current>", "Path to current run JSON")
    .option("--max-regression-pct <pct>", "Fail if p95 regresses above percentage", "20")
    .option("--warn-regression-pct <pct>", "Warn if p95 increases above percentage", "10")
    .option("--min-delta-ms <ms>", "Minimum p95 ms delta noise floor", "5")
    .option("--max-error-rate-pct <pct>", "Maximum allowed error rate %", "0")
    .option("-m, --markdown <path>", "Write Markdown diff report")
    .option("-j, --junit <path>", "Write JUnit XML diff report")
    .option("--fail-on <mode>", "Exit non-zero on: fail | warn | never", "fail")
    .option("--json", "Print comparison JSON to stdout", false)
    .action(
      async (
        baselinePath: string,
        currentPath: string,
        opts: {
          maxRegressionPct: string;
          warnRegressionPct: string;
          minDeltaMs: string;
          maxErrorRatePct: string;
          markdown?: string;
          junit?: string;
          failOn: string;
          json: boolean;
        }
      ) => {
        const failOn = parseFailOn(opts.failOn);
        const [baseline, current] = await Promise.all([
          loadRunReportFile(baselinePath),
          loadRunReportFile(currentPath),
        ]);

        const defaultBudgets: BudgetThresholds = {
          maxRegressionPct: Number(opts.maxRegressionPct),
          warnRegressionPct: Number(opts.warnRegressionPct),
          minDeltaMs: Number(opts.minDeltaMs),
          maxErrorRatePct: Number(opts.maxErrorRatePct),
        };

        const comparison = compareRuns(current, baseline, { defaultBudgets });

        if (opts.markdown) {
          await writeTextFile(opts.markdown, formatMarkdownReport(comparison));
        }
        if (opts.junit) {
          await writeTextFile(opts.junit, formatJUnitReport(comparison));
        }

        if (opts.json) {
          process.stdout.write(`${JSON.stringify(comparison, null, 2)}\n`);
        } else {
          process.stdout.write(formatTerminalReport(comparison));
        }

        if (shouldFailGate(comparison.overallStatus, failOn)) {
          process.exitCode = 1;
        }
      }
    );

  return program;
}

const program = createProgram();
program.parseAsync(process.argv).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Error: ${message}`);
  process.exit(1);
});
