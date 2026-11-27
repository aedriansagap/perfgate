import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { ComparisonReport, PerfGateRunReport } from "../types.js";

export function formatRunJson(report: PerfGateRunReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function formatComparisonJson(report: ComparisonReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export async function writeTextFile(filePath: string, content: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}
