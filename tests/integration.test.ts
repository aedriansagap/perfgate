import { createServer, type Server } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfigFile, loadRunReportFile } from "../src/config/loader.js";
import { compareRuns } from "../src/compare/diff.js";
import { formatRunJson, writeTextFile } from "../src/reporters/json.js";
import { formatJUnitReport } from "../src/reporters/junit.js";
import { formatMarkdownReport } from "../src/reporters/markdown.js";
import { runSuite } from "../src/runner/http-runner.js";

let server: Server;
let baseUrl = "";
let extraDelayMs = 0;
let injectContractBug = false;
let workDir = "";

beforeAll(async () => {
  workDir = await mkdtemp(join(tmpdir(), "perfgate-integration-"));

  server = createServer((req, res) => {
    const route = req.url ?? "/";
    const send = () => {
      if (route === "/api/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "ok", uptime: 42 }));
        return;
      }

      if (route === "/api/items") {
        const payload = injectContractBug
          ? { items: "broken-type" }
          : { items: [{ id: 1, name: "alpha" }, { id: 2, name: "beta" }] };
        res.writeHead(200, {
          "content-type": "application/json",
          "x-service": "perfgate-fixture",
        });
        res.end(JSON.stringify(payload));
        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not_found" }));
    };

    if (route === "/api/items" && extraDelayMs > 0) {
      setTimeout(send, extraDelayMs);
    } else {
      send();
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === "string") {
    throw new Error("Failed to bind ephemeral integration test server");
  }
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  await rm(workDir, { recursive: true, force: true });
});

describe("end-to-end PerfGate suite against live HTTP server", () => {
  it("captures baseline, passes normal check, and fails on latency regression or contract break", async () => {
    const configPath = join(workDir, "perfgate.yml");
    const baselinePath = join(workDir, "baseline.json");

    await writeFile(
      configPath,
      `baseUrl: "${baseUrl}"
defaults:
  warmup: 1
  samples: 8
  concurrency: 2
  timeoutMs: 2000
budgets:
  maxP95Ms: 500
  maxErrorRatePct: 0
  maxRegressionPct: 25
  minDeltaMs: 15
targets:
  - id: health
    method: GET
    path: /api/health
    expect:
      status: 200
      json:
        required: ["status", "uptime"]
        types:
          status: string
          uptime: number
        equals:
          status: "ok"
  - id: items
    method: GET
    path: /api/items
    expect:
      status: 200
      headers:
        x-service: perfgate-fixture
      json:
        required: ["items.0.id"]
        types:
          items: array
`,
      "utf8"
    );

    const config = await loadConfigFile(configPath);

    // 1. Capture baseline
    extraDelayMs = 5;
    injectContractBug = false;
    const baselineRun = await runSuite(config);
    await writeTextFile(baselinePath, formatRunJson(baselineRun));
    const reloadedBaseline = await loadRunReportFile(baselinePath);
    expect(reloadedBaseline.targets).toHaveLength(2);
    expect(reloadedBaseline.targets.every((t) => t.failedRequests === 0)).toBe(true);

    // 2. Normal check passes
    const passingRun = await runSuite(config);
    const budgetsByTargetId = Object.fromEntries(config.targets.map((t) => [t.id, t.budgets]));
    const passComparison = compareRuns(passingRun, reloadedBaseline, {
      budgetsByTargetId,
      defaultBudgets: config.budgets,
    });
    expect(passComparison.overallStatus).toBe("pass");

    // 3. Inject latency regression (+60ms delay on /api/items)
    extraDelayMs = 65;
    const slowRun = await runSuite(config);
    const slowComparison = compareRuns(slowRun, reloadedBaseline, {
      budgetsByTargetId,
      defaultBudgets: config.budgets,
    });
    expect(slowComparison.overallStatus).toBe("fail");
    const itemsDiff = slowComparison.targets.find((t) => t.id === "items");
    expect(itemsDiff?.status).toBe("fail");
    expect(itemsDiff?.reasons.some((r) => r.includes("regressed"))).toBe(true);

    // Write markdown & junit outputs and verify contents
    const mdPath = join(workDir, "report.md");
    const junitPath = join(workDir, "junit.xml");
    await writeTextFile(mdPath, formatMarkdownReport(slowComparison));
    await writeTextFile(junitPath, formatJUnitReport(slowComparison));
    expect(await readFile(mdPath, "utf8")).toContain("PerfGate Report — FAIL");
    expect(await readFile(junitPath, "utf8")).toContain('failures="1"');

    // 4. Inject contract bug
    extraDelayMs = 5;
    injectContractBug = true;
    const brokenRun = await runSuite(config);
    const brokenComparison = compareRuns(brokenRun, reloadedBaseline, {
      budgetsByTargetId,
      defaultBudgets: config.budgets,
    });
    expect(brokenComparison.overallStatus).toBe("fail");
    const brokenItems = brokenComparison.targets.find((t) => t.id === "items");
    expect(brokenItems?.current.contractFailures).toBe(8);
  });
});
