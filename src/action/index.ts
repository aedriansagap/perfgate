import { access } from "node:fs/promises";
import * as core from "@actions/core";
import * as github from "@actions/github";
import { loadConfigFile, loadRunReportFile } from "../config/loader.js";
import { compareRuns, shouldFailGate } from "../compare/diff.js";
import { formatRunJson, writeTextFile } from "../reporters/json.js";
import { formatJUnitReport } from "../reporters/junit.js";
import { formatMarkdownReport, getStickyMarker } from "../reporters/markdown.js";
import { formatTerminalReport } from "../reporters/terminal.js";
import { runSuite } from "../runner/http-runner.js";
import type { FailOnMode, PerfGateRunReport } from "../types.js";

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function parseBool(input: string, fallback: boolean): boolean {
  const normalized = input.trim().toLowerCase();
  if (normalized === "") return fallback;
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

function parseFailOn(raw: string): FailOnMode {
  const value = raw.trim().toLowerCase();
  if (value === "" || value === "fail") return "fail";
  if (value === "warn" || value === "never") return value;
  throw new Error(`Invalid fail-on input "${raw}". Expected fail, warn, or never.`);
}

async function upsertPrComment(
  token: string,
  markdown: string,
  commentTag: string
): Promise<void> {
  const prNumber = github.context.payload.pull_request?.number;
  if (!prNumber) {
    core.info("Not running on a pull_request event — skipping sticky PR comment.");
    return;
  }

  const octokit = github.getOctokit(token);
  const { owner, repo } = github.context.repo;
  const marker = getStickyMarker(commentTag);

  try {
    const comments = await octokit.paginate(octokit.rest.issues.listComments, {
      owner,
      repo,
      issue_number: prNumber,
      per_page: 100,
    });

    const existing = comments.find((comment) => comment.body?.includes(marker));
    if (existing) {
      await octokit.rest.issues.updateComment({
        owner,
        repo,
        comment_id: existing.id,
        body: markdown,
      });
      core.info(`Updated existing PerfGate PR comment #${existing.id}.`);
    } else {
      const created = await octokit.rest.issues.createComment({
        owner,
        repo,
        issue_number: prNumber,
        body: markdown,
      });
      core.info(`Posted PerfGate PR comment #${created.data.id}.`);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    core.warning(
      `Unable to post/update sticky PR comment (check pull-requests: write permission or fork token restrictions): ${msg}`
    );
  }
}

async function main(): Promise<void> {
  const configPath = core.getInput("config") || "perfgate.yml";
  const baselinePath = core.getInput("baseline").trim();
  const baseUrlOverride = core.getInput("base-url").trim() || undefined;
  const failOn = parseFailOn(core.getInput("fail-on") || "fail");
  const commentOnPr = parseBool(core.getInput("comment-on-pr"), true);
  const commentTag = core.getInput("comment-tag").trim() || "default";
  const writeSummary = parseBool(core.getInput("write-summary"), true);
  const jsonOutput = core.getInput("json-output").trim() || "perfgate-report.json";
  const junitOutput = core.getInput("junit-output").trim();
  const githubToken = core.getInput("github-token").trim();

  const config = await loadConfigFile(configPath, { baseUrlOverride });

  let baseline: PerfGateRunReport | null = null;
  if (baselinePath) {
    if (await fileExists(baselinePath)) {
      baseline = await loadRunReportFile(baselinePath);
      core.info(`Loaded baseline snapshot from ${baselinePath}.`);
    } else {
      core.warning(
        `Baseline file "${baselinePath}" not found — evaluating absolute budgets only.`
      );
    }
  }

  core.info(
    `Running PerfGate against ${config.baseUrl} (${config.targets.length} target${config.targets.length === 1 ? "" : "s"})...`
  );
  const current = await runSuite(config);

  await writeTextFile(jsonOutput, formatRunJson(current));

  const budgetsByTargetId = Object.fromEntries(
    config.targets.map((target) => [target.id, target.budgets])
  );
  const comparison = compareRuns(current, baseline, {
    budgetsByTargetId,
    defaultBudgets: config.budgets,
  });

  if (junitOutput) {
    await writeTextFile(junitOutput, formatJUnitReport(comparison));
    core.info(`Wrote JUnit XML report to ${junitOutput}.`);
  }

  core.info(formatTerminalReport(comparison, { color: false }));

  const markdown = formatMarkdownReport(comparison, { commentTag });

  if (writeSummary) {
    await core.summary.addRaw(markdown, true).write();
  }

  if (commentOnPr && githubToken) {
    await upsertPrComment(githubToken, markdown, commentTag);
  } else if (commentOnPr && !githubToken) {
    core.warning("comment-on-pr is enabled, but github-token is empty; skipping PR comment.");
  }

  core.setOutput("status", comparison.overallStatus);
  core.setOutput("passed-targets", String(comparison.summary.passed));
  core.setOutput("warned-targets", String(comparison.summary.warned));
  core.setOutput("failed-targets", String(comparison.summary.failed));
  core.setOutput("worst-p95-ms", String(comparison.summary.worstP95Ms));
  core.setOutput("report-path", jsonOutput);

  if (shouldFailGate(comparison.overallStatus, failOn)) {
    core.setFailed(
      `PerfGate gate failed (${comparison.summary.failed} failed, ${comparison.summary.warned} warned, ${comparison.summary.passed} passed).`
    );
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  core.setFailed(message);
});
