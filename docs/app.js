(() => {
  const PRESETS = {
    healthy: {
      budgets: { maxP95Ms: 200, maxRegressionPct: 20, warnRegressionPct: 10, minDeltaMs: 5 },
      targets: [
        { id: "health", method: "GET", path: "/api/health", baselineP95: 12.0, currentP95: 12.4, errorRate: 0, contractOk: true },
        { id: "projects", method: "GET", path: "/api/projects", baselineP95: 82.0, currentP95: 84.0, errorRate: 0, contractOk: true },
        { id: "search", method: "POST", path: "/api/search", baselineP95: 74.0, currentP95: 71.5, errorRate: 0, contractOk: true },
      ],
    },
    warn: {
      budgets: { maxP95Ms: 220, maxRegressionPct: 25, warnRegressionPct: 10, minDeltaMs: 5 },
      targets: [
        { id: "health", method: "GET", path: "/api/health", baselineP95: 12.0, currentP95: 13.0, errorRate: 0, contractOk: true },
        { id: "projects", method: "GET", path: "/api/projects", baselineP95: 100.0, currentP95: 116.0, errorRate: 0, contractOk: true },
        { id: "search", method: "POST", path: "/api/search", baselineP95: 72.0, currentP95: 74.0, errorRate: 0, contractOk: true },
      ],
    },
    regression: {
      budgets: { maxP95Ms: 200, maxRegressionPct: 20, warnRegressionPct: 10, minDeltaMs: 5 },
      targets: [
        { id: "health", method: "GET", path: "/api/health", baselineP95: 11.6, currentP95: 12.1, errorRate: 0, contractOk: true },
        { id: "projects", method: "GET", path: "/api/projects", baselineP95: 142.0, currentP95: 218.4, errorRate: 0, contractOk: true },
        { id: "search", method: "POST", path: "/api/search", baselineP95: 70.1, currentP95: 68.5, errorRate: 0, contractOk: true },
      ],
    },
    noisefloor: {
      budgets: { maxP95Ms: 200, maxRegressionPct: 20, warnRegressionPct: 10, minDeltaMs: 5 },
      targets: [
        { id: "health", method: "GET", path: "/api/health", baselineP95: 3.0, currentP95: 4.8, errorRate: 0, contractOk: true },
        { id: "ping", method: "GET", path: "/api/ping", baselineP95: 2.0, currentP95: 3.5, errorRate: 0, contractOk: true },
        { id: "projects", method: "GET", path: "/api/projects", baselineP95: 90.0, currentP95: 92.0, errorRate: 0, contractOk: true },
      ],
    },
    contract: {
      budgets: { maxP95Ms: 200, maxRegressionPct: 20, warnRegressionPct: 10, minDeltaMs: 5 },
      targets: [
        { id: "health", method: "GET", path: "/api/health", baselineP95: 12.0, currentP95: 11.8, errorRate: 0, contractOk: true },
        { id: "projects", method: "GET", path: "/api/projects", baselineP95: 88.0, currentP95: 91.0, errorRate: 0, contractOk: true },
        { id: "search", method: "POST", path: "/api/search", baselineP95: 68.0, currentP95: 65.0, errorRate: 5, contractOk: false },
      ],
    },
  };

  let state = {
    budgets: { ...PRESETS.healthy.budgets },
    targets: PRESETS.healthy.targets.map((t) => ({ ...t })),
    activeTab: "rendered",
  };

  const els = {
    maxP95: document.getElementById("input-max-p95"),
    maxReg: document.getElementById("input-max-reg"),
    warnReg: document.getElementById("input-warn-reg"),
    minDelta: document.getElementById("input-min-delta"),
    outMaxP95: document.getElementById("out-max-p95"),
    outMaxReg: document.getElementById("out-max-reg"),
    outWarnReg: document.getElementById("out-warn-reg"),
    outMinDelta: document.getElementById("out-min-delta"),
    targetsEditor: document.getElementById("targets-editor"),
    addTargetBtn: document.getElementById("add-target-btn"),
    verdictStrip: document.getElementById("verdict-strip"),
    verdictBadge: document.getElementById("verdict-badge"),
    verdictSummary: document.getElementById("verdict-summary"),
    prBody: document.getElementById("pr-comment-body"),
    paneRendered: document.getElementById("pane-rendered"),
    paneCode: document.getElementById("pane-code"),
    codeOutput: document.getElementById("code-output"),
    copyOutputBtn: document.getElementById("copy-output-btn"),
    copyNpxBtn: document.getElementById("copy-npx-btn"),
    themeToggle: document.getElementById("theme-toggle"),
  };

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function evaluate() {
    const b = state.budgets;
    let passed = 0;
    let warned = 0;
    let failed = 0;
    let worstP95 = 0;

    const evaluated = state.targets.map((t) => {
      const deltaMs = round1(t.currentP95 - t.baselineP95);
      const deltaPct =
        t.baselineP95 > 0 ? round1(((t.currentP95 - t.baselineP95) / t.baselineP95) * 100) : 0;
      const p50 = round1(t.currentP95 * 0.62);

      const failReasons = [];
      const warnReasons = [];

      if (!t.contractOk) {
        failReasons.push('contract failed: JSON field "items" expected type "array", got "string"');
      }
      if (t.errorRate > 0) {
        failReasons.push(`error rate ${t.errorRate.toFixed(1)}% exceeds budget (0.0%)`);
      }
      if (t.currentP95 > b.maxP95Ms) {
        failReasons.push(`p95 ${t.currentP95.toFixed(1)}ms exceeds maxP95Ms (${b.maxP95Ms}ms)`);
      }
      if (deltaMs >= b.minDeltaMs) {
        if (deltaPct > b.maxRegressionPct) {
          failReasons.push(
            `p95 regressed +${deltaMs.toFixed(1)}ms (+${deltaPct.toFixed(1)}%), exceeding ${b.maxRegressionPct}% budget`
          );
        } else if (b.warnRegressionPct > 0 && deltaPct > b.warnRegressionPct) {
          warnReasons.push(
            `p95 increased +${deltaMs.toFixed(1)}ms (+${deltaPct.toFixed(1)}%), exceeding ${b.warnRegressionPct}% warning threshold`
          );
        }
      }

      const noiseFiltered =
        deltaMs > 0 && deltaMs < b.minDeltaMs && deltaPct > b.maxRegressionPct;

      let status = "pass";
      if (failReasons.length > 0) {
        status = "fail";
        failed += 1;
      } else if (warnReasons.length > 0) {
        status = "warn";
        warned += 1;
      } else {
        passed += 1;
      }

      if (t.currentP95 > worstP95) worstP95 = t.currentP95;

      return {
        ...t,
        name: `${t.method} ${t.path}`,
        p50,
        deltaMs,
        deltaPct,
        status,
        reasons: [...failReasons, ...warnReasons],
        noiseFiltered,
      };
    });

    const overall = failed > 0 ? "fail" : warned > 0 ? "warn" : "pass";
    return { overall, passed, warned, failed, worstP95: round1(worstP95), targets: evaluated };
  }

  function buildMarkdown(result) {
    const parts = [];
    if (result.failed > 0) parts.push(`${result.failed} failed`);
    if (result.warned > 0) parts.push(`${result.warned} warned`);
    if (result.passed > 0) parts.push(`${result.passed} passed`);

    const lines = [
      "<!-- perfgate-report:default -->",
      `## PerfGate Report — ${result.overall.toUpperCase()} (${parts.join(", ")})`,
      "",
      "| Target | Status | p50 | p95 | Baseline p95 | p95 Delta | Error Rate | Contract |",
      "| :--- | :---: | ---: | ---: | ---: | ---: | ---: | :---: |",
    ];

    for (const t of result.targets) {
      const sign = t.deltaMs >= 0 ? "+" : "";
      const pSign = t.deltaPct >= 0 ? "+" : "";
      const deltaStr = `${sign}${t.deltaMs.toFixed(1)} ms (${pSign}${t.deltaPct.toFixed(1)}%)`;
      lines.push(
        `| \`${t.name}\` | **${t.status.toUpperCase()}** | ${t.p50.toFixed(1)} ms | ${t.currentP95.toFixed(1)} ms | ${t.baselineP95.toFixed(1)} ms | ${deltaStr} | ${t.errorRate.toFixed(1)}% | ${t.contractOk ? "OK" : "1 err"} |`
      );
    }

    const flagged = result.targets.filter((t) => t.reasons.length > 0);
    if (flagged.length > 0) {
      lines.push("", "### Gate Findings", "");
      for (const t of flagged) {
        lines.push(`- **\`${t.name}\`** (${t.status.toUpperCase()})`);
        for (const r of t.reasons) lines.push(`  - ${r}`);
      }
    }

    lines.push(
      "",
      `<sub>Generated by <a href="https://github.com/aedriansagap/perfgate">PerfGate</a> · Worst p95: ${result.worstP95.toFixed(1)} ms</sub>`
    );

    return lines.join("\n");
  }

  function buildYamlConfig() {
    const b = state.budgets;
    const targetsYaml = state.targets
      .map(
        (t) => `  - id: ${t.id}
    method: ${t.method}
    path: ${t.path}
    expect:
      status: 200`
      )
      .join("\n\n");

    return `baseUrl: "\${PERFGATE_BASE_URL:-http://127.0.0.1:8787}"

defaults:
  warmup: 2
  samples: 20
  concurrency: 4
  timeoutMs: 5000

budgets:
  maxP95Ms: ${b.maxP95Ms}
  maxErrorRatePct: 0
  maxRegressionPct: ${b.maxRegressionPct}
  warnRegressionPct: ${b.warnRegressionPct}
  minDeltaMs: ${b.minDeltaMs}

targets:
${targetsYaml}`;
  }

  function buildWorkflowYaml() {
    return `name: PerfGate API Gate

on:
  pull_request:
    branches: [main]

permissions:
  contents: read
  pull-requests: write

jobs:
  perfgate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run PerfGate latency & contract check
        uses: aedriansagap/perfgate@v1
        with:
          config: perfgate.yml
          baseline: .perfgate/baseline.json
          fail-on: fail
          comment-on-pr: true
          write-summary: true`;
  }

  function renderTargetsEditor() {
    els.targetsEditor.innerHTML = "";

    state.targets.forEach((target, idx) => {
      const row = document.createElement("div");
      row.className = "target-row";
      row.innerHTML = `
        <div class="target-row-top">
          <div class="target-endpoint">
            <select class="method-select" aria-label="HTTP method">
              ${["GET", "POST", "PUT", "PATCH", "DELETE"]
                .map((m) => `<option value="${m}" ${m === target.method ? "selected" : ""}>${m}</option>`)
                .join("")}
            </select>
            <input class="path-input" type="text" value="${escapeHtml(target.path)}" aria-label="Endpoint path" />
          </div>
          ${state.targets.length > 1 ? '<button type="button" class="remove-btn" title="Remove endpoint" aria-label="Remove endpoint">&times;</button>' : ""}
        </div>
        <div class="target-metrics-grid">
          <label class="mini-field">
            <span>Base (ms)</span>
            <input class="num-input base-p95" type="number" min="1" max="2000" step="1" value="${target.baselineP95}" />
          </label>
          <label class="mini-field">
            <span>PR (ms)</span>
            <input class="num-input cur-p95" type="number" min="1" max="2000" step="1" value="${target.currentP95}" />
          </label>
          <label class="mini-field">
            <span>Err %</span>
            <input class="num-input err-rate" type="number" min="0" max="100" step="1" value="${target.errorRate}" />
          </label>
          <div class="mini-field">
            <span>Contract</span>
            <button type="button" class="contract-toggle ${target.contractOk ? "is-ok" : "is-broken"}">
              ${target.contractOk ? "OK" : "BROKEN"}
            </button>
          </div>
        </div>
      `;

      row.querySelector(".method-select").addEventListener("change", (e) => {
        state.targets[idx].method = e.target.value;
        renderPreview();
      });
      row.querySelector(".path-input").addEventListener("input", (e) => {
        state.targets[idx].path = e.target.value || "/";
        state.targets[idx].id =
          state.targets[idx].path
            .replace(/^\/+|\/+$/g, "")
            .replace(/[^a-zA-Z0-9]+/g, "-") || `target-${idx + 1}`;
        renderPreview();
      });
      row.querySelector(".base-p95").addEventListener("input", (e) => {
        state.targets[idx].baselineP95 = Math.max(0.1, Number(e.target.value) || 0.1);
        renderPreview();
      });
      row.querySelector(".cur-p95").addEventListener("input", (e) => {
        state.targets[idx].currentP95 = Math.max(0.1, Number(e.target.value) || 0.1);
        renderPreview();
      });
      row.querySelector(".err-rate").addEventListener("input", (e) => {
        state.targets[idx].errorRate = Math.min(100, Math.max(0, Number(e.target.value) || 0));
        renderPreview();
      });
      row.querySelector(".contract-toggle").addEventListener("click", () => {
        state.targets[idx].contractOk = !state.targets[idx].contractOk;
        renderTargetsEditor();
        renderPreview();
      });

      const removeBtn = row.querySelector(".remove-btn");
      if (removeBtn) {
        removeBtn.addEventListener("click", () => {
          state.targets.splice(idx, 1);
          renderTargetsEditor();
          renderPreview();
        });
      }

      els.targetsEditor.appendChild(row);
    });
  }

  function renderPreview() {
    const result = evaluate();

    els.outMaxP95.textContent = `${state.budgets.maxP95Ms} ms`;
    els.outMaxReg.textContent = `${state.budgets.maxRegressionPct}%`;
    els.outWarnReg.textContent = `${state.budgets.warnRegressionPct}%`;
    els.outMinDelta.textContent = `${state.budgets.minDeltaMs} ms`;

    els.verdictStrip.className = `verdict-strip is-${result.overall}`;
    els.verdictBadge.className = `status-pill is-${result.overall}`;
    els.verdictBadge.textContent = result.overall.toUpperCase();

    const summaryBits = [];
    if (result.failed > 0) summaryBits.push(`${result.failed} failed`);
    if (result.warned > 0) summaryBits.push(`${result.warned} warned`);
    if (result.passed > 0) summaryBits.push(`${result.passed} passed`);
    els.verdictSummary.textContent = `${summaryBits.join(" · ")} · Worst p95: ${result.worstP95.toFixed(1)} ms`;

    const rowsHtml = result.targets
      .map((t) => {
        const sign = t.deltaMs >= 0 ? "+" : "";
        const pSign = t.deltaPct >= 0 ? "+" : "";
        const deltaCell = `${sign}${t.deltaMs.toFixed(1)}ms (${pSign}${t.deltaPct.toFixed(1)}%)`;
        return `
          <tr>
            <td><code>${escapeHtml(t.name)}</code></td>
            <td class="cell-status-${t.status}">${t.status.toUpperCase()}</td>
            <td class="num">${t.currentP95.toFixed(1)}ms</td>
            <td class="num">${t.baselineP95.toFixed(1)}ms</td>
            <td class="num">${deltaCell}</td>
            <td class="num">${t.errorRate.toFixed(1)}%</td>
            <td>${t.contractOk ? "OK" : "1 err"}</td>
          </tr>
        `;
      })
      .join("");

    const flagged = result.targets.filter((t) => t.reasons.length > 0);
    const filtered = result.targets.filter((t) => t.noiseFiltered);

    let findingsHtml = "";
    if (flagged.length > 0) {
      findingsHtml = `
        <div class="findings-box">
          <h5>Gate Findings</h5>
          <ul class="findings-list">
            ${flagged
              .map(
                (t) =>
                  `<li><strong><code>${escapeHtml(t.name)}</code></strong> — ${t.reasons
                    .map(escapeHtml)
                    .join("; ")}</li>`
              )
              .join("")}
          </ul>
        </div>
      `;
    } else if (filtered.length > 0) {
      findingsHtml = `
        <div class="findings-box">
          <h5>Noise Floor Active (minDeltaMs = ${state.budgets.minDeltaMs} ms)</h5>
          <ul class="findings-list">
            ${filtered
              .map(
                (t) =>
                  `<li><strong><code>${escapeHtml(t.name)}</code></strong> changed by +${t.deltaPct.toFixed(1)}% (+${t.deltaMs.toFixed(1)} ms), ignored because delta is below the ${state.budgets.minDeltaMs} ms noise floor.</li>`
              )
              .join("")}
          </ul>
        </div>
      `;
    }

    els.prBody.innerHTML = `
      <h4>PerfGate Report — ${result.overall.toUpperCase()} (${summaryBits.join(", ")})</h4>
      <table class="pr-table">
        <thead>
          <tr>
            <th>Target</th>
            <th>Status</th>
            <th class="num">p95</th>
            <th class="num">Base p95</th>
            <th class="num">p95 Delta</th>
            <th class="num">Err</th>
            <th>Contract</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      ${findingsHtml}
      <p class="pr-footnote">Marker: &lt;!-- perfgate-report:default --&gt; · Worst p95: ${result.worstP95.toFixed(1)} ms</p>
    `;

    if (state.activeTab === "rendered") {
      els.paneRendered.hidden = false;
      els.paneCode.hidden = true;
    } else {
      els.paneRendered.hidden = true;
      els.paneCode.hidden = false;
      if (state.activeTab === "markdown") {
        els.codeOutput.textContent = buildMarkdown(result);
      } else if (state.activeTab === "config") {
        els.codeOutput.textContent = buildYamlConfig();
      } else {
        els.codeOutput.textContent = buildWorkflowYaml();
      }
    }
  }

  function applyPreset(name) {
    const preset = PRESETS[name];
    if (!preset) return;
    state.budgets = { ...preset.budgets };
    state.targets = preset.targets.map((t) => ({ ...t }));

    els.maxP95.value = String(state.budgets.maxP95Ms);
    els.maxReg.value = String(state.budgets.maxRegressionPct);
    els.warnReg.value = String(state.budgets.warnRegressionPct);
    els.minDelta.value = String(state.budgets.minDeltaMs);

    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.preset === name);
    });

    renderTargetsEditor();
    renderPreview();
  }

  els.maxP95.addEventListener("input", (e) => {
    state.budgets.maxP95Ms = Number(e.target.value);
    renderPreview();
  });
  els.maxReg.addEventListener("input", (e) => {
    state.budgets.maxRegressionPct = Number(e.target.value);
    renderPreview();
  });
  els.warnReg.addEventListener("input", (e) => {
    state.budgets.warnRegressionPct = Number(e.target.value);
    renderPreview();
  });
  els.minDelta.addEventListener("input", (e) => {
    state.budgets.minDeltaMs = Number(e.target.value);
    renderPreview();
  });

  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => applyPreset(btn.dataset.preset));
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => {
        const active = b === btn;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      renderPreview();
    });
  });

  els.addTargetBtn.addEventListener("click", () => {
    const num = state.targets.length + 1;
    state.targets.push({
      id: `endpoint-${num}`,
      method: "GET",
      path: `/api/v1/resource-${num}`,
      baselineP95: 65,
      currentP95: 70,
      errorRate: 0,
      contractOk: true,
    });
    renderTargetsEditor();
    renderPreview();
  });

  async function copyWithFeedback(button, text) {
    try {
      await navigator.clipboard.writeText(text);
      const original = button.textContent;
      button.textContent = "Copied!";
      window.setTimeout(() => {
        button.textContent = original;
      }, 1800);
    } catch {
      // Ignore clipboard permission errors in restricted contexts
    }
  }

  els.copyOutputBtn.addEventListener("click", () => {
    const result = evaluate();
    let payload = buildMarkdown(result);
    if (state.activeTab === "config") payload = buildYamlConfig();
    if (state.activeTab === "workflow") payload = buildWorkflowYaml();
    copyWithFeedback(els.copyOutputBtn, payload);
  });

  els.copyNpxBtn.addEventListener("click", () => {
    const hint = els.copyNpxBtn.querySelector(".copy-hint");
    copyWithFeedback(hint, els.copyNpxBtn.dataset.copy || "npx perfgate init");
  });

  els.themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("perfgate-docs-theme", next);
    } catch {
      // Ignore storage errors
    }
  });

  try {
    const savedTheme = localStorage.getItem("perfgate-docs-theme");
    if (savedTheme === "light" || savedTheme === "dark") {
      document.documentElement.dataset.theme = savedTheme;
    }
  } catch {
    // Ignore storage errors
  }

  applyPreset("healthy");
})();
