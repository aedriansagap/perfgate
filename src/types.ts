export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";

export type JsonValueType =
  | "string"
  | "number"
  | "boolean"
  | "object"
  | "array"
  | "null";

export type GateStatus = "pass" | "warn" | "fail";

export type FailOnMode = "fail" | "warn" | "never";

export interface JsonContractRule {
  required?: string[];
  types?: Record<string, JsonValueType>;
  equals?: Record<string, unknown>;
}

export interface TargetExpectations {
  status?: number | number[];
  headers?: Record<string, string>;
  bodyContains?: string[];
  maxBytes?: number;
  json?: JsonContractRule;
}

export interface BudgetThresholds {
  maxP95Ms?: number;
  maxP99Ms?: number;
  maxErrorRatePct: number;
  maxRegressionPct?: number;
  warnRegressionPct?: number;
  minDeltaMs: number;
}

export interface ResolvedTargetConfig {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  warmup: number;
  samples: number;
  concurrency: number;
  timeoutMs: number;
  expect: TargetExpectations;
  budgets: BudgetThresholds;
}

export interface ResolvedPerfGateConfig {
  baseUrl: string;
  budgets: BudgetThresholds;
  targets: ResolvedTargetConfig[];
}

export interface RequestSample {
  durationMs: number;
  status: number | null;
  bytes: number;
  ok: boolean;
  transportError?: string;
  contractErrors: string[];
}

export interface LatencyStats {
  min: number;
  mean: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  stdDev: number;
}

export interface TargetRunResult {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  url: string;
  totalRequests: number;
  passedRequests: number;
  failedRequests: number;
  transportFailures: number;
  contractFailures: number;
  errorRatePct: number;
  rps: number;
  avgBytes: number;
  elapsedMs: number;
  latencyMs: LatencyStats;
  sampleErrors: string[];
}

export interface PerfGateRunReport {
  schemaVersion: 1;
  tool: "perfgate";
  version: string;
  timestamp: string;
  baseUrl: string;
  targets: TargetRunResult[];
}

export interface TargetBaselineDelta {
  baselineP50Ms: number;
  baselineP95Ms: number;
  baselineP99Ms: number;
  baselineErrorRatePct: number;
  p50DeltaMs: number;
  p50DeltaPct: number;
  p95DeltaMs: number;
  p95DeltaPct: number;
  p99DeltaMs: number;
  p99DeltaPct: number;
  errorRateDeltaPct: number;
}

export interface TargetComparison {
  id: string;
  name: string;
  method: HttpMethod;
  path: string;
  status: GateStatus;
  reasons: string[];
  current: TargetRunResult;
  budgets: BudgetThresholds;
  delta: TargetBaselineDelta | null;
}

export interface ComparisonSummary {
  total: number;
  passed: number;
  warned: number;
  failed: number;
  worstP95Ms: number;
}

export interface ComparisonReport {
  schemaVersion: 1;
  generatedAt: string;
  overallStatus: GateStatus;
  hasBaseline: boolean;
  baselineTimestamp: string | null;
  summary: ComparisonSummary;
  targets: TargetComparison[];
}
