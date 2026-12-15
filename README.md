[English](./README.md) | [繁體中文](./README.zh-TW.md)

# Front Test

**Standalone, report-only, low-token front-end testing tool** — audit any running website or local front-end project in **30 seconds** with deterministic 0-token checks, persistent run history & diffs, CI-native reports, a bilingual visual UI, and an optional read-only AI assistant.

---

## Core Design Principles

- **Strictly Report-Only (Zero Project Writes)** — Front Test **never creates, modifies, or deletes files in your target project**. All run state, reports, screenshots, and generated test plans are stored in its own workspace (`~/.front-test` or `$FRONT_TEST_HOME`) and can be pruned anytime with `front-test clean`.
- **Deterministic & 0-Token by Default** — Every audit runs deterministically in real headless Chromium or via static AST/file scanning with **zero LLM tokens**. Fix ideas are text suggestions only; pass/fail verdicts are always reproducible.
- **Full Run State Management & Regression Diff** — Every run tracks lifecycle state (`queued → running → passed | failed | error | cancelled`), persists history, computes **Run-to-Run Diff** (`new` / `fixed` / `persisting` findings by stable fingerprint), and exports **HTML, Markdown, JSON, JUnit XML, and SARIF 2.1.0** reports.
- **Optional Read-Only AI Test Assistant (BYOK)** — Off by default. Connect OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, or local Ollama/LM Studio to ask questions about reports. API keys live **in memory only** (never written to disk), and the assistant has **read-only report tools only** — it never edits code. Need zero API setup? Use the built-in **Copy as Prompt** button on any issue.
- **Full Bilingual Support (EN / 繁體中文)** — Switch language anytime in the web UI top bar or pass `--lang en|zh-TW` on the CLI.

---

## 30-Second Quick Start

### 1. Audit Any Running Website (1 Command)

```bash
front-test run http://localhost:3000
# or from this repository without global linking:
pnpm front-test run http://localhost:3000
```

Launches headless Chromium and checks each crawled page (deterministic, 0 tokens):
- **Runtime & network errors**: uncaught `pageerror`, `console.error`, HTTP `5xx`, and `requestfailed`
- **Broken links & sub-resources**: HTTP `4xx`/`5xx` on navigations and sub-resources, same-origin `<a href>` targets, and missing `#anchor` IDs (external links opt-in)
- **Visual & responsive integrity**: broken images (`naturalWidth === 0`) and desktop (`1280×800`) / mobile (`390×844`) horizontal overflow, plus side-by-side screenshots
- **Accessibility (WCAG)**: `@axe-core/playwright` audit with configurable minimum impact
- **SEO & document metadata**: `<title>`, meta description, `<html lang>`, single `<h1>`, canonical URL, viewport meta
- **Security headers & mixed content**: CSP, HSTS (on HTTPS), `X-Content-Type-Options`, `Referrer-Policy`, frame protection, and mixed content
- **Web Vitals & performance budgets**: LCP, CLS, TTFB, and total page transfer size

### 2. Scan a Local Front-End Project (0 Tokens, Read-Only)

```bash
front-test plan ./your-app
```

Performs a strictly read-only static scan (never writes into `./your-app`) to detect framework, routes, forms, buttons, `data-testid` / `aria-label` selectors, and `/api/...` endpoints, saving `plan.md` and `generated.spec.ts` into `~/.front-test/runs/<runId>/` so you can inspect or manually copy what you want.

To also run the read-only test-integrity check alongside project planning:

```bash
front-test run ./your-app
```

### 3. Open the Bilingual Visual Interface

```bash
front-test ui
# or: pnpm front-test ui
```

Opens **`http://127.0.0.1:4180`** (bound to loopback only):
- **Light-first `shadcn/ui` three-pane workspace** — crisp white default with instant **Light / Dark / System** theme toggle, left run-history rail, focused main workspace, and clean empty state (zero preloaded mock data).
- **Run history & live progress** — watch SSE state transitions (`queued → running → passed | failed | error | cancelled`), delete individual runs, or clean history.
- **Run-to-Run Diff & CI downloads** — compare any two runs (`new` / `fixed` / `persisting`), view desktop vs. mobile screenshots side by side, and download `report.html`, `report.json`, `report.junit.xml`, or `report.sarif.json`.
- **Copy as Prompt (no API key required)** — one click on any finding copies a size-capped, secret-redacted Markdown evidence bundle ready to paste into your favorite AI IDE or chat tool.
- **Claude-style Optional Read-Only AI Assistant** — open the full-page view or toggle the right-side **Ask AI** drawer anytime with `⌘J` / `Ctrl+J`. Features safe Markdown rendering with clickable issue ID chips, collapsible tool-call strips, and a **BYOK settings modal** (API key stays in process memory only).
- **Instant EN / 繁體中文 toggle** — language switcher with automatic locale detection.

---

## Installation

**Requirements**: Node.js `>= 20.0.0`, pnpm `>= 10.0.0`.

```bash
git clone <repo-url> front-test
cd front-test
pnpm install

# Optional: link `front-test` globally so you can run it from any directory
pnpm link --global
```

> Without global linking, prefix commands with `pnpm` inside the repository root (for example, `pnpm front-test run http://localhost:3000`).

---

## CLI Quick Reference

All commands accept `--lang en|zh-TW`, `--json`, and `--no-color` (also respects the `NO_COLOR` environment variable). Exit codes follow the standard CI contract: **`0`** = passed, **`1`** = issues exceeded threshold, **`2`** = error / invalid usage.

| Command | Purpose |
|---|---|
| `front-test run <url \| dir>` | Audit a live URL (`http://` / `https://`) or run a read-only scan on a local project. Supports `--config`, `--sitemap`, `--urls`, `--max-pages`, `--timeout`, `--diff <baseRunId>`, `--fail-on <any\|new\|severity>`, `--step-summary`, `--out <dir>` (refused inside target project). |
| `front-test plan <dir>` (alias `scan`) | 0-token read-only static scan generating `plan.md` and `generated.spec.ts` in the Front Test workspace. |
| `front-test runs` | List run history, statuses, durations, and issue counts (`--limit`, `--status`, `--type`). |
| `front-test show <runId>` | Print a past run's summary, filtered issues (`--issues`, `--severity <level>`), AI prompt bundle (`--prompt <issueId\|all>`), and artifact locations. |
| `front-test diff <baseRunId> <headRunId>` | Compare two runs by stable issue fingerprint (`new` / `fixed` / `persisting`). |
| `front-test clean` | Prune stored runs in `$FRONT_TEST_HOME` / `~/.front-test` (`--all`, `--older-than <days>`, `--keep <n>`, default keeps latest 50). |
| `front-test ui` (alias `dashboard`) | Launch the bilingual local web UI at `http://127.0.0.1:4180` (`--port <n>`). |
| `front-test chat [runId]` | Optional read-only BYOK AI assistant over your stored reports (off by default; interactive REPL supports `/run <id>`, `/runs`, `/usage`, `/clear`, `/help`, `/exit`). |
| `front-test check [dir]` | Read-only test-integrity & personal-path leak scanner (`--staged`, `--base <ref>`, default `--all`). |
| `front-test diagnose -- --session <id> -- <args>` | Budget-capped browser diagnosis helper (`<= 10` steps, `<= 2` snapshots; marks `UNVERIFIED` on cap). |
| `front-test --help` | Print full CLI usage, flags, and examples. |

---

## Optional Read-Only AI Test Assistant

Front Test's core testing never requires an LLM. When you want interactive triage over completed reports, you can opt in with your own provider key:

```bash
export FRONT_TEST_LLM_PROVIDER=openai        # openai | anthropic | gemini | openrouter | deepseek | ollama | lmstudio | openai-compatible
export FRONT_TEST_LLM_API_KEY=sk-...         # omitted for local Ollama / LM Studio
export FRONT_TEST_LLM_MODEL=gpt-4o-mini      # optional; each provider has a sensible default
front-test chat <runId>
```

**Hard safety boundaries**:
- **Off by default**: no outbound AI network requests until you configure a provider.
- **Keys never touch disk**: `config.json` (`0600`) stores only non-secret preferences (`provider`, `model`, `baseUrl`, `enabled`); API keys come strictly from `FRONT_TEST_LLM_API_KEY` or in-memory UI session input and are always redacted (`sk-…abcd`).
- **Read-only tool registry**: the assistant can only call `list_runs`, `get_run_summary`, `list_issues`, `get_issue`, `get_plan`, and `diff_runs`. It cannot edit files, apply patches, run shell commands, drive a browser, or alter deterministic pass/fail verdicts.
- **Token-frugal**: shows the 0-token deterministic summary first, caps tool calls (≤ 6/turn) and session tokens (default 50,000), and never sends screenshots or raw DOM dumps.

---

## How Front Test Compares

We benchmarked Front Test against leading open-source auditors (Unlighthouse, Lighthouse CI, pa11y-ci, sitespeed.io, BackstopJS, linkinator/lychee), AI browser/test tools (Playwright Test Agents, Shortest, Stagehand, browser-use, Skyvern, TestSprite), and commercial QA platforms (QA Wolf, Bug0, Meticulous, Checkly).

See **[docs/COMPETITIVE_ANALYSIS.md](./docs/COMPETITIVE_ANALYSIS.md)** for the full comparison tables, GitHub traction data, and why Front Test deliberately stays **report-only and 0-token at its core** instead of running non-deterministic LLM tests or auto-patching code.

---

## Repository Layout

### Product Core
- `bin/front-test.mjs` — Unified zero-dependency Node ESM CLI.
- `src/` — Report-only engine (`engine.mjs`, `workspace.mjs`, `readonlyGuard.mjs`, `urlRunner.mjs`, `planner.mjs`, `config.mjs`, `discovery.mjs`, `diff.mjs`), pure deterministic checks (`src/checks/`), CI & prompt reporters (`src/reporters/`), optional read-only AI assistant (`src/assistant/`), and EN / 繁體中文 translations (`src/i18n/`).
- `apps/dashboard/` (`@front-test/dashboard`) — Local bilingual web UI (`127.0.0.1:4180`) with modular panel registry.
- `scripts/` — Read-only integrity guard (`check-test-integrity.mjs`), capped browser diagnosis helper (`playwright-diagnose.mjs`), and automated test suites (`test-scripts.mjs`, `test-checks.mjs`, `test-assistant.mjs`).
- `templates/` — Optional manual copy-paste recipes (`e2e-fixtures.ts`, `pre-commit`, `ACCEPTANCE_TEMPLATE.md`) — never auto-installed into your project.

### Built-in Self-Verification Target
- `examples/reference-app/` — End-to-end sample application used solely by `pnpm verify` to test Front Test itself against Unit, PostgreSQL RLS, Storybook A11y, and Playwright E2E gates. Never required when testing your own projects.

---

## Documentation

- **User Manual**: [English](./docs/USER_MANUAL.md) | [繁體中文](./docs/USER_MANUAL.zh-TW.md)
- **Competitive Analysis**: [docs/COMPETITIVE_ANALYSIS.md](./docs/COMPETITIVE_ANALYSIS.md)
- **Testing & Quality Specification**: [docs/TESTING_SPEC.md](./docs/TESTING_SPEC.md)
- **AI Agent Instructions**: [AGENTS.md](./AGENTS.md)
- **Project Engineering Skill**: [.agents/skills/front-test-engineering/SKILL.md](./.agents/skills/front-test-engineering/SKILL.md)
- **Manual Copy-Paste Templates**: [templates/README.md](./templates/README.md)
