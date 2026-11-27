import { describe, expect, it } from "vitest";
import { computeLatencyStats, percentileSorted } from "../src/stats/percentiles.js";

describe("percentileSorted", () => {
  it("handles empty and single-element arrays", () => {
    expect(percentileSorted([], 95)).toBe(0);
    expect(percentileSorted([42.5], 50)).toBe(42.5);
    expect(percentileSorted([42.5], 99)).toBe(42.5);
  });

  it("linearly interpolates percentiles on sorted values", () => {
    const sorted = [10, 20, 30, 40, 50];
    expect(percentileSorted(sorted, 0)).toBe(10);
    expect(percentileSorted(sorted, 50)).toBe(30);
    expect(percentileSorted(sorted, 95)).toBeCloseTo(48, 5);
    expect(percentileSorted(sorted, 100)).toBe(50);
  });
});

describe("computeLatencyStats", () => {
  it("returns zeroed stats for empty input", () => {
    expect(computeLatencyStats([])).toEqual({
      min: 0,
      mean: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      max: 0,
      stdDev: 0,
    });
  });

  it("computes accurate stats regardless of input order", () => {
    const stats = computeLatencyStats([50, 10, 40, 20, 30]);
    expect(stats.min).toBe(10);
    expect(stats.mean).toBe(30);
    expect(stats.p50).toBe(30);
    expect(stats.p95).toBe(48);
    expect(stats.p99).toBe(49.6);
    expect(stats.max).toBe(50);
    expect(stats.stdDev).toBe(14.14);
  });

  it("computes zero standard deviation for identical samples", () => {
    const stats = computeLatencyStats([15, 15, 15, 15]);
    expect(stats.stdDev).toBe(0);
    expect(stats.p95).toBe(15);
  });
});
