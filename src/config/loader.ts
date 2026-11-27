import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";
import { ZodError } from "zod";
import {
  perfGateConfigSchema,
  perfGateRunReportSchema,
  type RawPerfGateConfig,
} from "./schema.js";
import type {
  BudgetThresholds,
  PerfGateRunReport,
  ResolvedPerfGateConfig,
  ResolvedTargetConfig,
} from "../types.js";

const ENV_PATTERN = /\$\{([A-Z0-9_]+)(?::-([^}]*))?\}/g;

/**
 * Replaces `${VAR}` and `${VAR:-default}` placeholders recursively in parsed YAML data.
 * Throws a descriptive error if a required variable (no default) is unset.
 */
export function interpolateEnv(
  value: unknown,
  env: NodeJS.ProcessEnv = process.env
): unknown {
  if (typeof value === "string") {
    return value.replace(ENV_PATTERN, (_match, name: string, fallback?: string) => {
      const resolved = env[name];
      if (resolved !== undefined && resolved !== "") {
        return resolved;
      }
      if (fallback !== undefined) {
        return fallback;
      }
      throw new Error(
        `Missing required environment variable "${name}" referenced in PerfGate config.`
      );
    });
  }

  if (Array.isArray(value)) {
    return value.map((item) => interpolateEnv(item, env));
  }

  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = interpolateEnv(v, env);
    }
    return out;
  }

  return value;
}

function joinUrl(baseUrl: string, targetPath: string): string {
  if (/^https?:\/\//i.test(targetPath)) {
    return targetPath;
  }
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const cleanPath = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
  return `${cleanBase}${cleanPath}`;
}

function formatZodError(err: ZodError): string {
  return err.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "config";
      return `  - ${path}: ${issue.message}`;
    })
    .join("\n");
}

export function resolveConfig(
  rawInput: unknown,
  options: {
    env?: NodeJS.ProcessEnv;
    baseUrlOverride?: string;
  } = {}
): ResolvedPerfGateConfig {
  const interpolated = interpolateEnv(rawInput, options.env ?? process.env);
  let parsed: RawPerfGateConfig;

  try {
    parsed = perfGateConfigSchema.parse(interpolated);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new Error(`Invalid PerfGate configuration:\n${formatZodError(error)}`);
    }
    throw error;
  }

  const baseUrl = (options.baseUrlOverride?.trim() || parsed.baseUrl).replace(/\/+$/, "");
  try {
    new URL(baseUrl);
  } catch {
    throw new Error(`Invalid baseUrl override "${baseUrl}". Expected a valid HTTP/HTTPS URL.`);
  }

  const globalDefaults = {
    warmup: parsed.defaults?.warmup ?? 2,
    samples: parsed.defaults?.samples ?? 20,
    concurrency: parsed.defaults?.concurrency ?? 4,
    timeoutMs: parsed.defaults?.timeoutMs ?? 5000,
    headers: parsed.defaults?.headers ?? {},
  };

  const globalBudgets: BudgetThresholds = {
    maxP95Ms: parsed.budgets?.maxP95Ms,
    maxP99Ms: parsed.budgets?.maxP99Ms,
    maxErrorRatePct: parsed.budgets?.maxErrorRatePct ?? 0,
    maxRegressionPct: parsed.budgets?.maxRegressionPct,
    warnRegressionPct: parsed.budgets?.warnRegressionPct,
    minDeltaMs: parsed.budgets?.minDeltaMs ?? 5,
  };

  const targets: ResolvedTargetConfig[] = parsed.targets.map((target) => {
    const mergedBudgets: BudgetThresholds = {
      maxP95Ms: target.budgets?.maxP95Ms ?? globalBudgets.maxP95Ms,
      maxP99Ms: target.budgets?.maxP99Ms ?? globalBudgets.maxP99Ms,
      maxErrorRatePct: target.budgets?.maxErrorRatePct ?? globalBudgets.maxErrorRatePct,
      maxRegressionPct: target.budgets?.maxRegressionPct ?? globalBudgets.maxRegressionPct,
      warnRegressionPct: target.budgets?.warnRegressionPct ?? globalBudgets.warnRegressionPct,
      minDeltaMs: target.budgets?.minDeltaMs ?? globalBudgets.minDeltaMs,
    };

    const headers: Record<string, string> = {
      ...globalDefaults.headers,
      ...(target.headers ?? {}),
    };

    return {
      id: target.id,
      name: target.name ?? `${target.method} ${target.path}`,
      method: target.method,
      path: target.path,
      url: joinUrl(baseUrl, target.path),
      headers,
      body: target.body,
      warmup: target.warmup ?? globalDefaults.warmup,
      samples: target.samples ?? globalDefaults.samples,
      concurrency: target.concurrency ?? globalDefaults.concurrency,
      timeoutMs: target.timeoutMs ?? globalDefaults.timeoutMs,
      expect: target.expect ?? {},
      budgets: mergedBudgets,
    };
  });

  return {
    baseUrl,
    budgets: globalBudgets,
    targets,
  };
}

export async function loadConfigFile(
  configPath: string,
  options: {
    env?: NodeJS.ProcessEnv;
    baseUrlOverride?: string;
  } = {}
): Promise<ResolvedPerfGateConfig> {
  const content = await readFile(configPath, "utf8");
  const parsedYaml = parseYaml(content);
  return resolveConfig(parsedYaml, options);
}

export async function loadRunReportFile(reportPath: string): Promise<PerfGateRunReport> {
  const content = await readFile(reportPath, "utf8");
  const raw = JSON.parse(content) as unknown;
  try {
    return perfGateRunReportSchema.parse(raw);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new Error(
        `Invalid PerfGate report JSON at "${reportPath}":\n${formatZodError(error)}`
      );
    }
    throw error;
  }
}
