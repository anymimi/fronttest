#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { planProject } from '../src/planner.mjs';
import { runUrlAudit } from '../src/urlRunner.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const INTEGRITY_SCRIPT = path.join(__dirname, 'check-test-integrity.mjs');
const DIAGNOSE_SCRIPT = path.join(__dirname, 'playwright-diagnose.mjs');
const REPORT_SCRIPT = path.join(__dirname, 'generate-acceptance-report.mjs');
const CLI_SCRIPT = path.resolve(__dirname, '..', 'bin', 'front-test.mjs');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'front-test-scripts-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeTestFile(rootDir, relPath, content) {
  const abs = path.join(rootDir, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
  return abs;
}

function runIntegrity(cwd, args = ['--all']) {
  return spawnSync(process.execPath, [INTEGRITY_SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function runDiagnose(args) {
  return spawnSync(process.execPath, [DIAGNOSE_SCRIPT, ...args], {
    encoding: 'utf8',
  });
}

describe('check-test-integrity.mjs', () => {
  it('passes on clean test and implementation files', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'packages/core/src/math.ts',
        'export const add = (a: number, b: number) => a + b;\n',
      );
      writeTestFile(
        dir,
        'packages/core/src/math.test.ts',
        [
          'import { describe, expect, it } from "vitest";',
          'import { add } from "./math";',
          'describe("add", () => {',
          '  it("adds two numbers", () => {',
          '    const result = add(1, 2);',
          '    expect(result).toBe(3);',
          '    expect(result > 0).toBe(true);',
          '  });',
          '});',
          '',
        ].join('\n'),
      );

      const res = runIntegrity(dir, ['--all']);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /\[PASS\]/);
    });
  });

  const hardBlockCases = [
    { label: 'test.skip', snippet: 'test.skip("skipped", () => { expect(a).toBe(b); });', rule: 'test.skip' },
    { label: 'it.skip', snippet: 'it.skip("skipped", () => { expect(a).toBe(b); });', rule: 'it.skip' },
    { label: 'describe.skip', snippet: 'describe.skip("suite", () => {});', rule: 'describe.skip' },
    { label: 'test.only', snippet: 'test.only("focused", () => { expect(a).toBe(b); });', rule: '.only' },
    { label: 'test.fixme', snippet: 'test.fixme("broken", () => { expect(a).toBe(b); });', rule: 'test.fixme' },
    { label: 'it.fixme', snippet: 'it.fixme("broken", () => { expect(a).toBe(b); });', rule: 'it.fixme' },
    { label: 'describe.fixme', snippet: 'describe.fixme("broken", () => {});', rule: 'describe.fixme' },
    { label: 'test.todo', snippet: 'test.todo("implement later");', rule: 'test.todo' },
    { label: 'it.todo', snippet: 'it.todo("implement later");', rule: 'it.todo' },
    { label: 'describe.todo', snippet: 'describe.todo("implement later");', rule: 'describe.todo' },
    { label: 'xit(', snippet: 'xit("disabled", () => { expect(a).toBe(b); });', rule: 'xit(' },
    { label: 'xtest(', snippet: 'xtest("disabled", () => { expect(a).toBe(b); });', rule: 'xtest(' },
    { label: 'xdescribe(', snippet: 'xdescribe("disabled", () => {});', rule: 'xdescribe(' },
    { label: 'fit(', snippet: 'fit("focused", () => { expect(a).toBe(b); });', rule: 'fit(' },
    { label: 'fdescribe(', snippet: 'fdescribe("focused", () => {});', rule: 'fdescribe(' },
    { label: 'empty sync it body', snippet: 'it("does nothing", () => {});', rule: 'empty-test-body' },
    { label: 'empty async test body', snippet: 'test("does nothing", async () => {  });', rule: 'empty-test-body' },
    {
      label: 'multiline empty test body',
      snippet: 'it("empty multiline", async () => {\n});',
      rule: 'empty-test-body',
    },
    { label: 'tautology true', snippet: 'expect(true).toBe(true);', rule: 'tautology-assertion' },
    { label: 'tautology false', snippet: 'expect(false).toBe(false);', rule: 'tautology-assertion' },
    { label: 'tautology 1 === 1', snippet: 'expect(1).toBe(1);', rule: 'tautology-assertion' },
    { label: 'eslint-disable', snippet: '// eslint-disable-next-line no-console', rule: 'eslint-disable' },
    { label: '@ts-ignore', snippet: '// @ts-ignore', rule: '@ts-ignore' },
    { label: '@ts-nocheck', snippet: '// @ts-nocheck', rule: '@ts-nocheck' },
  ];

  for (const tc of hardBlockCases) {
    it(`hard-blocks ${tc.label} in test files`, () => {
      withTempDir((dir) => {
        writeTestFile(dir, 'packages/core/src/sample.test.ts', `${tc.snippet}\n`);
        const res = runIntegrity(dir, ['--all']);
        assert.equal(res.status, 1, `Expected exit 1 for ${tc.label}, got ${res.status}`);
        assert.ok(
          res.stderr.includes(`[${tc.rule}]`),
          `Expected rule [${tc.rule}] in stderr, got:\n${res.stderr}`,
        );
      });
    });
  }

  it('does not block eslint-disable in non-test implementation files', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'packages/core/src/helper.ts',
        '// eslint-disable-next-line no-console\nexport const log = () => console.log("ok");\n',
      );
      const res = runIntegrity(dir, ['--all']);
      assert.equal(res.status, 0, res.stderr);
    });
  });

  it('emits RED WARNING (exit 0) for commented-out // expect( in test files', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'packages/core/src/warn.test.ts',
        [
          'it("checks behavior", () => {',
          '  // expect(result).toBe(42);',
          '  expect(actual).toBe(expected);',
          '});',
          '',
        ].join('\n'),
      );
      const res = runIntegrity(dir, ['--all']);
      assert.equal(res.status, 0, `Commented expect should warn, not fail: ${res.stderr}`);
      assert.match(res.stderr, /\[RED WARNING\]/);
      assert.match(res.stderr, /commented-expect/);
    });
  });

  it('flags co-modification of implementation and test files in git diff mode', () => {
    withTempDir((dir) => {
      execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir, stdio: 'ignore' });

      writeTestFile(dir, 'packages/core/src/app.ts', 'export const v = 1;\n');
      writeTestFile(dir, 'packages/core/src/app.test.ts', 'it("v", () => { expect(v).toBe(1); });\n');
      execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: dir, stdio: 'ignore' });

      writeTestFile(dir, 'packages/core/src/app.ts', 'export const v = 2;\n');
      writeTestFile(dir, 'packages/core/src/app.test.ts', 'it("v", () => { expect(v).toBe(2); });\n');
      execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });

      const res = runIntegrity(dir, ['--staged']);
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stderr, /\[RED WARNING\]/);
      assert.match(res.stderr, /packages\/core\/src\/app\.test\.ts/);
      assert.match(res.stderr, /packages\/core\/src\/app\.ts/);
    });
  });
});

describe('playwright-diagnose.mjs', () => {
  it('enforces hard max-steps cap and marks session UNVERIFIED without auto-retry', () => {
    const session = `test-steps-${process.pid}-${Date.now()}`;
    try {
      const resetRes = runDiagnose(['--session', session, '--reset']);
      assert.equal(resetRes.status, 0, resetRes.stderr);

      for (let step = 1; step <= 3; step += 1) {
        const res = runDiagnose([
          '--session',
          session,
          '--max-steps',
          '3',
          '--max-snapshots',
          '2',
          '--dry-run',
          '--',
          'open',
          'http://localhost:5173',
        ]);
        assert.equal(res.status, 0, res.stderr);
        const payload = JSON.parse(res.stdout);
        assert.equal(payload.status, 'OK');
        assert.equal(payload.steps, step);
        assert.equal(payload.remainingSteps, 3 - step);
      }

      // 4th step must exceed max-steps=3 and fail with exit code 2
      const overRes = runDiagnose([
        '--session',
        session,
        '--max-steps',
        '3',
        '--max-snapshots',
        '2',
        '--dry-run',
        '--',
        'click',
        '#submit',
      ]);
      assert.equal(overRes.status, 2);
      const report = JSON.parse(overRes.stderr);
      assert.equal(report.status, 'UNVERIFIED');
      assert.equal(report.label, '未驗證');
      assert.equal(report.action, 'STOP_DO_NOT_RETRY');
      assert.match(report.reason, /MAX_STEPS_EXCEEDED/);

      // Status must stay exhausted (exit 2)
      const statusRes = runDiagnose(['--session', session, '--status']);
      assert.equal(statusRes.status, 2);
      const statusPayload = JSON.parse(statusRes.stdout);
      assert.equal(statusPayload.exhausted, true);
      assert.equal(statusPayload.status, 'UNVERIFIED');
    } finally {
      runDiagnose(['--session', session, '--reset']);
    }
  });

  it('enforces hard max-snapshots cap (default 2) and blocks 3rd snapshot', () => {
    const session = `test-snapshots-${process.pid}-${Date.now()}`;
    try {
      runDiagnose(['--session', session, '--reset']);

      for (let snap = 1; snap <= 2; snap += 1) {
        const res = runDiagnose([
          '--session',
          session,
          '--dry-run',
          '--',
          'snapshot',
        ]);
        assert.equal(res.status, 0, res.stderr);
        const payload = JSON.parse(res.stdout);
        assert.equal(payload.snapshots, snap);
        assert.equal(payload.snapshotCounted, true);
        assert.equal(payload.maxSnapshots, 2);
        assert.equal(payload.maxSteps, 10);
      }

      // 3rd snapshot must exceed default max-snapshots=2
      const overSnap = runDiagnose([
        '--session',
        session,
        '--dry-run',
        '--',
        'screenshot',
      ]);
      assert.equal(overSnap.status, 2);
      const report = JSON.parse(overSnap.stderr);
      assert.equal(report.status, 'UNVERIFIED');
      assert.equal(report.action, 'STOP_DO_NOT_RETRY');
      assert.match(report.reason, /MAX_SNAPSHOTS_EXCEEDED/);

      // Subsequent non-snapshot call must remain blocked because session is exhausted
      const afterExhausted = runDiagnose([
        '--session',
        session,
        '--dry-run',
        '--',
        'open',
        'http://localhost:5173',
      ]);
      assert.equal(afterExhausted.status, 2);
    } finally {
      runDiagnose(['--session', session, '--reset']);
    }
  });
});

describe('generate-acceptance-report.mjs', () => {
  it('writes markdown report and appends to GITHUB_STEP_SUMMARY with coverage and e2e stats', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'packages/core/coverage/coverage-summary.json',
        JSON.stringify({
          total: {
            lines: { pct: 88.5 },
            statements: { pct: 87.2 },
            functions: { pct: 90.0 },
            branches: { pct: 81.4 },
          },
        }),
      );
      writeTestFile(
        dir,
        'test-results/e2e-results.json',
        JSON.stringify({
          stats: { expected: 4, unexpected: 0, flaky: 0, skipped: 0, duration: 12300 },
        }),
      );
      const summaryFile = path.join(dir, 'step-summary.md');

      const res = spawnSync(
        process.execPath,
        [
          REPORT_SCRIPT,
          '--no-exec',
          '--integrity',
          'success',
          '--unit',
          'success',
          '--db',
          'success',
          '--ui',
          'success',
        ],
        {
          cwd: dir,
          encoding: 'utf8',
          env: { ...process.env, GITHUB_STEP_SUMMARY: summaryFile },
        },
      );

      assert.equal(res.status, 0, res.stderr);
      const reportPath = path.join(dir, 'docs', 'reports', 'latest-acceptance-report.md');
      assert.ok(fs.existsSync(reportPath), 'Report file should be created');
      const reportContent = fs.readFileSync(reportPath, 'utf8');
      assert.match(reportContent, /packages\/core/);
      assert.match(reportContent, /88\.5%/);
      assert.match(reportContent, /4 passed, 0 failed/);
      assert.match(reportContent, /批次結束人工必簽清單/);

      assert.ok(fs.existsSync(summaryFile), 'GITHUB_STEP_SUMMARY should be written');
      const summaryContent = fs.readFileSync(summaryFile, 'utf8');
      assert.equal(summaryContent.trim(), reportContent.trim());
    });
  });
});

function runCli(args, cwd = process.cwd()) {
  return spawnSync(process.execPath, [CLI_SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

describe('bin/front-test.mjs', () => {
  it('prints bilingual usage help for --help', () => {
    const res = runCli(['--help']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /front-test <command>/);
    assert.match(res.stdout, /init <targetDir> \[--force\]/);
    assert.match(res.stdout, /check \[targetDir\]/);
    assert.match(res.stdout, /diagnose \[\.\.\.args\]/);
    assert.match(res.stdout, /report \[targetDir\]/);
    assert.match(res.stdout, /dashboard \[targetDir\]/);
  });

  it('init copies 5 template files with executable pre-commit hook and skips existing files without --force', () => {
    withTempDir((dir) => {
      const first = runCli(['init', dir]);
      assert.equal(first.status, 0, first.stderr);
      assert.match(first.stdout, /git config core\.hooksPath \.githooks/);
      assert.match(first.stdout, /front-test dashboard/);

      const expectedFiles = [
        'scripts/check-test-integrity.mjs',
        'scripts/playwright-diagnose.mjs',
        '.githooks/pre-commit',
        'docs/ACCEPTANCE_TEMPLATE.md',
        'e2e/fixtures.ts',
      ];

      for (const relPath of expectedFiles) {
        const fullPath = path.join(dir, relPath);
        assert.ok(fs.existsSync(fullPath), `Expected initialized file to exist: ${relPath}`);
      }

      const hookStat = fs.statSync(path.join(dir, '.githooks', 'pre-commit'));
      assert.notEqual(
        hookStat.mode & 0o111,
        0,
        '.githooks/pre-commit must have executable permission',
      );

      // Modify an existing file and verify second init without --force safely skips without overwriting
      const sentinel = '# Custom acceptance doc that must not be overwritten\n';
      const acceptancePath = path.join(dir, 'docs', 'ACCEPTANCE_TEMPLATE.md');
      fs.writeFileSync(acceptancePath, sentinel, 'utf8');

      const second = runCli(['init', dir]);
      assert.equal(second.status, 0, second.stderr);
      assert.equal(
        fs.readFileSync(acceptancePath, 'utf8'),
        sentinel,
        'Second init without --force must not overwrite existing files',
      );
      assert.match(second.stdout, /Skipped existing \(5\)/);
      assert.match(second.stdout, /ACCEPTANCE_TEMPLATE\.md/);
    });
  });

  it('check runs integrity guard against targetDir and reports pass/fail accurately', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'src/sample.test.ts',
        'import { expect, it } from "vitest";\nit("works", () => { expect(1 + 1).toBe(2); });\n',
      );

      const passRes = runCli(['check', dir]);
      assert.equal(passRes.status, 0, passRes.stderr);
      assert.match(passRes.stdout, /\[PASS\]/);

      writeTestFile(
        dir,
        'src/bad.test.ts',
        'test.skip("skipped", () => { expect(a).toBe(b); });\n',
      );

      const failRes = runCli(['check', dir]);
      assert.equal(failRes.status, 1, 'Expected check to fail on test.skip');
      assert.match(failRes.stderr, /\[test\.skip\]/);
    });
  });

  it('prints run, plan, and ui commands in --help', () => {
    const res = runCli(['--help']);
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /run <url-or-dir>/);
    assert.match(res.stdout, /plan \[targetDir\]/);
    assert.match(res.stdout, /ui \[targetDir\]/);
  });

  it('plan and run <dir> generate plan & spec files on a local project', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'package.json',
        JSON.stringify({
          name: 'demo-cli-app',
          dependencies: { react: '^19.0.0' },
          devDependencies: { vite: '^6.0.0' },
        }),
      );
      writeTestFile(
        dir,
        'src/App.tsx',
        '<Route path="/home" /><form><button data-testid="go-btn">Go</button></form>\n',
      );

      const planRes = runCli(['plan', dir]);
      assert.equal(planRes.status, 0, planRes.stderr);
      assert.match(planRes.stdout, /Vite \+ React/);
      assert.ok(fs.existsSync(path.join(dir, 'front-test-output', 'front-test.plan.md')));
      assert.ok(fs.existsSync(path.join(dir, 'front-test-output', 'front-test.generated.spec.ts')));

      const runRes = runCli(['run', dir]);
      assert.equal(runRes.status, 0, runRes.stderr);
      assert.match(runRes.stdout, /Project Run Summary/);
    });
  });
});

describe('src/planner.mjs (planProject)', () => {
  it('detects Vite + React framework, routes, forms, testIds, aria-labels, and APIs and writes plan + spec', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'package.json',
        JSON.stringify({
          name: 'sample-vite-react',
          scripts: { dev: 'vite', 'test:unit': 'vitest run' },
          dependencies: { react: '^19.0.0', 'react-router-dom': '^7.0.0' },
          devDependencies: { vite: '^6.0.0', vitest: '^3.0.0' },
        }),
      );
      writeTestFile(dir, 'pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
      writeTestFile(
        dir,
        'src/App.tsx',
        [
          'export function App() {',
          '  return (',
          '    <Routes>',
          '      <Route path="/" element={<Home />} />',
          '      <Route path="/login" element={<Login />} />',
          '      <Route path="/dashboard" element={<Dashboard />} />',
          '    </Routes>',
          '  );',
          '}',
        ].join('\n'),
      );
      writeTestFile(
        dir,
        'src/LoginForm.tsx',
        [
          'export function LoginForm() {',
          '  async function onSubmit() {',
          '    await fetch("/api/auth/login", { method: "POST" });',
          '  }',
          '  return (',
          '    <form onSubmit={onSubmit}>',
          '      <button type="submit" data-testid="login-submit" aria-label="Sign in">Sign in</button>',
          '    </form>',
          '  );',
          '}',
        ].join('\n'),
      );

      const plan = planProject(dir, { write: true });
      assert.equal(plan.framework, 'Vite + React');
      assert.equal(plan.packageManager, 'pnpm');
      assert.equal(plan.scripts.dev, 'dev');
      assert.equal(plan.scripts.test, 'test:unit');
      assert.ok(plan.routes.includes('/'));
      assert.ok(plan.routes.includes('/login'));
      assert.ok(plan.routes.includes('/dashboard'));
      assert.equal(plan.interactiveElements.forms, 1);
      assert.equal(plan.interactiveElements.buttons, 1);
      assert.ok(plan.interactiveElements.testIds.includes('login-submit'));
      assert.ok(plan.interactiveElements.ariaLabels.includes('Sign in'));
      assert.ok(plan.apiEndpoints.includes('/api/auth/login'));

      assert.ok(plan.files.planPath && fs.existsSync(plan.files.planPath));
      assert.ok(plan.files.specPath && fs.existsSync(plan.files.specPath));

      const md = fs.readFileSync(plan.files.planPath, 'utf8');
      assert.match(md, /Vite \+ React/);
      assert.match(md, /\/login/);
      assert.match(md, /login-submit/);
      assert.match(md, /\/api\/auth\/login/);

      const spec = fs.readFileSync(plan.files.specPath, 'utf8');
      assert.match(spec, /@playwright\/test/);
      assert.match(spec, /"\/login"/);
      assert.match(spec, /scrollWidth/);
    });
  });
});

describe('src/urlRunner.mjs (runUrlAudit)', () => {
  it('rejects non-http(s) URLs', async () => {
    await assert.rejects(
      () => runUrlAudit('ftp://example.com'),
      /Only http:\/\/ and https:\/\/ are allowed/,
    );
  });

  it('passes on a healthy local HTTP page and accurately fails on a page with console.error and horizontal overflow', async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Healthy</title></head><body><main><h1>All Good</h1><p>Clean responsive page.</p></main></body></html>',
        );
        return;
      }
      if (req.url === '/broken') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Broken</title></head><body><div style="width:2000px;height:40px;">Overflowing Element</div><script>console.error("Intentional test console error");</script></body></html>',
        );
        return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'front-test-url-audit-'));
    try {
      const okOut = path.join(tmpOut, 'ok-run');
      const okResult = await runUrlAudit(`${baseUrl}/ok`, { outDir: okOut, maxPages: 1 });
      assert.equal(okResult.ok, true, `Expected /ok to pass, got: ${JSON.stringify(okResult.pages)}`);
      assert.equal(okResult.summary.passedPages, 1);
      assert.equal(okResult.summary.failedPages, 0);
      assert.equal(okResult.summary.totalConsoleErrors, 0);
      assert.equal(okResult.summary.totalOverflowIssues, 0);
      assert.ok(okResult.screenshots.desktop && fs.existsSync(okResult.screenshots.desktop));
      assert.ok(okResult.screenshots.mobile && fs.existsSync(okResult.screenshots.mobile));
      assert.ok(fs.existsSync(okResult.reportPath));

      const brokenOut = path.join(tmpOut, 'broken-run');
      const brokenResult = await runUrlAudit(`${baseUrl}/broken`, { outDir: brokenOut, maxPages: 1 });
      assert.equal(brokenResult.ok, false, 'Expected /broken to fail');
      assert.equal(brokenResult.summary.failedPages, 1);
      assert.ok(
        brokenResult.summary.totalConsoleErrors >= 1,
        'Expected intentional console.error to be captured',
      );
      assert.ok(
        brokenResult.summary.totalOverflowIssues >= 1,
        'Expected 2000px horizontal overflow to be captured',
      );
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
