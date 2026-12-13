# Front Test

Universal **0-token frontend testing & visual acceptance toolkit** (`Vitest` + `PostgreSQL/Flyway RLS` + `Storybook 9` + `Playwright` + Local Acceptance Dashboard).

Eliminate AI browser-token waste and test-cheating across **any** frontend project with deterministic quality gates, budget-capped browser diagnosis, and a cross-project visual sign-off dashboard.

## 1-Minute Onboarding (Any Frontend Project)

```bash
# 1. Install toolkit dependencies once
pnpm install

# 2. Bootstrap anti-cheat scanner, budget-capped diagnosis, pre-commit hook,
#    Playwright error/A11y fixtures, and acceptance template into your app
pnpm front-test init /path/to/your-app

# 3. Enable pre-commit guard in your app
cd /path/to/your-app && git config core.hooksPath .githooks

# 4. Launch the unified visual acceptance dashboard targeting your app
cd /Users/richcat/project/front_test
pnpm front-test dashboard /path/to/your-app
```

Open **http://127.0.0.1:4180/** to inspect quality gates, dual-viewport screenshots, E2E videos, sign-off checklists, and OpenAPI specs.

## CLI & Standard Commands

| Command | Scope |
|---|---|
| `pnpm front-test --help` | Print full CLI usage and options |
| `pnpm front-test init <targetDir> [--force]` | Install anti-cheat scanner, browser diagnosis cap, `.githooks/pre-commit`, `e2e/fixtures.ts`, and `docs/ACCEPTANCE_TEMPLATE.md` into any project |
| `pnpm front-test check [targetDir]` | Run full anti-cheat integrity scan (`check-test-integrity.mjs --all`) on target project |
| `pnpm front-test diagnose -- --session <id> -- <args>` | Budget-capped browser diagnosis wrapper (≤10 steps, ≤2 snapshots; marks `UNVERIFIED` on limit) |
| `pnpm front-test report [targetDir]` | Generate structured Markdown acceptance report (`docs/reports/latest-acceptance-report.md`) |
| `pnpm front-test dashboard [targetDir]` | Start the local testing & acceptance dashboard at `http://127.0.0.1:4180` targeting `targetDir` |
| `pnpm verify` | Run full 0-token self-verification across toolkit scripts and built-in verification target (`integrity` + `typecheck` + `lint` + `build` + `test:unit` + `test:scripts` + `test:db` + `test:ui` + `test:e2e`) |
| `pnpm test:scripts` | Unit & regression tests for CLI (`bin/front-test.mjs`) and guardrail scripts (`scripts/*.mjs`) |
| `pnpm test:coverage` | Generate V8 coverage reports across tested packages |

## Repository Layout

### Toolkit Core (Universal)

- `bin/front-test.mjs`: Unified zero-dependency Node ESM CLI (`init`, `check`, `diagnose`, `report`, `dashboard`).
- `templates/`: Project-agnostic templates (`e2e-fixtures.ts`, `pre-commit`, `ACCEPTANCE_TEMPLATE.md`) copied by `front-test init`.
- `apps/dashboard/` (`@front-test/dashboard`): Cross-project visual testing & acceptance dashboard UI (`http://127.0.0.1:4180`).
- `scripts/`: Core automation scripts (`check-test-integrity.mjs`, `playwright-diagnose.mjs`, `generate-acceptance-report.mjs`, `test-scripts.mjs`).
- `docs/`: User manual, testing specification, benchmark analysis, and acceptance templates/reports.
- `.githooks/` & `.github/workflows/`: Local pre-commit and CI integrity gates.
- `AGENTS.md` & `.agents/skills/front-test-engineering/SKILL.md`: Cross-tool AI agent instructions and project skill.

### Built-in Verification Target (Reference App)

- `examples/reference-app/`: End-to-end reference target (`packages/{core,api,connector}`, `apps/{web,extension}`, `db/`, `e2e/`, `docker-compose.test.yml`) used solely by `pnpm verify` to validate Front Test itself against real Unit, PostgreSQL RLS, Storybook A11y, and Playwright E2E pipelines. **Not required or copied when adopting Front Test in your own projects.**

## Documentation

- **User Manual (用戶手冊)**: [docs/USER_MANUAL.md](./docs/USER_MANUAL.md)
- Cross-tool AI entry point: [AGENTS.md](./AGENTS.md)
- Full testing specification: [docs/TESTING_SPEC.md](./docs/TESTING_SPEC.md)
- GitHub benchmark & gap analysis: [docs/GITHUB_BENCHMARK.md](./docs/GITHUB_BENCHMARK.md)
- Project AI skill: [.agents/skills/front-test-engineering/SKILL.md](./.agents/skills/front-test-engineering/SKILL.md)
- Kickoff acceptance template: [docs/ACCEPTANCE_TEMPLATE.md](./docs/ACCEPTANCE_TEMPLATE.md)
