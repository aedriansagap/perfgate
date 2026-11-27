import { performance } from "node:perf_hooks";
import { evaluateContract } from "../assertions/contract.js";
import { computeLatencyStats, round2 } from "../stats/percentiles.js";
import type {
  PerfGateRunReport,
  RequestSample,
  ResolvedPerfGateConfig,
  ResolvedTargetConfig,
  TargetRunResult,
} from "../types.js";

const TOOL_VERSION = "0.1.0";
const MAX_RECORDED_ERRORS = 5;

function prepareRequestInit(target: ResolvedTargetConfig): RequestInit {
  const headers: Record<string, string> = { ...target.headers };
  let body: string | undefined;

  if (target.body !== undefined && target.method !== "GET" && target.method !== "HEAD") {
    if (typeof target.body === "string") {
      body = target.body;
    } else {
      body = JSON.stringify(target.body);
      const hasContentType = Object.keys(headers).some(
        (key) => key.toLowerCase() === "content-type"
      );
      if (!hasContentType) {
        headers["Content-Type"] = "application/json";
      }
    }
  }

  return {
    method: target.method,
    headers,
    body,
    signal: AbortSignal.timeout(target.timeoutMs),
  };
}

async function executeSingleRequest(target: ResolvedTargetConfig): Promise<RequestSample> {
  const start = performance.now();
  try {
    const res = await fetch(target.url, prepareRequestInit(target));
    const buffer = await res.arrayBuffer();
    const durationMs = performance.now() - start;
    const bytes = buffer.byteLength;
    const bodyText = new TextDecoder().decode(buffer);

    const headers: Record<string, string> = {};
    res.headers.forEach((value, key) => {
      headers[key] = value;
    });

    const contractErrors = evaluateContract(
      {
        status: res.status,
        headers,
        bodyText,
        bytes,
      },
      target.expect
    );

    return {
      durationMs,
      status: res.status,
      bytes,
      ok: contractErrors.length === 0,
      contractErrors,
    };
  } catch (error) {
    const durationMs = performance.now() - start;
    const message =
      error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    return {
      durationMs,
      status: null,
      bytes: 0,
      ok: false,
      transportError: message,
      contractErrors: [],
    };
  }
}

async function runBatch(
  target: ResolvedTargetConfig,
  count: number,
  concurrency: number
): Promise<RequestSample[]> {
  if (count <= 0) return [];
  const results: RequestSample[] = new Array(count);
  let nextIndex = 0;

  const workerCount = Math.min(concurrency, count);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= count) return;
      results[currentIndex] = await executeSingleRequest(target);
    }
  });

  await Promise.all(workers);
  return results;
}

export async function benchmarkTarget(
  target: ResolvedTargetConfig
): Promise<TargetRunResult> {
  if (target.warmup > 0) {
    await runBatch(target, target.warmup, Math.min(target.concurrency, target.warmup));
  }

  const batchStart = performance.now();
  const samples = await runBatch(target, target.samples, target.concurrency);
  const elapsedMs = Math.max(0.01, performance.now() - batchStart);

  let passedRequests = 0;
  let transportFailures = 0;
  let contractFailures = 0;
  let totalBytes = 0;
  const durations: number[] = [];
  const sampleErrors: string[] = [];
  const seenErrors = new Set<string>();

  for (const sample of samples) {
    durations.push(sample.durationMs);
    totalBytes += sample.bytes;

    if (sample.ok) {
      passedRequests += 1;
      continue;
    }

    if (sample.transportError) {
      transportFailures += 1;
      if (!seenErrors.has(sample.transportError) && sampleErrors.length < MAX_RECORDED_ERRORS) {
        seenErrors.add(sample.transportError);
        sampleErrors.push(sample.transportError);
      }
    }

    if (sample.contractErrors.length > 0) {
      contractFailures += 1;
      for (const err of sample.contractErrors) {
        if (!seenErrors.has(err) && sampleErrors.length < MAX_RECORDED_ERRORS) {
          seenErrors.add(err);
          sampleErrors.push(err);
        }
      }
    }
  }

  const totalRequests = samples.length;
  const failedRequests = totalRequests - passedRequests;
  const errorRatePct =
    totalRequests > 0 ? round2((failedRequests / totalRequests) * 100) : 0;
  const rps = round2((totalRequests / elapsedMs) * 1000);
  const avgBytes = totalRequests > 0 ? Math.round(totalBytes / totalRequests) : 0;

  return {
    id: target.id,
    name: target.name,
    method: target.method,
    path: target.path,
    url: target.url,
    totalRequests,
    passedRequests,
    failedRequests,
    transportFailures,
    contractFailures,
    errorRatePct,
    rps,
    avgBytes,
    elapsedMs: round2(elapsedMs),
    latencyMs: computeLatencyStats(durations),
    sampleErrors,
  };
}

export async function runSuite(
  config: ResolvedPerfGateConfig,
  options: {
    onTargetStart?: (target: ResolvedTargetConfig) => void;
    onTargetDone?: (result: TargetRunResult) => void;
  } = {}
): Promise<PerfGateRunReport> {
  const results: TargetRunResult[] = [];

  for (const target of config.targets) {
    options.onTargetStart?.(target);
    const result = await benchmarkTarget(target);
    options.onTargetDone?.(result);
    results.push(result);
  }

  return {
    schemaVersion: 1,
    tool: "perfgate",
    version: TOOL_VERSION,
    timestamp: new Date().toISOString(),
    baseUrl: config.baseUrl,
    targets: results,
  };
}
