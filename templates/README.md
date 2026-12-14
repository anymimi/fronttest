# Front Test Templates (Manual Copy-Paste Recipes)

> **Front Test is report-only.** It never writes, installs, or modifies files in your project.

The files in this directory are optional, standalone recipes that you may **manually copy** into your own repository if you want to adopt these conventions:

- [`e2e-fixtures.ts`](./e2e-fixtures.ts) — Playwright test fixtures that fail tests on uncaught `pageerror`, `console.error`, HTTP `>= 500`, and `requestfailed`, plus an optional `@axe-core/playwright` helper.
- [`pre-commit`](./pre-commit) — Example Git `pre-commit` hook that runs the read-only test-integrity check on staged changes.
- [`ACCEPTANCE_TEMPLATE.md`](./ACCEPTANCE_TEMPLATE.md) — Optional acceptance checklist template for human review.

Front Test itself does not require any of these files to be present in your project. You can run `front-test run <url|dir>`, `front-test plan <dir>`, or `front-test check [dir]` without copying anything into your repository.
