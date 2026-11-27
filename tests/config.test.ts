import { describe, expect, it } from "vitest";
import { interpolateEnv, resolveConfig } from "../src/config/loader.js";

describe("interpolateEnv", () => {
  it("resolves env variables and fallback defaults", () => {
    const env = { API_HOST: "https://api.example.com" };
    const resolved = interpolateEnv(
      {
        baseUrl: "${API_HOST}",
        fallback: "${UNSET_VAR:-http://127.0.0.1:8787}",
        nested: ["${API_HOST}/v1"],
      },
      env
    );

    expect(resolved).toEqual({
      baseUrl: "https://api.example.com",
      fallback: "http://127.0.0.1:8787",
      nested: ["https://api.example.com/v1"],
    });
  });

  it("throws when a required env variable without default is missing", () => {
    expect(() => interpolateEnv("${MISSING_SECRET}", {})).toThrow(
      'Missing required environment variable "MISSING_SECRET"'
    );
  });
});

describe("resolveConfig", () => {
  it("merges defaults, headers, and per-target budget overrides", () => {
    const resolved = resolveConfig(
      {
        baseUrl: "${BASE:-http://127.0.0.1:3000}/",
        defaults: {
          warmup: 1,
          samples: 15,
          concurrency: 3,
          headers: { Accept: "application/json", "X-Env": "ci" },
        },
        budgets: {
          maxP95Ms: 250,
          maxRegressionPct: 20,
          minDeltaMs: 8,
        },
        targets: [
          {
            id: "health",
            path: "/health",
            headers: { "X-Env": "override" },
            budgets: { maxP95Ms: 60 },
          },
        ],
      },
      { env: {} }
    );

    expect(resolved.baseUrl).toBe("http://127.0.0.1:3000");
    expect(resolved.targets[0]?.url).toBe("http://127.0.0.1:3000/health");
    expect(resolved.targets[0]?.headers).toEqual({
      Accept: "application/json",
      "X-Env": "override",
    });
    expect(resolved.targets[0]?.budgets.maxP95Ms).toBe(60);
    expect(resolved.targets[0]?.budgets.maxRegressionPct).toBe(20);
    expect(resolved.targets[0]?.budgets.minDeltaMs).toBe(8);
  });

  it("rejects duplicate target IDs", () => {
    expect(() =>
      resolveConfig({
        baseUrl: "http://127.0.0.1:3000",
        targets: [
          { id: "dup", path: "/a" },
          { id: "dup", path: "/b" },
        ],
      })
    ).toThrow("Target ids must be unique");
  });
});
