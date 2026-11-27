import { round2 } from "../stats/percentiles.js";
import type {
  BudgetThresholds,
  ComparisonReport,
  FailOnMode,
  GateStatus,
  PerfGateRunReport,
  TargetBaselineDelta,
  TargetComparison,
} from "../types.js";

export interface CompareOptions {
  budgetsByTargetId?: Record<string, BudgetThresholds>;
  defaultBudgets?: BudgetThresholds;
}

const FALLBACK_BUDGETS: BudgetThresholds = {
  maxErrorRatePct: 0,
  minDeltaMs: 5,
};

function computePctDelta(baseline: number, current: number): number {
  if (baseline <= 0) {
    return current > 0 ? 100 : 0;
  }
  return round2(((current - baseline) / baseline) * 100);
}

export function compareRuns(
  current: PerfGateRunReport,
  baseline: PerfGateRunReport | null,
  options: CompareOptions = {}
): ComparisonReport {
  const baselineById = new Map(
    (baseline?.targets ?? []).map((target) => [target.id, target])
  );
  const defaultBudgets = options.defaultBudgets ?? FALLBACK_BUDGETS;

  let passed = 0;
  let warned = 0;
  let failed = 0;
  let worstP95Ms = 0;

  const targetComparisons: TargetComparison[] = current.targets.map((target) => {
    const budgets = options.budgetsByTargetId?.[target.id] ?? defaultBudgets;
    const baseTarget = baselineById.get(target.id);

    let delta: TargetBaselineDelta | null = null;
    if (baseTarget) {
      delta = {
        baselineP50Ms: baseTarget.latencyMs.p50,
        baselineP95Ms: baseTarget.latencyMs.p95,
        baselineP99Ms: baseTarget.latencyMs.p99,
        baselineErrorRatePct: baseTarget.errorRatePct,
        p50DeltaMs: round2(target.latencyMs.p50 - baseTarget.latencyMs.p50),
        p50DeltaPct: computePctDelta(baseTarget.latencyMs.p50, target.latencyMs.p50),
        p95DeltaMs: round2(target.latencyMs.p95 - baseTarget.latencyMs.p95),
        p95DeltaPct: computePctDelta(baseTarget.latencyMs.p95, target.latencyMs.p95),
        p99DeltaMs: round2(target.latencyMs.p99 - baseTarget.latencyMs.p99),
        p99DeltaPct: computePctDelta(baseTarget.latencyMs.p99, target.latencyMs.p99),
        errorRateDeltaPct: round2(target.errorRatePct - baseTarget.errorRatePct),
      };
    }

    const failReasons: string[] = [];
    const warnReasons: string[] = [];

    if (target.contractFailures > 0) {
      failReasons.push(
        `contract failed on ${target.contractFailures}/${target.totalRequests} requests`
      );
    }

    if (target.errorRatePct > budgets.maxErrorRatePct) {
      failReasons.push(
        `error rate ${target.errorRatePct.toFixed(1)}% exceeds budget (${budgets.maxErrorRatePct.toFixed(1)}%)`
      );
    }

    if (budgets.maxP95Ms !== undefined && target.latencyMs.p95 > budgets.maxP95Ms) {
      failReasons.push(
        `p95 ${target.latencyMs.p95.toFixed(1)}ms exceeds maxP95Ms (${budgets.maxP95Ms}ms)`
      );
    }

    if (budgets.maxP99Ms !== undefined && target.latencyMs.p99 > budgets.maxP99Ms) {
      failReasons.push(
        `p99 ${target.latencyMs.p99.toFixed(1)}ms exceeds maxP99Ms (${budgets.maxP99Ms}ms)`
      );
    }

    if (delta && delta.p95DeltaMs >= budgets.minDeltaMs) {
      if (
        budgets.maxRegressionPct !== undefined &&
        delta.p95DeltaPct > budgets.maxRegressionPct
      ) {
        failReasons.push(
          `p95 regressed +${delta.p95DeltaMs.toFixed(1)}ms (+${delta.p95DeltaPct.toFixed(1)}%), exceeding ${budgets.maxRegressionPct}% budget`
        );
      } else if (
        budgets.warnRegressionPct !== undefined &&
        delta.p95DeltaPct > budgets.warnRegressionPct
      ) {
        warnReasons.push(
          `p95 increased +${delta.p95DeltaMs.toFixed(1)}ms (+${delta.p95DeltaPct.toFixed(1)}%), exceeding ${budgets.warnRegressionPct}% warning threshold`
        );
      }
    }

    let status: GateStatus = "pass";
    if (failReasons.length > 0) {
      status = "fail";
      failed += 1;
    } else if (warnReasons.length > 0) {
      status = "warn";
      warned += 1;
    } else {
      passed += 1;
    }

    if (target.latencyMs.p95 > worstP95Ms) {
      worstP95Ms = target.latencyMs.p95;
    }

    return {
      id: target.id,
      name: target.name,
      method: target.method,
      path: target.path,
      status,
      reasons: [...failReasons, ...warnReasons],
      current: target,
      budgets,
      delta,
    };
  });

  const overallStatus: GateStatus =
    failed > 0 ? "fail" : warned > 0 ? "warn" : "pass";

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    overallStatus,
    hasBaseline: baseline !== null,
    baselineTimestamp: baseline?.timestamp ?? null,
    summary: {
      total: targetComparisons.length,
      passed,
      warned,
      failed,
      worstP95Ms: round2(worstP95Ms),
    },
    targets: targetComparisons,
  };
}

export function shouldFailGate(status: GateStatus, failOn: FailOnMode): boolean {
  if (failOn === "never") return false;
  if (failOn === "warn") return status === "fail" || status === "warn";
  return status === "fail";
}
