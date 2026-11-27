import { describe, expect, it } from "vitest";
import { compareRuns } from "../src/compare/diff.js";
import { formatJUnitReport } from "../src/reporters/junit.js";
import { formatMarkdownReport, getStickyMarker } from "../src/reporters/markdown.js";
import { formatTerminalReport } from "../src/reporters/terminal.js";
import type { PerfGateRunReport } from "../src/types.js";

const baseline: PerfGateRunReport = {
  schemaVersion: 1,
  tool: "perfgate",
  version: "0.1.0",
  timestamp: "2026-11-25T10:00:00.000Z",
  baseUrl: "http://127.0.0.1:8787",
  targets: [
    {
      id: "health",
      name: "GET /api/health",
      method: "GET",
      path: "/api/health",
      url: "http://127.0.0.1:8787/api/health",
      totalRequests: 10,
      passedRequests: 10,
      failedRequests: 0,
      transportFailures: 0,
      contractFailures: 0,
      errorRatePct: 0,
      rps: 180,
      avgBytes: 42,
      elapsedMs: 55,
      latencyMs: { min: 4, mean: 8, p50: 8, p95: 12, p99: 14, max: 15, stdDev: 2 },
      sampleErrors: [],
    },
    {
      id: "search",
      name: "POST /api/search",
      method: "POST",
      path: "/api/search",
      url: "http://127.0.0.1:8787/api/search",
      totalRequests: 10,
      passedRequests: 10,
      failedRequests: 0,
      transportFailures: 0,
      contractFailures: 0,
      errorRatePct: 0,
      rps: 45,
      avgBytes: 912,
      elapsedMs: 220,
      latencyMs: { min: 60, mean: 90, p50: 88, p95: 110, p99: 120, max: 125, stdDev: 12 },
      sampleErrors: [],
    },
  ],
};

const current: PerfGateRunReport = {
  ...baseline,
  timestamp: "2026-11-26T10:00:00.000Z",
  targets: [
    baseline.targets[0]!,
    {
      ...baseline.targets[1]!,
      latencyMs: { min: 110, mean: 165, p50: 160, p95: 210, p99: 230, max: 245, stdDev: 22 },
      sampleErrors: ['JSON field "meta.total" expected type "number", got "string"'],
      contractFailures: 1,
      failedRequests: 1,
      passedRequests: 9,
      errorRatePct: 10,
    },
  ],
};

describe("reporters", () => {
  const report = compareRuns(current, baseline, {
    defaultBudgets: {
      maxP95Ms: 180,
      maxErrorRatePct: 0,
      maxRegressionPct: 20,
      minDeltaMs: 5,
    },
  });

  it("formats Markdown report with sticky marker, diff table, and findings", () => {
    const md = formatMarkdownReport(report, { commentTag: "api-v1" });
    expect(md).toContain(getStickyMarker("api-v1"));
    expect(md).toContain("## PerfGate Report — FAIL (1 failed, 1 passed)");
    expect(md).toContain("`GET /api/health`");
    expect(md).toContain("`POST /api/search`");
    expect(md).toContain("+100.0 ms (+90.9%)");
    expect(md).toContain("### Gate Findings");
    expect(md).toContain("<details>");
  });

  it("formats valid JUnit XML with escaped failure attributes", () => {
    const xml = formatJUnitReport(report);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('tests="2" failures="1"');
    expect(xml).toContain('<failure message="');
    expect(xml).toContain("&quot;meta.total&quot;");
  });

  it("formats clean plain-text terminal table when color is disabled", () => {
    const text = formatTerminalReport(report, { color: false });
    expect(text).not.toContain("\u001b[");
    expect(text).toContain("PerfGate  FAIL");
    expect(text).toContain("POST /api/search");
    expect(text).toContain("Findings:");
  });
});
