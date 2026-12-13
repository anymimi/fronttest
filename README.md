# Front Test

**0-token autonomous frontend testing & visual verification toolkit** — test any running website or local frontend project in **30 seconds**, with zero manual test-writing, zero mandatory human kickoff gates, and built-in anti-cheating guardrails.

---

## 30-Second Quick Start (Test Your Product Right Now)

Choose any of the 3 zero-friction ways to test your frontend product immediately — **no manual acceptance docs or human sign-off required**:

### 1. Test Any Running Website (1 Command)

```bash
front-test run http://localhost:3000
# or from this repo:
pnpm front-test run http://localhost:3000
```

Automatically crawls and audits your live app in real Chromium for:
- Uncaught JS exceptions (`pageerror`) & `console.error`
- HTTP `5xx` server errors & failed network requests
- Broken images (`naturalWidth === 0`)
- Desktop (`1280×800`) & mobile (`390×844`) horizontal overflow
- WCAG accessibility (`@axe-core/playwright`) violations
- Side-by-side desktop & mobile screenshots

### 2. Test Any Local Frontend Project (Zero Manual Acceptance Writing)

```bash
# 1. Auto-detect framework, routes, forms & APIs (0 tokens) and generate test plan + Playwright spec
front-test plan ./your-app

# Optional: also wire up Playwright official AI Test Agents (Planner / Generator / Healer)
front-test plan ./your-app --agents=claude   # supports: claude | codex | vscode

# 2. Run autonomous tests directly
front-test run ./your-app
```

`front-test plan ./your-app` performs static analysis (0 AI tokens) and generates:
- `front-test.plan.md` — structured auto-detected test plan (no manual kickoff writing needed)
- `front-test.generated.spec.ts` — ready-to-run Playwright E2E spec with error, overflow, and A11y checks

### 3. Visual Zero-CLI Interface

```bash
front-test ui
# or: pnpm front-test ui
```

Opens **http://127.0.0.1:4180/** — paste any URL or local project path and click once to run automated audits, generate test cases, inspect desktop vs. mobile screenshots side by side, and view E2E videos.

---

## Installation

```bash
# Clone & install dependencies once
git clone <repo-url> front-test
cd front-test
pnpm install

# Optional: link `front-test` globally so you can run it from any directory
pnpm link --global
```

> Without global linking, simply prefix commands with `pnpm` inside `<repo-root>` (e.g. `pnpm front-test run http://localhost:3000`).

---

## CLI Reference

| Command | Description |
|---|---|
| `front-test run <url \| targetDir>` | Audit any live URL (`http://` / `https://`) or run autonomous tests against a local project |
| `front-test plan [targetDir] [--agents=claude\|codex\|vscode]` | 0-token static project scanner — generates `front-test.plan.md` and `front-test.generated.spec.ts` (optionally initializes Playwright AI Test Agents) |
| `front-test ui [targetDir]` / `front-test dashboard [targetDir]` | Launch the visual testing dashboard at `http://127.0.0.1:4180` |
| `front-test init <targetDir> [--force]` | Install anti-cheat scanner, browser diagnosis budget cap, `.githooks/pre-commit`, Playwright `e2e/fixtures.ts`, and optional acceptance template into a project |
| `front-test check [targetDir]` | Run full anti-cheat & personal-path leak guard (`scripts/check-test-integrity.mjs --all`) |
| `front-test diagnose -- --session <id> -- <args>` | Budget-capped browser diagnosis wrapper (≤10 steps, ≤2 snapshots; marks `UNVERIFIED` on limit) |
| `front-test report [targetDir]` | Generate structured Markdown report (`docs/reports/latest-acceptance-report.md`) |
| `front-test --help` | Print full CLI usage and options |

### Optional: Add Permanent Guardrails to Your Repo

```bash
front-test init ./your-app
cd ./your-app && git config core.hooksPath .githooks
```

This adds pre-commit & CI protection against test-cheating (`test.skip`, `.only`, `fixme`, `todo`, empty tests, tautology assertions, `eslint-disable`/`@ts-ignore` in tests) and hardcoded local personal paths (`/Users/<username>/`, `/home/<username>/`, `C:\Users\<username>\`).

### Repository Self-Verification

```bash
pnpm verify          # Full 0-token verification (integrity + typecheck + lint + build + unit + scripts + db + ui + e2e)
pnpm test:scripts    # Unit & regression tests for CLI and guardrail scripts
pnpm test:coverage   # Generate V8 coverage reports across tested packages
```

---

## Fully Autonomous by Default (Human Review Optional)

Front Test runs **100% autonomously by default**:
- **No mandatory human kickoff step**: `front-test plan` and `front-test run` automatically discover routes, forms, and APIs and execute checks end-to-end.
- **Human inspection & batch sign-off are strictly optional**: Open `front-test ui` whenever you want to inspect screenshots, videos, or export a sign-off record.

---

## Repository Layout

### Toolkit Core (Universal)

- `bin/front-test.mjs`: Unified zero-dependency Node ESM CLI (`run`, `plan`, `ui`, `dashboard`, `init`, `check`, `diagnose`, `report`).
- `src/`: Autonomous static planner, live URL auditor, and runner modules.
- `apps/dashboard/` (`@front-test/dashboard`): Zero-CLI visual testing dashboard (`http://127.0.0.1:4180`).
- `scripts/`: Core automation guards (`check-test-integrity.mjs`, `playwright-diagnose.mjs`, `generate-acceptance-report.mjs`, `test-scripts.mjs`).
- `templates/`: Project-agnostic templates (`e2e-fixtures.ts`, `pre-commit`, `ACCEPTANCE_TEMPLATE.md`) copied by `front-test init`.
- `docs/`: User manual, testing specification, benchmark analysis, and optional acceptance templates.
- `.githooks/` & `.github/workflows/`: Local pre-commit and CI integrity gates.
- `AGENTS.md` & `.agents/skills/front-test-engineering/SKILL.md`: Cross-tool AI agent instructions and project skill.

### Built-in Verification Target (Reference App)

- `examples/reference-app/`: End-to-end reference target (`packages/{core,api,connector}`, `apps/{web,extension}`, `db/`, `e2e/`, `docker-compose.test.yml`) used solely by `pnpm verify` to validate Front Test itself against real Unit, PostgreSQL RLS, Storybook A11y, and Playwright E2E pipelines. **Not required or copied when using Front Test on your own projects.**

---

## Documentation

- **User Manual (用戶手冊)**: [docs/USER_MANUAL.md](./docs/USER_MANUAL.md)
- **Full Testing Specification**: [docs/TESTING_SPEC.md](./docs/TESTING_SPEC.md)
- **Cross-tool AI Entry Point**: [AGENTS.md](./AGENTS.md)
- **Project AI Skill**: [.agents/skills/front-test-engineering/SKILL.md](./.agents/skills/front-test-engineering/SKILL.md)
- **GitHub Benchmark & Gap Analysis**: [docs/GITHUB_BENCHMARK.md](./docs/GITHUB_BENCHMARK.md)
- **Optional Acceptance Template**: [docs/ACCEPTANCE_TEMPLATE.md](./docs/ACCEPTANCE_TEMPLATE.md)
