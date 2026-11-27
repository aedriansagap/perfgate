import type { ComparisonReport, GateStatus } from "../types.js";

export interface TerminalReporterOptions {
  color?: boolean;
}

function useAnsi(explicit?: boolean): boolean {
  if (explicit !== undefined) return explicit;
  if (process.env.NO_COLOR !== undefined) return false;
  return Boolean(process.stdout.isTTY);
}

function paint(text: string, code: string, enabled: boolean): string {
  return enabled ? `\u001b[${code}m${text}\u001b[0m` : text;
}

function statusLabel(status: GateStatus, color: boolean): string {
  switch (status) {
    case "pass":
      return paint("PASS", "32;1", color);
    case "warn":
      return paint("WARN", "33;1", color);
    case "fail":
      return paint("FAIL", "31;1", color);
  }
}

function padRight(value: string, width: number): string {
  return value.length >= width ? value : value + " ".repeat(width - value.length);
}

function padLeft(value: string, width: number): string {
  return value.length >= width ? value : " ".repeat(width - value.length) + value;
}

export function formatTerminalReport(
  report: ComparisonReport,
  options: TerminalReporterOptions = {}
): string {
  const color = useAnsi(options.color);
  const lines: string[] = [];

  lines.push("");
  lines.push(
    `${paint("PerfGate", "1", color)}  ${statusLabel(report.overallStatus, color)}  ` +
      `(${report.summary.passed} passed, ${report.summary.warned} warned, ${report.summary.failed} failed)`
  );
  lines.push("");

  const rows = report.targets.map((target) => {
    const c = target.current;
    const baseStr = target.delta ? `${target.delta.baselineP95Ms.toFixed(1)}ms` : "—";
    const deltaStr = target.delta
      ? `${target.delta.p95DeltaMs >= 0 ? "+" : ""}${target.delta.p95DeltaMs.toFixed(1)}ms (${target.delta.p95DeltaPct >= 0 ? "+" : ""}${target.delta.p95DeltaPct.toFixed(1)}%)`
      : "—";

    return {
      status: target.status,
      name: target.name,
      p50: `${c.latencyMs.p50.toFixed(1)}ms`,
      p95: `${c.latencyMs.p95.toFixed(1)}ms`,
      p99: `${c.latencyMs.p99.toFixed(1)}ms`,
      base: baseStr,
      delta: deltaStr,
      err: `${c.errorRatePct.toFixed(1)}%`,
    };
  });

  const widths = {
    name: Math.max("TARGET".length, ...rows.map((r) => r.name.length)),
    p50: Math.max("P50".length, ...rows.map((r) => r.p50.length)),
    p95: Math.max("P95".length, ...rows.map((r) => r.p95.length)),
    p99: Math.max("P99".length, ...rows.map((r) => r.p99.length)),
    base: Math.max("BASE P95".length, ...rows.map((r) => r.base.length)),
    delta: Math.max("P95 DELTA".length, ...rows.map((r) => r.delta.length)),
    err: Math.max("ERR".length, ...rows.map((r) => r.err.length)),
  };

  const header = [
    padRight("STATUS", 6),
    padRight("TARGET", widths.name),
    padLeft("P50", widths.p50),
    padLeft("P95", widths.p95),
    padLeft("P99", widths.p99),
    padLeft("BASE P95", widths.base),
    padLeft("P95 DELTA", widths.delta),
    padLeft("ERR", widths.err),
  ].join("  ");

  lines.push(paint(header, "2", color));
  lines.push(paint("-".repeat(header.length), "2", color));

  for (const row of rows) {
    const statusText = statusLabel(row.status, color);
    const padStatus = " ".repeat(2);
    lines.push(
      [
        `${statusText}${padStatus}`,
        padRight(row.name, widths.name),
        padLeft(row.p50, widths.p50),
        padLeft(row.p95, widths.p95),
        padLeft(row.p99, widths.p99),
        padLeft(row.base, widths.base),
        padLeft(row.delta, widths.delta),
        padLeft(row.err, widths.err),
      ].join("  ")
    );
  }

  const flagged = report.targets.filter(
    (t) => t.reasons.length > 0 || t.current.sampleErrors.length > 0
  );
  if (flagged.length > 0) {
    lines.push("");
    lines.push(paint("Findings:", "1", color));
    for (const target of flagged) {
      lines.push(`  • ${target.name} [${target.status.toUpperCase()}]`);
      for (const reason of target.reasons) {
        lines.push(`      - ${reason}`);
      }
      for (const err of target.current.sampleErrors) {
        lines.push(`      - sample error: ${err}`);
      }
    }
  }

  lines.push("");
  return `${lines.join("\n")}\n`;
}
