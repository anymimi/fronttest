# Competitive Analysis — Front Test

> Scope: comparable open-source and commercial front-end testing / auditing / AI-testing products, and what Front Test should (and should not) adopt.
> Front Test positioning: **report-only** (never modifies code), **deterministic & 0-token by default**, CLI + local web UI + run history, optional BYOK read-only chat assistant.
> GitHub numbers were pulled from the public GitHub REST API on **2026-12-14**; commercial details come from vendor sites and public reviews (see links). Numbers change quickly; treat them as orders of magnitude.

---

## 1. Traction snapshot (GitHub)

| Product | Repo | Stars | Forks | License | Last push |
|---|---|---:|---:|---|---|
| Playwright (incl. Test Agents) | [microsoft/playwright](https://github.com/microsoft/playwright) | 102.5k | 7.2k | Apache-2.0 | 2026-12 |
| Playwright MCP | [microsoft/playwright-mcp](https://github.com/microsoft/playwright-mcp) | 41.0k | 3.6k | Apache-2.0 | 2026-12 |
| browser-use | [browser-use/browser-use](https://github.com/browser-use/browser-use) | 123.4k | 13.8k | MIT | 2026-12 |
| Stagehand | [browserbase/stagehand](https://github.com/browserbase/stagehand) | 26.3k | 1.9k | MIT | 2026-12 |
| Skyvern | [Skyvern-AI/skyvern](https://github.com/Skyvern-AI/skyvern) | 23.7k | 2.3k | AGPL-3.0 | 2026-12 |
| Midscene (reference) | [web-infra-dev/midscene](https://github.com/web-infra-dev/midscene) | 15.9k | 1.3k | MIT | 2026-12 |
| Lighthouse (reference) | [GoogleChrome/lighthouse](https://github.com/GoogleChrome/lighthouse) | 31.4k | 9.8k | Apache-2.0 | 2026-12 |
| axe-core (reference) | [dequelabs/axe-core](https://github.com/dequelabs/axe-core) | 8.0k | 1.0k | MPL-2.0 | 2026-12 |
| BackstopJS | [garris/BackstopJS](https://github.com/garris/BackstopJS) | 7.2k | 618 | MIT | 2026-10 |
| Lighthouse CI | [GoogleChrome/lighthouse-ci](https://github.com/GoogleChrome/lighthouse-ci) | 7.2k | 736 | Apache-2.0 | 2026-12 |
| Shortest | [antiwork/shortest](https://github.com/antiwork/shortest) | 5.7k | 340 | MIT | 2026-11 |
| TestSprite CLI/MCP | [TestSprite/testsprite-cli](https://github.com/TestSprite/testsprite-cli) | 5.3k | 306 | — | 2026-12 |
| sitespeed.io | [sitespeedio/sitespeed.io](https://github.com/sitespeedio/sitespeed.io) | 5.1k | 631 | MIT | 2026-12 |
| Unlighthouse | [harlan-zw/unlighthouse](https://github.com/harlan-zw/unlighthouse) | 5.0k | 192 | MIT | 2026-12 |
| pa11y (engine) / pa11y-ci | [pa11y/pa11y](https://github.com/pa11y/pa11y) / [pa11y/pa11y-ci](https://github.com/pa11y/pa11y-ci) | 4.6k / 650 | 319 / 90 | LGPL-3.0 | 2026-12 |
| lychee (link checker) | [lycheeverse/lychee](https://github.com/lycheeverse/lychee) | 4.2k | 261 | Apache-2.0 | 2026-12 |
| QA Wolf CLI | [qawolf/cli](https://github.com/qawolf/cli) | 3.5k | 140 | — | 2026-12 |
| broken-link-checker | [stevenvachon/broken-link-checker](https://github.com/stevenvachon/broken-link-checker) | 2.1k | 310 | MIT | 2026-09 |
| Bug0 (OSS agent) | [bug0inc/qa-agent](https://github.com/bug0inc/qa-agent) | 1.4k | — | — | 2026 |
| linkinator | [JustinBeckwith/linkinator](https://github.com/JustinBeckwith/linkinator) | 1.3k | 114 | MIT | 2026-12 |
| Checkly CLI | [checkly/checkly-cli](https://github.com/checkly/checkly-cli) | 97 | 29 | Apache-2.0 | 2026-12 |
| Meticulous | closed source ([meticulous.ai](https://www.meticulous.ai/)) | — | — | — | — |
| Octomind | **shut down** (sunset May 2026; repos archived, e.g. [OctoMind-dev/octomind-mcp](https://github.com/OctoMind-dev/octomind-mcp)) | — | — | — | — |

**Takeaway:** the biggest star counts are general AI browser agents (browser-use, Stagehand, Skyvern) — not testing tools. Among *deterministic site auditors* (Unlighthouse, LHCI, BackstopJS, sitespeed.io, pa11y), 5–7k stars is the ceiling; they win on zero-config crawling, budgets/thresholds, and CI-native output. An AI-only SaaS (Octomind) shutting down in 2026 is a cautionary data point for token-heavy, cloud-only models.

---

## 2. Deterministic auditors (closest peers)

| Product | Positioning | Report-only? | LLM / tokens | Standout features | Output / CI |
|---|---|---|---|---|---|
| **Unlighthouse** ([docs](https://unlighthouse.dev/)) | Lighthouse for the *whole site* | ✅ report-only | None (0 token) | Auto URL discovery (sitemap, robots, links, framework routes); smart sampling of similar dynamic routes; parallel Chrome workers; live Vue dashboard | `unlighthouse-ci --budget N` (per-category budgets); reporters `json`, `jsonExpanded`, `csv`, `csvExpanded`, `lighthouseServer`; `--build-static` shareable HTML |
| **Lighthouse CI** ([repo](https://github.com/GoogleChrome/lighthouse-ci)) | Perf/a11y/SEO regression gate per PR | ✅ | None | `assert` presets + per-audit assertions; `budget.json` resource budgets; multiple runs & median; self-hosted LHCI server with history & build-to-build diff | Exit codes; GitHub status checks; `temporary-public-storage` or LHCI server upload |
| **pa11y-ci** ([repo](https://github.com/pa11y/pa11y-ci)) | Accessibility gate for URL lists | ✅ | None | `--sitemap` + `--sitemap-find/replace/exclude` (point prod sitemap at preview); per-URL `actions` (login, click); runners axe / HTML_CodeSniffer | `--threshold` (exit 2 when exceeded); `--json`; pluggable reporters |
| **sitespeed.io** ([site](https://www.sitespeed.io/)) | Full web-perf lab & monitoring | ✅ (advice only) | None | Real browsers incl. mobile; Core Web Vitals; video + visual metrics (Speed Index); HAR waterfall (auto-sanitized); "Coach" best-practice advice; Grafana/Graphite | Budget file → non-zero exit; **JUnit XML / TAP**; HTML report; time-series DB |
| **BackstopJS** ([repo](https://github.com/garris/BackstopJS)) | Visual regression (screenshot diff) | ✅ | None | `reference` → `test` → `approve` workflow; viewports; `hide/removeSelectors` to mask noise; `readySelector`; Puppeteer/Playwright engines; `--docker` for pixel-consistent rendering | HTML diff report (scrubber); JSON report; **JUnit XML**; exit 0/1 |
| **linkinator** ([repo](https://github.com/JustinBeckwith/linkinator)) / **lychee** ([repo](https://github.com/lycheeverse/lychee)) / broken-link-checker | Broken-link crawlers | ✅ | None | Recursive crawl; fragment/anchor checking; status-code mapping (`429`→skip, etc.); retry/backoff; skip/exclude regex; lychee: response cache, very fast | JSON/CSV (linkinator), JSON/Markdown (lychee, → `$GITHUB_STEP_SUMMARY`); official GitHub Actions with PR annotations |

---

## 3. AI-driven test generation / execution

| Product | Positioning | Report-only vs auto-fix | LLM usage & token cost | Standout features | Output / CI |
|---|---|---|---|---|---|
| **Playwright Test Agents** ([docs](https://playwright.dev/docs/test-agents)) | Official planner → generator → healer agents run inside your coding agent (Claude Code, Codex, VS Code, OpenCode) | **Healer auto-patches specs** (test code, not app code) | BYO agent/model; tokens only while authoring/healing; generated specs run at 0 token | Markdown test plan as human checkpoint; seed test for auth/state; `init-agents --loop=…` | Plain Playwright specs → all Playwright reporters (HTML, JSON, JUnit, GitHub) |
| **Playwright "Copy prompt"** (HTML report / UI mode, v1.51+) | Packages a failure for any LLM | ✅ report-only (user pastes into own LLM) | 0 token inside the tool | `error-context.md`: error + ARIA snapshot (YAML) + source snippet + instructions | Attachment in HTML report |
| **Shortest** ([repo](https://github.com/antiwork/shortest)) | Natural-language E2E (`shortest("login with …")`) on Playwright + Anthropic | Executes tests; no code fixes | Every run calls Claude (agent loop over page state); community estimates ≈ $0.03–$0.15/test, more on retries | Plain-English tests; GitHub 2FA/email helpers; caching of successful runs | CLI exit codes; CI-runnable but token cost per run |
| **Stagehand** ([repo](https://github.com/browserbase/stagehand)) | AI browser SDK: `act` / `extract` / `observe` / `agent` mixed with Playwright code | Automation SDK (not a test tool) | Per-call LLM; action caching (server-side on Browserbase) → cache hits cost 0 tokens | Hybrid deterministic + AI steps; schema-typed extraction (Zod/Pydantic); self-healing on DOM change | Library; you build reporting |
| **browser-use** ([repo](https://github.com/browser-use/browser-use)) | General autonomous browser agent | Agent (not a test tool) | Per-step LLM (DOM + optional screenshots); vendor benchmarks show ≈ $0.08–$2+ per task depending on model | Huge community; cloud browsers, proxies; many model backends | Library / cloud API |
| **Skyvern** ([repo](https://github.com/Skyvern-AI/skyvern)) | Vision-LLM workflow automation (RPA replacement) | Agent | Vision LLM per step (screenshots ⇒ ~1k+ image tokens/step) | Planner-actor-validator loop; no-code workflow builder; 2FA/TOTP vault; CAPTCHA/proxy handling; MCP | API / workflow runs; not a CI test reporter |
| **TestSprite** ([site](https://www.testsprite.com/), [CLI](https://github.com/TestSprite/testsprite-cli)) | "Autonomous testing" via MCP inside AI IDEs (Cursor, Claude Code, Windsurf) | **Auto-fix loop**: sends fix recommendations back to the IDE agent, which applies them | Cloud credits (Free 150/mo; paid tiers ~$19+/mo); generation + execution consume credits | Reads PRD/intent; generates & runs UI + API tests in cloud sandboxes; self-healing; Slack/Jira/Linear | Dashboard, GitHub Actions merge gate |
| **Octomind** | AI-discovered E2E exported as Playwright code | Auto-maintenance | Cloud | Playwright code export (no lock-in) | **Discontinued (2026)** — users told to export Playwright code |

---

## 4. Commercial QA platforms / services

| Product | Positioning | Report-only vs auto-fix | LLM usage & cost model | Standout features | Output / CI |
|---|---|---|---|---|---|
| **QA Wolf** ([site](https://www.qawolf.com/)) | Managed "coverage as a service" + self-serve platform | Vendor maintains tests; app code untouched | AI included (no per-token billing); self-serve from ~$50/mo credits, managed = custom quote | 80% E2E coverage & zero-flake guarantees (managed); human triage of every failure; tests are real Playwright/Appium code you own | PR gating, CLI ([qawolf/cli](https://github.com/qawolf/cli)) |
| **Bug0** ([site](https://bug0.com/)) | AI-native managed QA, "forward-deployed AI QA engineer" | Self-healing tests; humans verify failures | Flat fee (~$2,500/mo, up to ~500 flows), AI cost bundled | Needs only a staging URL (no repo access); human-in-the-loop verification; video + repro steps per bug | GitHub Actions PR gating, Slack |
| **Meticulous** ([site](https://www.meticulous.ai/)) | Zero-authored-test visual regression from recorded sessions | ✅ report-only (diffs for human approval) | AI to curate sessions; no per-run user tokens | Record real sessions (script tag); replay base vs head with **mocked network**, frozen time/randomness, deterministic Chromium scheduling ⇒ near-zero flake | PR comment with visual diffs; accept/reject |
| **Checkly** ([site](https://www.checklyhq.com/)) | Monitoring-as-code: Playwright checks run in CI and on a schedule from global locations | Report + **AI RCA** (Rocky AI) with *suggested* fix text | Rocky AI bundled in plans; triggered on new error groups | Playwright traces, console, network, OTel traces; error grouping/dedup; `checkly rca` CLI for coding agents | CLI deploy/test, Terraform/Pulumi, alert channels |

---

## 5. Where Front Test stands

| Capability | Front Test today | Best-in-class peer |
|---|---|---|
| Runtime errors (pageerror, console.error, 5xx, requestfailed) | ✅ | Checkly (traces), Playwright fixtures |
| Broken images / horizontal overflow desktop+mobile | ✅ (rare among peers) | — |
| axe a11y | ✅ (fail-on-a11y flag) | pa11y-ci (threshold, runners) |
| Static 0-token test plan + Playwright spec from source | ✅ (unique among deterministic tools) | Playwright Planner (LLM) |
| Local web UI + run history | ✅ | Unlighthouse UI, LHCI server |
| URL discovery | Same-origin link crawl, `--max-pages` (default 3) | Unlighthouse / pa11y-ci (sitemap, route files, sampling) |
| Broken links (4xx), anchors | ❌ (only 5xx / failed requests) | linkinator, lychee |
| Thresholds / budgets / ignore rules / config file | ❌ | LHCI assert, pa11y-ci threshold, Unlighthouse budget |
| CI formats (JUnit, Markdown summary, SARIF) | JSON only | sitespeed.io & BackstopJS (JUnit), lychee (Markdown) |
| Run-to-run regression (new / fixed / persisting) | ❌ (history exists, no diff) | LHCI server, Meticulous, BackstopJS |
| Visual baseline diff | ❌ (screenshots only) | BackstopJS, Meticulous |
| Perf / Web Vitals / SEO meta | ❌ | Lighthouse family, sitespeed.io |
| Auth / pre-run actions | ❌ | pa11y actions, BackstopJS scripts, Playwright seed test |
| LLM assistant | In progress (BYOK, read-only) | Checkly Rocky AI (RCA), Playwright Copy prompt |

---

## 6. Recommendations

### P0 — add now (deterministic, 0-token, report-only)
1. **CI-native outputs + exit-code contract** — JUnit XML, Markdown summary (auto-append to `$GITHUB_STEP_SUMMARY`), optional SARIF; exit `0` pass / `1` findings over threshold / `2` tool error. *(sitespeed.io, BackstopJS, pa11y-ci, lychee)*
2. **Config file with thresholds & ignore rules** — per-check thresholds, axe minimum impact (`serious`/`critical`), console-error allowlist regex, URL include/exclude. *(LHCI assert, pa11y-ci threshold, Unlighthouse budget)*
3. **Better URL discovery** — `--sitemap` (+ find/replace for preview hosts), `--urls file`, include/exclude globs, and feed routes found by `plan` into `run`; raise/explain the default page cap. *(Unlighthouse, pa11y-ci)*
4. **Broken-link & 4xx checks** — flag 4xx on navigations and sub-resources (JS/CSS/img/font), check same-origin `<a href>` targets and `#fragment` anchors; external links opt-in with retry/429 handling. *(linkinator, lychee)*
5. **Run-to-run diff** — stable finding fingerprints; report *new / fixed / persisting* vs previous run or a saved baseline; optional "fail only on new". *(LHCI server, Meticulous, BackstopJS approve)*
6. **"Copy as prompt" / evidence bundle** — deterministic, size-capped Markdown per finding (URL, check, evidence, selector, viewport, screenshot path); works without the assistant and is the same payload the assistant's tools return. *(Playwright Copy prompt)*

### P1 — next
- **Auth / pre-run setup**: `--storage-state`, extra headers/cookies, optional seed script (pa11y actions, Playwright seed test).
- **Visual baseline diff** with approve flow, masks for dynamic regions, pinned Docker image for pixel consistency (BackstopJS).
- **Lightweight perf & SEO**: Web Vitals via PerformanceObserver (LCP/CLS/INP proxy), page weight & request count budgets; meta checks (title, description, canonical, `lang`, viewport, single `h1`, accidental `noindex`, duplicate titles). Optional `--lighthouse` integration rather than re-implementing.
- **Security hygiene**: mixed content, missing HTTPS/HSTS/CSP headers (report-only).
- **Static HTML report export** (shareable artifact like Unlighthouse `--build-static`) and **GitHub Action** wrapper with PR comment.
- **Flake handling**: one automatic retry per page, mark as `flaky` instead of pass/fail.
- **HAR / Playwright trace per failing page** (sanitized).
- **Read-only MCP server** exposing the same report tools as the chat assistant so users' IDE agents can consume results (TestSprite/Checkly pattern, without the fix loop).

### Won't do
| Item | Reason |
|---|---|
| Auto-fix / self-heal app or test code (TestSprite fix loop, built-in Healer, applying Rocky-style fixes) | Violates report-only principle; users can still opt into Playwright agents via `plan --agents` in their own tool |
| LLM-driven test execution in CI (Shortest, Stagehand, browser-use, Skyvern) | Non-deterministic, recurring token cost ($0.03–$2+ per test/task), hides real DOM/ARIA defects |
| Managed QA / human triage service (QA Wolf, Bug0) | Business model, not a tool feature |
| Session recording SDK + network-mocked replay (Meticulous) | Requires instrumenting the user's app and a hosted backend; out of scope for a local CLI |
| Cloud execution, hosted dashboards, global scheduled monitoring (Checkly) | Local/OSS positioning; users can cron the CLI |
| CAPTCHA solving, anti-bot evasion, proxy networks (Skyvern, browser-use cloud) | Ethically and legally out of scope for a testing tool |
| Full perf lab (video, visual metrics, Grafana) | sitespeed.io / LHCI already excel; integrate, don't duplicate |

---

## 7. Chat assistant scope (based on competitor patterns)

Competitor patterns: **Checkly Rocky AI** explains failures from captured artifacts (root cause, user impact, *suggested* fix text, error grouping); **Playwright Copy prompt** packages context and lets the user's own LLM do the work; **TestSprite** closes the loop by having the IDE agent *apply* fixes (the part Front Test must not copy).

**Should**
- Answer questions over existing runs and history via read-only tools (`list_runs`, `get_run_summary`, `get_findings(filter)`, `get_finding(id)`, `diff_runs(a,b)`).
- Explain findings in plain language (e.g. what an axe rule means, why overflow happens), group duplicates across pages, and prioritize by severity × pages affected.
- Offer root-cause *hypotheses* that cite finding IDs / URLs / log lines; say "not enough evidence" otherwise.
- Provide fix *suggestions* as text/snippets clearly labelled as suggestions; draft issue/PR descriptions for the user to copy.
- Be token-frugal: deterministic summary first (0 token), compact tool payloads (P0 #6 bundle), no screenshots/DOM unless the user asks, show per-answer token estimate, session cap.

**Should not**
- Write files, apply patches, open PRs, or run commands — strictly read-only.
- Start runs, drive a browser, or crawl sites (at most, suggest the exact `front-test` command).
- Change verdicts: pass/fail stays purely deterministic; the LLM never suppresses or invents findings.
- Send secrets: redact cookies, auth headers, tokens and storage state before any provider call; never persist the BYOK key in reports, logs or history.
- Call any network endpoint other than the user-configured LLM provider.
