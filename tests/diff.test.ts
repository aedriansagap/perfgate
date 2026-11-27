import { describe, expect, it } from "vitest";
import { compareRuns, shouldFailGate } from "../src/compare/diff.js";
import type { PerfGateRunReport, TargetRunResult } from "../src/types.js";

function makeTarget(overrides: Partial<TargetRunResult> = {}): TargetRunResult {
  return {
    id: "health",
    name: "GET /api/health",
    method: "GET",
    path: "/api/health",
    url: "http://127.0.0.1:8787/api/health",
    totalRequests: 20,
    passedRequests: 20,
    failedRequests: 0,
    transportFailures: 0,
    contractFailures: 0,
    errorRatePct: 0,
    rps: 200,
    avgBytes: 64,
    elapsedMs: 100,
    latencyMs: {
      min: 5,
      mean: 10,
      p50: 10,
      p95: 20,
      p99: 24,
      max: 25,
      stdDev: 3,
    },
    sampleErrors: [],
    ...overrides,
  };
}

function makeReport(targets: TargetRunResult[]): PerfGateRunReport {
  return {
    schemaVersion: 1,
    tool: "perfgate",
    version: "0.1.0",
    timestamp: "2026-11-26T00:00:00.000Z",
    baseUrl: "http://127.0.0.1:8787",
    targets,
  };
}

describe("compareRuns", () => {
  it("ignores noisy sub-threshold regressions below minDeltaMs", () => {
    const baseline = makeReport([
      makeTarget({
        latencyMs: { min: 1, mean: 2, p50: 2, p95: 3, p99: 4, max: 5, stdDev: 0.5 },
      }),
    ]);
    const current = makeReport([
      makeTarget({
        // +1.5ms (+50%), but below 5ms noise floor
        latencyMs: { min: 2, mean: 3, p50: 3, p95: 4.5, p99: 5, max: 6, stdDev: 0.7 },
      }),
    ]);

    const diff = compareRuns(current, baseline, {
      defaultBudgets: {
        maxErrorRatePct: 0,
        maxRegressionPct: 20,
        warnRegressionPct: 10,
        minDeltaMs: 5,
      },
    });

    expect(diff.overallStatus).toBe("pass");
    expect(diff.targets[0]?.delta?.p95DeltaPct).toBe(50);
    expect(diff.targets[0]?.reasons).toEqual([]);
  });

  it("emits warn when p95 increase crosses warnRegressionPct and minDeltaMs", () => {
    const baseline = makeReport([
      makeTarget({
        latencyMs: { min: 40, mean: 80, p50: 80, p95: 100, p99: 110, max: 120, stdDev: 10 },
      }),
    ]);
    const current = makeReport([
      makeTarget({
        latencyMs: { min: 50, mean: 95, p50: 95, p95: 115, p99: 125, max: 130, stdDev: 12 },
      }),
    ]);

    const diff = compareRuns(current, baseline, {
      defaultBudgets: {
        maxErrorRatePct: 0,
        maxRegressionPct: 25,
        warnRegressionPct: 10,
        minDeltaMs: 5,
      },
    });

    expect(diff.overallStatus).toBe("warn");
    expect(diff.summary.warned).toBe(1);
    expect(diff.targets[0]?.reasons[0]).toContain("warning threshold");
  });

  it("fails on p95 regression above maxRegressionPct, absolute maxP95Ms, or contract errors", () => {
    const baseline = makeReport([
      makeTarget({
        id: "items",
        latencyMs: { min: 50, mean: 80, p50: 80, p95: 100, p99: 120, max: 130, stdDev: 10 },
      }),
    ]);
    const current = makeReport([
      makeTarget({
        id: "items",
        contractFailures: 2,
        failedRequests: 2,
        passedRequests: 18,
        errorRatePct: 10,
        latencyMs: { min: 80, mean: 140, p50: 130, p95: 220, p99: 260, max: 280, stdDev: 25 },
      }),
    ]);

    const diff = compareRuns(current, baseline, {
      defaultBudgets: {
        maxP95Ms: 200,
        maxP99Ms: 250,
        maxErrorRatePct: 0,
        maxRegressionPct: 20,
        minDeltaMs: 5,
      },
    });

    expect(diff.overallStatus).toBe("fail");
    expect(diff.summary.failed).toBe(1);
    expect(diff.targets[0]?.reasons.length).toBe(5);
  });
});

describe("shouldFailGate", () => {
  it("evaluates fail-on modes accurately", () => {
    expect(shouldFailGate("pass", "fail")).toBe(false);
    expect(shouldFailGate("warn", "fail")).toBe(false);
    expect(shouldFailGate("fail", "fail")).toBe(true);

    expect(shouldFailGate("pass", "warn")).toBe(false);
    expect(shouldFailGate("warn", "warn")).toBe(true);
    expect(shouldFailGate("fail", "warn")).toBe(true);

    expect(shouldFailGate("fail", "never")).toBe(false);
  });
});
