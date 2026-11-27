import type { ComparisonReport } from "../types.js";

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function formatJUnitReport(report: ComparisonReport): string {
  const totalTimeSec = report.targets.reduce(
    (sum, target) => sum + target.current.elapsedMs / 1000,
    0
  );

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="PerfGate" tests="${report.summary.total}" failures="${report.summary.failed}" time="${totalTimeSec.toFixed(3)}">`,
    `  <testsuite name="PerfGate API Latency &amp; Contract Gate" tests="${report.summary.total}" failures="${report.summary.failed}" time="${totalTimeSec.toFixed(3)}" timestamp="${escapeXml(report.generatedAt)}">`,
  ];

  for (const target of report.targets) {
    const timeSec = (target.current.elapsedMs / 1000).toFixed(3);
    const caseName = escapeXml(`${target.name} (p95=${target.current.latencyMs.p95.toFixed(1)}ms)`);
    const className = escapeXml(`perfgate.${target.id}`);

    if (target.status === "fail") {
      const message = escapeXml(target.reasons.join("; ") || "PerfGate budget failed");
      const details = escapeXml(
        [...target.reasons, ...target.current.sampleErrors.map((e) => `Sample error: ${e}`)].join(
          "\n"
        )
      );
      lines.push(
        `    <testcase classname="${className}" name="${caseName}" time="${timeSec}">`
      );
      lines.push(
        `      <failure message="${message}" type="PerfGateFailure">${details}</failure>`
      );
      lines.push("    </testcase>");
    } else {
      lines.push(
        `    <testcase classname="${className}" name="${caseName}" time="${timeSec}" />`
      );
    }
  }

  lines.push("  </testsuite>");
  lines.push("</testsuites>");

  return `${lines.join("\n")}\n`;
}
