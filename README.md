# PerfGate

**Zero-Docker CI latency & API contract regression gate** — TypeScript CLI, native `node20` GitHub Action with sticky PR diff comments, and an [interactive report playground](https://aedriansagap.github.io/perfgate).

[![CI](https://github.com/aedriansagap/perfgate/actions/workflows/ci.yml/badge.svg)](https://github.com/aedriansagap/perfgate/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-d4824a.svg)](LICENSE)

---

## Why PerfGate?

Most teams only discover a slow database query, missing JSON field, or bloated API payload *after* a PR hits production. Heavy load-testing frameworks require separate infrastructure and rarely speak pull requests.

**PerfGate** brings fast, deterministic performance & API contract guardrails directly into your GitHub pull requests:

- **Zero-Docker Native GitHub Action (`node20`)** — single pre-bundled script with sub-second startup, no container pull overhead.
- **Bounded-Concurrency HTTP Benchmarking** — excludes warmup requests, records sub-millisecond `performance.now()` durations, and computes `min`, `mean`, `p50`, `p95`, `p99`, `max`, `stdDev`, and `RPS`.
- **Declarative Contract Assertions** — verifies status codes, response headers (substring or `/regex/`), payload `maxBytes`, body substrings, and dot-path JSON rules (`required`, `types`, `equals`).
- **Noise-Floor Regression Gating (`minDeltaMs`)** — combines percentage regression limits (`maxRegressionPct` / `warnRegressionPct`) with a millisecond floor so a `2ms → 3ms (+50%)` jitter on a fast health check never causes flaky CI builds.
- **Sticky PR Comments, Step Summaries & JUnit XML** — updates a single comment in-place (`<!-- perfgate-report:<tag> -->`) instead of spamming every push.

---

## Example Pull Request Comment

```markdown
## PerfGate Report — FAIL (1 failed, 2 passed)

| Target | Status | p50 | p95 | Baseline p95 | p95 Delta | Error Rate | Contract |
| :--- | :---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `GET /api/health` | **PASS** | 8.4 ms | 12.1 ms | 11.6 ms | +0.5 ms (+4.3%) | 0.0% | OK |
| `GET /api/projects` | **FAIL** | 92.0 ms | 218.4 ms | 142.0 ms | +76.4 ms (+53.8%) | 0.0% | OK |
| `POST /api/search` | **PASS** | 41.2 ms | 68.5 ms | 70.1 ms | -1.6 ms (-2.3%) | 0.0% | OK |

### Gate Findings
- **`GET /api/projects`** (FAIL)
  - p95 218.4ms exceeds maxP95Ms (200ms)
  - p95 regressed +76.4ms (+53.8%), exceeding 20% budget
```

Try tweaking budgets and noise floors interactively in the **[Live Playground](https://aedriansagap.github.io/perfgate)**.

---

## Quickstart

### 1. Define `perfgate.yml`

```bash
npx perfgate init
```

```yaml
baseUrl: "${PERFGATE_BASE_URL:-http://127.0.0.1:8787}"

defaults:
  warmup: 2
  samples: 20
  concurrency: 4
  timeoutMs: 5000
  headers:
    Accept: "application/json"

budgets:
  maxP95Ms: 250
  maxErrorRatePct: 0
  maxRegressionPct: 20
  warnRegressionPct: 10
  minDeltaMs: 5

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
    budgets:
      maxP95Ms: 80
```

### 2. Capture a Baseline & Check Locally

```bash
# Start the included demo server in another terminal (optional)
node examples/dogfood-server.mjs

# Capture a baseline snapshot
npx perfgate baseline --config examples/perfgate.yml --out .perfgate/baseline.json

# Run a regression & contract gate check
npx perfgate check \
  --config examples/perfgate.yml \
  --baseline .perfgate/baseline.json \
  --markdown perfgate-report.md \
  --junit perfgate-junit.xml
```

### 3. Add to GitHub Actions

```yaml
name: PerfGate API Gate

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

      # Start your API or point base-url to a preview deployment
      - name: Run PerfGate
        uses: aedriansagap/perfgate@v1
        with:
          config: perfgate.yml
          baseline: .perfgate/baseline.json
          base-url: ${{ env.PREVIEW_URL }}
          fail-on: fail
          comment-on-pr: true
          write-summary: true
          junit-output: perfgate-junit.xml
```

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `perfgate init` | Scaffold a starter `perfgate.yml` file |
| `perfgate validate` | Validate YAML schema and `${ENV_VAR}` placeholders without sending HTTP traffic |
| `perfgate baseline` | Benchmark targets and save a versioned `schemaVersion: 1` JSON baseline |
| `perfgate check` | Execute benchmarks + contract checks, diff against baseline, emit terminal/JSON/Markdown/JUnit |
| `perfgate diff <base> <cur>` | Compare two saved PerfGate run JSON files offline |

---

## GitHub Action Inputs & Outputs

### Inputs

| Input | Default | Description |
| :--- | :--- | :--- |
| `config` | `perfgate.yml` | Path to PerfGate YAML configuration |
| `baseline` | `""` | Optional baseline JSON snapshot path |
| `base-url` | `""` | Optional `baseUrl` override (e.g., preview URL) |
| `fail-on` | `fail` | Exit non-zero on `fail`, `warn`, or `never` |
| `comment-on-pr` | `true` | Upsert a sticky Markdown comment on pull requests |
| `comment-tag` | `default` | Marker identifier when running multiple gates per PR |
| `write-summary` | `true` | Append Markdown report to `$GITHUB_STEP_SUMMARY` |
| `json-output` | `perfgate-report.json` | Destination for raw run JSON report |
| `junit-output` | `""` | Optional JUnit XML output path |
| `github-token` | `${{ github.token }}` | Token used for PR comments |

### Outputs

`status` (`pass` | `warn` | `fail`), `passed-targets`, `warned-targets`, `failed-targets`, `worst-p95-ms`, `report-path`.

---

## Architecture & Development

```text
src/
  config/       # Zod schema + ${ENV_VAR:-default} interpolation
  assertions/   # Status, header, byte-budget, and dot-path JSON contract rules
  runner/       # Warmup + bounded-concurrency async HTTP benchmark worker pool
  stats/        # Linear-interpolated percentiles & distribution statistics
  compare/      # Baseline diffing & noise-floor regression gate engine
  reporters/    # Terminal ANSI, sticky GitHub Markdown, JUnit XML, JSON
  cli/          # Commander CLI entrypoint
  action/       # Native node20 GitHub Action entrypoint (bundled -> dist/action/index.cjs)
docs/           # Interactive GitHub Pages playground & documentation
examples/       # Runnable demo server & CI self-dogfooding fixtures
```

### Local Verification

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npm run check:action-bundle
```

---

## License

MIT © [Aedrian Sagap](https://github.com/aedriansagap)
