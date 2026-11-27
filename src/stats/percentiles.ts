import type { LatencyStats } from "../types.js";

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes a linear-interpolated percentile (0..100) over a pre-sorted ascending array.
 */
export function percentileSorted(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0] ?? 0;

  const clamped = Math.min(100, Math.max(0, p));
  const rank = (clamped / 100) * (sortedAsc.length - 1);
  const lowerIdx = Math.floor(rank);
  const upperIdx = Math.ceil(rank);
  const lowerVal = sortedAsc[lowerIdx] ?? 0;
  const upperVal = sortedAsc[upperIdx] ?? lowerVal;

  if (lowerIdx === upperIdx) return lowerVal;
  const fraction = rank - lowerIdx;
  return lowerVal + fraction * (upperVal - lowerVal);
}

export function computeLatencyStats(durationsMs: number[]): LatencyStats {
  if (durationsMs.length === 0) {
    return {
      min: 0,
      mean: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      max: 0,
      stdDev: 0,
    };
  }

  const sorted = [...durationsMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const mean = sum / sorted.length;
  const variance =
    sorted.reduce((acc, val) => acc + (val - mean) ** 2, 0) / sorted.length;

  return {
    min: round2(sorted[0] ?? 0),
    mean: round2(mean),
    p50: round2(percentileSorted(sorted, 50)),
    p95: round2(percentileSorted(sorted, 95)),
    p99: round2(percentileSorted(sorted, 99)),
    max: round2(sorted[sorted.length - 1] ?? 0),
    stdDev: round2(Math.sqrt(variance)),
  };
}
