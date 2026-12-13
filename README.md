# front-test

Monorepo skeleton and deterministic 0-token testing foundation (`Vitest` + `PostgreSQL/Flyway RLS` + `Storybook 9` + `Playwright`).

## Quick Start

```bash
pnpm install
pnpm verify
```

### Standard Test & Quality Commands

| Command | Scope |
|---|---|
| `pnpm verify` | One-command full verification gate (`check:integrity --all` + `typecheck` + `lint` + `build` + `test:unit` + `test:db` + `test:ui` + `test:e2e`) |
| `pnpm build` | Build all workspaces that define a `build` script |
| `pnpm test:unit` | Pure TS/React unit tests across workspaces (`@front-test/core`, `@front-test/api`, `@front-test/connector`, `@front-test/extension`) |
| `pnpm test:db` | Real PostgreSQL + Flyway RLS / CASL / free-tier quota integration tests |
| `pnpm test:ui` | Storybook 9 + Vitest Browser Mode + a11y + editor interaction `play` tests |
| `pnpm test:e2e` | Playwright core E2E flows with dual-viewport screenshots and video report |
| `pnpm typecheck` | TypeScript type checking across all workspaces |
| `pnpm lint` | ESLint checks across the repository |
| `pnpm check:integrity` | Guardrail check blocking unauthorized `skip`/`fixme` additions |
| `pnpm diagnose:browser` | Budget-capped browser diagnosis wrapper (≤10 steps, ≤2 snapshots; marks `UNVERIFIED` on limit) |
| `pnpm dashboard` | Start the local testing & acceptance dashboard UI at `http://127.0.0.1:4180` |

## Workspace Layout

- `packages/core` (`@front-test/core`): Zod/JSON schemas, strict HTML/CSS sanitizer, Extension DOM capture parser, scale-aware coordinate & undo/redo engine, and React 18 `PrototypeEditor` component.
- `packages/api` (`@front-test/api`): Cloud API, CASL abilities, tenant-scoped PostgreSQL pool, and free-tier rate/quota guards.
- `packages/connector` (`@front-test/connector`): Local connector providing ACP JSON-RPC Zod message contracts and safe real-Git CLI workspace operations.
- `apps/web` (`@front-test/web`): Cloud React 18 + Vite + Tailwind web application and Storybook 9 UI test suite.
- `apps/extension` (`@front-test/extension`): Chrome Extension MV3 minimal-permission capture shell and pure JS (`// @ts-check`) DOM-to-prototype capture module.
- `apps/dashboard` (`@front-test/dashboard`): Local testing & acceptance dashboard UI (`http://127.0.0.1:4180`).
- `db/`: Flyway PostgreSQL migrations and RLS policies.
- `e2e/`: Playwright end-to-end test configuration and core scenarios.
- `docs/batches/`: Per-batch acceptance criteria and sign-off records (e.g., `batch-02-acceptance.md`).

## Specifications & User Documentation

- **User Manual (用戶手冊)**: [docs/USER_MANUAL.md](./docs/USER_MANUAL.md)
- Cross-tool AI entry point: [AGENTS.md](./AGENTS.md)
- Full testing specification: [docs/TESTING_SPEC.md](./docs/TESTING_SPEC.md)
- GitHub benchmark & gap analysis: [docs/GITHUB_BENCHMARK.md](./docs/GITHUB_BENCHMARK.md)
- Project AI skill: [.agents/skills/front-test-engineering/SKILL.md](./.agents/skills/front-test-engineering/SKILL.md)
- Kickoff acceptance template: [docs/ACCEPTANCE_TEMPLATE.md](./docs/ACCEPTANCE_TEMPLATE.md)
