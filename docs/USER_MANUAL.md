[English](./USER_MANUAL.md) | [繁體中文](./USER_MANUAL.zh-TW.md)

# Front Test User Manual

**Front Test** is a standalone, **report-only**, low-token front-end testing tool. It audits any running website or local front-end project in **30 seconds** without ever creating, modifying, or deleting files in your project.

---

## 1. Installation & Requirements

### Requirements
- **Node.js**: `>= 20.0.0`
- **pnpm**: `>= 10.0.0`

### One-Time Setup

```bash
git clone <repo-url> front-test
cd front-test
pnpm install

# Optional: link `front-test` globally so you can invoke it from any directory
pnpm link --global
```

> If you skip global linking, run commands inside the Front Test repository with `pnpm front-test <command>` (for example, `pnpm front-test run http://localhost:3000`).

### Workspace & Report-Only Storage

Front Test is **strictly report-only**:
- It **never writes into your target project** — not reports, not plans, not screenshots, not config files.
- Every run (`run.json`, `report.json`, `report.md`, `report.html`, `report.junit.xml`, `report.sarif.json`, `screenshots/`, `plan.md`, `generated.spec.ts`, and optional `notes.md`) is stored under **`$FRONT_TEST_HOME`** (default: **`~/.front-test`**).
- If you pass `--out <dir>` to copy reports to another folder, Front Test explicitly refuses any destination inside the target project (`EINSIDETARGET`).
- Run lifecycle states are tracked in `run.json`: `queued → running → passed | failed | error | cancelled`.

---

## 2. 30-Second Quick Start

### Option A: Audit a Running Website

```bash
front-test run http://localhost:3000
```

Headless Chromium crawls same-origin pages (or URLs from `--sitemap` / `--urls`) and runs deterministic, 0-token checks:
- **Runtime & Network**: uncaught `pageerror`, `console.error`, HTTP `5xx`, `requestfailed`
- **Broken Links & Anchors**: HTTP `4xx`/`5xx` on navigations and sub-resources, broken same-origin `<a href>` links, missing `#fragment` anchor IDs (external links opt-in)
- **Layout & Media**: broken images (`naturalWidth === 0`), desktop (`1280×800`) and mobile (`390×844`) horizontal overflow, and full-page screenshots
- **Accessibility (WCAG)**: `@axe-core/playwright` violations filtered by `a11y.minImpact`
- **SEO & Document Structure**: `<title>`, meta description, `<html lang>`, single `<h1>`, canonical link, viewport meta
- **Security Headers & Mixed Content**: CSP, HSTS (on non-localhost HTTPS), `X-Content-Type-Options`, `Referrer-Policy`, frame protection, and mixed-content requests
- **Web Vitals & Performance**: LCP, CLS, TTFB, and total transfer bytes

### Option B: Scan a Local Project (0 Tokens, Read-Only)

```bash
# Static 0-token scan -> saves plan.md & generated.spec.ts into ~/.front-test/runs/<runId>/
front-test plan ./your-app

# Or run static planning + read-only test-integrity scan together
front-test run ./your-app
```

Your project directory stays 100% untouched (identical tree SHA-256 before and after). Copy `plan.md` or `generated.spec.ts` into your repository only if you choose to.

### Option C: Launch the Bilingual Web UI

```bash
front-test ui
```

Opens **`http://127.0.0.1:4180`** with a light-first `shadcn/ui` three-pane layout and Light / Dark / System theme toggle. It starts with a clean empty state (no preloaded fake runs), lets you paste any URL or local project path, inspect live SSE progress, compare runs, copy Markdown prompts, or open the Claude-style read-only AI assistant (`⌘J` / `Ctrl+J`).

---

## 3. CLI Command Reference

### Exit Codes

| Exit Code | Meaning |
|---:|---|
| `0` | Passed (no findings at or above the configured failure threshold) |
| `1` | Failed (one or more findings met or exceeded the threshold) |
| `2` | Error (invalid CLI usage, unreachable target, invalid config, or cancelled/runtime error) |

### Commands

| Command | Description | Key Options |
|---|---|---|
| `front-test run <url \| dir>` | Audit a running `http(s)://` URL or scan a local project directory (read-only). | `--config <file>`, `--sitemap <url\|file>`, `--urls <file>`, `--max-pages <n>`, `--timeout <ms>`, `--diff <baseRunId>`, `--fail-on <any\|new\|critical\|serious\|moderate\|minor\|none>`, `--step-summary`, `--out <dir>`, `--no-integrity`, `--lang <en\|zh-TW>`, `--json` |
| `front-test plan <dir>`<br>(alias `front-test scan <dir>`) | Static 0-token read-only project scanner. Detects framework, routes, forms, buttons, test selectors, and API endpoints; writes `plan.md` & `generated.spec.ts` to the Front Test workspace. | `--out <dir>`, `--lang <en\|zh-TW>`, `--json` |
| `front-test runs` | List stored runs (newest first) with status, type, duration, and severity breakdown. | `--limit <n>` (default `20`), `--status <status>`, `--type <url\|project>`, `--lang <en\|zh-TW>`, `--json` |
| `front-test show <runId>` | Display a stored run's metadata, summary, filtered issues, AI prompt bundle, and report paths. | `--issues`, `--severity <level>`, `--prompt <issueId\|all>`, `--limit <n>`, `--lang <en\|zh-TW>`, `--json`, `--no-color` |
| `front-test diff <baseRunId> <headRunId>` | Compare two runs by stable issue `fingerprint` and list **new**, **fixed**, and **persisting** issues. | `--lang <en\|zh-TW>`, `--json`, `--no-color` |
| `front-test clean` | Delete old runs from `$FRONT_TEST_HOME` / `~/.front-test`. Never deletes active `queued`/`running` runs unless `--all` is passed. | `--all`, `--older-than <days>`, `--keep <n>` (default keeps latest `50`), `--lang <en\|zh-TW>`, `--json`, `--no-color` |
| `front-test ui`<br>(alias `front-test dashboard`) | Start the local bilingual web UI (`127.0.0.1` loopback only). | `--port <n>` (default `4180` or `DASHBOARD_PORT`), `--lang <en\|zh-TW>` |
| `front-test chat [runId]` | Start an interactive REPL (`/run <id>`, `/runs`, `/usage`, `/clear`, `/help`, `/exit`) or single-turn query with the optional, strictly read-only BYOK AI assistant over your stored runs. Off by default; prints plain-text setup instructions when unconfigured. | `-m, --message <text>`, `--lang <en\|zh-TW>`, `--json`, `--no-color` |
| `front-test check [dir]` | Run the read-only test-integrity & personal-path leak scanner (`scripts/check-test-integrity.mjs`). Defaults to `--all`. | `--staged`, `--base <ref>`, `--lang <en\|zh-TW>` |
| `front-test diagnose -- --session <id> -- <args>` | Budget-capped browser diagnosis helper (`<= 10` steps, `<= 2` snapshots; stops and marks `UNVERIFIED` when capped). | `--session <id>`, `-- <playwright args>` |
| `front-test --help` | Print full CLI help in the active language. | `--lang <en\|zh-TW>` |

### Output Color Control
- Pass `--no-color` on any CLI command or set the standard `NO_COLOR` environment variable to disable ANSI color codes cleanly for CI logs and pipes.

### Language Selection (CLI & Reports)

Resolution priority:
1. `--lang en` or `--lang zh-TW` CLI flag
2. `FRONT_TEST_LANG` environment variable
3. Workspace preference saved in `~/.front-test/config.json` (`lang`)
4. System locale (`LC_ALL` / `LANG`), falling back to `en`

---

## 4. Configuration Reference (`front-test.config.json`)

Front Test works with zero configuration. When you want custom crawl limits, URL filters, thresholds, or ignore rules, place a `front-test.config.json` file in your project root or pass `--config <file>`. **Front Test only reads this file and never modifies or creates it.**

```json
{
  "maxPages": 10,
  "include": ["/**", "!/admin/**"],
  "exclude": ["/legacy/**", "/^\\/debug\\//i"],
  "viewports": [
    { "name": "desktop", "width": 1280, "height": 800 },
    { "name": "mobile", "width": 390, "height": 844 }
  ],
  "thresholds": {
    "severity": "serious",
    "categories": {
      "broken-link": true,
      "seo": true,
      "security": true,
      "performance": true,
      "a11y": true
    },
    "performance": {
      "lcpMs": { "moderate": 2500, "serious": 4000 },
      "cls": { "moderate": 0.1, "serious": 0.25 },
      "ttfbMs": { "moderate": 800, "serious": 1800 },
      "transferBytes": { "moderate": 1500000, "serious": 3000000 }
    }
  },
  "a11y": {
    "minImpact": "moderate"
  },
  "ignore": {
    "console": ["/ResizeObserver loop/i"],
    "issues": ["fp_example123456"]
  },
  "externalLinks": false,
  "auth": {
    "storageState": null,
    "headers": {}
  },
  "failOn": "any"
}
```

### Schema Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `maxPages` | integer `>= 1` | `10` | Maximum number of pages audited per URL run. |
| `include` | `string[]` | `[]` | URL globs (`*`, `**`, `?`) or `/regex/flags` patterns to include. Empty allows all discovered URLs. |
| `exclude` | `string[]` | `[]` | URL globs or `/regex/flags` patterns to skip. |
| `viewports` | `{ name, width, height }[]` | `desktop (1280×800)`, `mobile (390×844)` | Unique viewport names (`width`: 200–7680, `height`: 200–4320). |
| `thresholds.severity` | `'critical' \| 'serious' \| 'moderate' \| 'minor' \| 'none'` | `'serious'` | Minimum severity that causes exit code `1`. Set `'none'` for report-only non-blocking runs. |
| `thresholds.categories` | `Record<string, boolean>` | `{}` | Set any check category (e.g. `seo`, `security`, `performance`, `broken-link`, `a11y`) to `false` to disable it. |
| `thresholds.performance` | object | Web Vitals defaults | Optional `moderate` / `serious` thresholds for `lcpMs`, `cls`, `ttfbMs`, and `transferBytes`. |
| `a11y.minImpact` | `'critical' \| 'serious' \| 'moderate' \| 'minor'` | `'minor'` | Drops axe-core violations below this impact level. |
| `ignore.console` | `string[]` | `[]` | Regex allowlist for known benign `console.error` messages. |
| `ignore.issues` | `string[]` | `[]` | Stable issue `fingerprint` IDs to suppress from reports and gating. |
| `externalLinks` | `boolean` | `false` | When `true`, also verifies cross-origin `<a href>` links (same-origin links are always checked). |
| `auth.storageState` | `string \| null` | `null` | Optional path to a Playwright storage-state JSON file for authenticated pages (read-only). |
| `auth.headers` | `Record<string, string>` | `{}` | Extra HTTP headers sent on audit requests (redacted from AI prompts and evidence bundles). |
| `failOn` | `'any' \| 'new'` | `'any'` | `'any'` fails on all issues at or above `thresholds.severity`; `'new'` (with `--diff`) fails only on newly introduced regressions. |

> Unknown keys in `front-test.config.json` are rejected with a clear validation error (`ECONFIGINVALID`) so typos never silently pass.

---

## 5. Visual Interface Guide (`front-test ui`)

Run `front-test ui` (or `front-test ui --port 4200`) and open **`http://127.0.0.1:4180`**. The server binds strictly to `127.0.0.1` with loopback `Host`/`Origin` validation and serves artifacts exclusively from your Front Test workspace.

### Three-Pane Workspace, Theme & Launching Runs
- Built with **`shadcn/ui`** in a **light-first** white theme, featuring a collapsible left sidebar (navigation & run history), a central detail workspace, and an optional right-side **Ask AI** drawer.
- Switch between **Light / Dark / System** themes and **EN / 繁體中文** anytime from the shell controls.
- When no runs exist yet, the home view starts completely blank — **no preloaded mock runs or reference-app clutter**.
- Enter a live URL (`http://localhost:3000`) to run a full browser audit, or enter a local directory path (`./your-app`) for a read-only project scan.
- Active runs stream progress in real time via SSE (`queued → running → passed | failed | error | cancelled`).

### Run History & Cleanup
- The Run History list shows status badges, target, run type, duration, and severity counts (`critical` / `serious` / `moderate` / `minor`).
- Delete individual runs with one click, or open **Settings** to configure retention (`keep` count / `olderThanDays`) and clear history (`POST /api/runs/clean`).

### Run Detail View
- **Summary**: Pass/fail status, severity breakdown, per-page table, and one-click downloads for **`report.html`**, **`report.json`**, **`report.junit.xml`**, and **`report.sarif.json`**.
- **Issues & Copy as Prompt**: Filter by severity/category or search text. Every issue includes a **"Copy as Prompt"** button (zero API key required) that copies a size-capped, secret-redacted Markdown evidence bundle ready for pasting into Claude Code, Codex, Cursor, or any chat tool.
- **Run-to-Run Diff**: Select any earlier baseline run in the Diff selector to see **New**, **Fixed**, and **Persisting** issues computed by stable fingerprint.
- **Screenshots**: Side-by-side desktop (`1280×800`) and mobile (`390×844`) captures with a keyboard-navigable fullscreen lightbox.
- **Plan & Generated Spec** (for project scans): View and copy `plan.md` and `generated.spec.ts` directly from the UI (never written to your project).
- **Notes (Optional)**: Record optional reviewer notes — saved strictly inside `~/.front-test/runs/<runId>/notes.md`, never in your project.

### Claude-Style Optional Read-Only AI Test Assistant in the UI
- Access the assistant either in the dedicated **AI Assistant** full-page view or via the right-side **Ask AI** drawer (`⌘J` / `Ctrl+J`) while inspecting any run (clearly labeled *Optional · Read-Only · Analyzes reports only, never edits code*).
- Open the **BYOK Settings Modal** to choose a provider (**OpenAI**, **Anthropic**, **Google Gemini**, **OpenRouter**, **DeepSeek**, **Ollama**, **LM Studio**, or **OpenAI-compatible**), model, and optional base URL.
- **Memory-only API Key**: Non-secret preferences are saved to `~/.front-test/config.json` (`0600`), while the API key you enter is kept **only in process memory** for the current session and is **never written to disk**. Clearing the key or restarting the server removes it immediately.
- Responses render with **safe Markdown** and **clickable issue ID chips** (jumping straight to the matching finding), show **collapsible tool-call strips** for the read-only tools used (`list_runs`, `get_run_summary`, `list_issues`, `get_issue`, `get_plan`, `diff_runs`), start with the 0-token deterministic summary, and track token usage against your session cap.

### Theme & Language Switching
- Toggle **Light / Dark / System** theme and **EN / 繁體中文** language at any time. The UI auto-detects `navigator.language` on first visit and remembers your preferences.

---

## 6. CI Integration

Front Test writes CI-native reports into every run directory (`~/.front-test/runs/<runId>/`, or copied to a separate folder via `--out ./ci-reports`):
- **`report.junit.xml`**: Standard JUnit XML 1.0 compatible with GitHub Actions, GitLab CI, Jenkins, and CircleCI test viewers.
- **`report.sarif.json`**: SARIF 2.1.0 compatible with GitHub Code Scanning / Security tab.
- **`--step-summary`**: Appends a localized Markdown summary directly to `$GITHUB_STEP_SUMMARY` when running in GitHub Actions.
- **`--diff <baseRunId> --fail-on new`**: Gate pull requests only on newly introduced regressions while tracking existing findings.

### Example GitHub Actions Workflow

```yaml
name: Front Test Audit
on: [pull_request]

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 10
      - uses: actions/setup-node@v4
        with:
          node-version: 20

      # Start your app (example: http://localhost:3000) and run Front Test
      - name: Run Front Test URL audit
        env:
          FRONT_TEST_HOME: ${{ runner.temp }}/front-test-home
        run: |
          front-test run http://localhost:3000 \
            --config ./front-test.config.json \
            --max-pages 10 \
            --step-summary \
            --out ${{ runner.temp }}/front-test-artifacts

      - name: Upload reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: front-test-reports
          path: ${{ runner.temp }}/front-test-artifacts
```

---

## 7. Optional Manual Copy-Paste Templates

Because Front Test is strictly report-only, it does not provide an auto-installer (`init`) that modifies your repository. If you want to adopt its Playwright error-gate fixtures, Git `pre-commit` integrity hook, or optional human acceptance checklist, you can manually copy the standalone recipes documented in **[templates/README.md](../templates/README.md)**.

---

## 8. Frequently Asked Questions (FAQ)

**Q1: Does Front Test ever modify files inside my repository?**
No. All runs, reports, screenshots, generated plans, and reviewer notes are stored in `~/.front-test` (or `$FRONT_TEST_HOME`). Even `--out <dir>` refuses any path inside the target project directory.

**Q2: Where is my test history stored, and how do I delete it?**
By default in `~/.front-test/runs/` (override with `FRONT_TEST_HOME=/path/to/dir`). Run `front-test clean --keep 20`, `front-test clean --older-than 30`, or `front-test clean --all` anytime — or clear history from the **Settings** view in `front-test ui`.

**Q3: Do I need an LLM API key to use Front Test?**
No. All URL audits, project scans, diffs, CI reports, visual screenshots, and the **"Copy as Prompt"** button work at **0 tokens** with no API key. The AI assistant is completely optional and off by default.

**Q4: Is my LLM API key ever saved to disk or included in reports?**
Never. `config.json` stores only non-secret settings (`provider`, `model`, `baseUrl`, `enabled`). Your API key is read from `FRONT_TEST_LLM_API_KEY` or held strictly in server process memory during your UI session, and every error log or status display redacts keys (`sk-…abcd`).

**Q5: Can the AI assistant automatically fix bugs in my code?**
No, by design. Front Test is a **report-only** testing product. The assistant only has read-only tools over stored reports and can only provide text explanations, root-cause hypotheses citing issue IDs, and suggested fix snippets for you to review.

**Q6: What is `examples/reference-app/` in this repository?**
It is an internal self-verification target used solely by `pnpm verify` to test Front Test itself against real Unit, PostgreSQL RLS, Storybook A11y, and Playwright E2E pipelines. You never need it when testing your own websites or repositories.

**Q7: Why was my commit blocked by `front-test check` / `.githooks/pre-commit`?**
The integrity guard blocks newly added `test.skip`, `.only`, `test.fixme`, `test.todo`, empty tests, tautology assertions (`expect(true).toBe(true)`), `eslint-disable` / `@ts-ignore` suppressions in tests, and hardcoded local personal paths (`/Users/<username>/`, `/home/<username>/`, `C:\Users\<username>\`). Fix the flagged lines directly rather than bypassing with `--no-verify`.
