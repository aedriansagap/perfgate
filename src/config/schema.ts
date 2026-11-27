import { z } from "zod";

const httpMethodSchema = z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);

const jsonTypeSchema = z.enum([
  "string",
  "number",
  "boolean",
  "object",
  "array",
  "null",
]);

const jsonContractSchema = z
  .object({
    required: z.array(z.string().min(1)).optional(),
    types: z.record(z.string().min(1), jsonTypeSchema).optional(),
    equals: z.record(z.string().min(1), z.unknown()).optional(),
  })
  .strict();

const expectationsSchema = z
  .object({
    status: z
      .union([
        z.number().int().min(100).max(599),
        z.array(z.number().int().min(100).max(599)).min(1),
      ])
      .optional(),
    headers: z.record(z.string().min(1), z.string()).optional(),
    bodyContains: z.array(z.string()).optional(),
    maxBytes: z.number().int().positive().optional(),
    json: jsonContractSchema.optional(),
  })
  .strict();

const budgetsSchema = z
  .object({
    maxP95Ms: z.number().positive().optional(),
    maxP99Ms: z.number().positive().optional(),
    maxErrorRatePct: z.number().min(0).max(100).optional(),
    maxRegressionPct: z.number().min(0).optional(),
    warnRegressionPct: z.number().min(0).optional(),
    minDeltaMs: z.number().min(0).optional(),
  })
  .strict();

const defaultsSchema = z
  .object({
    warmup: z.number().int().min(0).max(100).optional(),
    samples: z.number().int().min(1).max(10_000).optional(),
    concurrency: z.number().int().min(1).max(256).optional(),
    timeoutMs: z.number().int().min(50).max(120_000).optional(),
    headers: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const targetSchema = z
  .object({
    id: z
      .string()
      .min(1)
      .regex(/^[a-zA-Z0-9._-]+$/, "Target id must contain only letters, numbers, '.', '_', or '-'"),
    name: z.string().min(1).optional(),
    method: httpMethodSchema.default("GET"),
    path: z.string().min(1),
    headers: z.record(z.string(), z.string()).optional(),
    body: z.unknown().optional(),
    warmup: z.number().int().min(0).max(100).optional(),
    samples: z.number().int().min(1).max(10_000).optional(),
    concurrency: z.number().int().min(1).max(256).optional(),
    timeoutMs: z.number().int().min(50).max(120_000).optional(),
    expect: expectationsSchema.optional(),
    budgets: budgetsSchema.optional(),
  })
  .strict();

export const perfGateConfigSchema = z
  .object({
    baseUrl: z.string().url("baseUrl must be a valid HTTP/HTTPS URL"),
    defaults: defaultsSchema.optional(),
    budgets: budgetsSchema.optional(),
    targets: z
      .array(targetSchema)
      .min(1, "At least one target endpoint is required")
      .refine(
        (targets) => new Set(targets.map((t) => t.id)).size === targets.length,
        "Target ids must be unique"
      ),
  })
  .strict();

export type RawPerfGateConfig = z.infer<typeof perfGateConfigSchema>;

const latencyStatsSchema = z.object({
  min: z.number(),
  mean: z.number(),
  p50: z.number(),
  p95: z.number(),
  p99: z.number(),
  max: z.number(),
  stdDev: z.number(),
});

const targetRunResultSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  method: httpMethodSchema,
  path: z.string().min(1),
  url: z.string().min(1),
  totalRequests: z.number().int().min(0),
  passedRequests: z.number().int().min(0),
  failedRequests: z.number().int().min(0),
  transportFailures: z.number().int().min(0),
  contractFailures: z.number().int().min(0),
  errorRatePct: z.number().min(0).max(100),
  rps: z.number().min(0),
  avgBytes: z.number().min(0),
  elapsedMs: z.number().min(0),
  latencyMs: latencyStatsSchema,
  sampleErrors: z.array(z.string()),
});

export const perfGateRunReportSchema = z.object({
  schemaVersion: z.literal(1),
  tool: z.literal("perfgate"),
  version: z.string(),
  timestamp: z.string(),
  baseUrl: z.string(),
  targets: z.array(targetRunResultSchema),
});
