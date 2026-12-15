#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { startProjectScan, startUrlAudit } from '../src/engine.mjs';
import { createT, detectLang, flattenKeys, loadDictionary } from '../src/i18n/index.mjs';
import { SEVERITIES } from '../src/issues.mjs';
import { planProject } from '../src/planner.mjs';
import { assertInsideHome, assertOutsideTarget, resolveExportDir } from '../src/readonlyGuard.mjs';
import { runUrlAudit } from '../src/urlRunner.mjs';
import {
  cleanRuns,
  createRun,
  deleteRun,
  getHome,
  getRun,
  listRuns,
  readConfig,
  resolveArtifact,
  runDir,
  transitionRun,
  updateRun,
  writeArtifact,
  writeConfig,
} from '../src/workspace.mjs';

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

  it('allows Playwright conditional runtime test.skip(condition, reason) while blocking unconditional skips', () => {
    withTempDir((dir) => {
      writeTestFile(
        dir,
        'e2e/real-db.spec.ts',
        [
          'import { test, expect } from "@playwright/test";',
          'test.skip(!process.env.TEST_DATABASE_URL, "requires isolated DB");',
          'test.skip(process.env.REAL_DB_E2E !== "1", "opt-in only");',
          'test("works", async () => { expect(1 + 1).toBe(2); });',
          '',
        ].join('\n'),
      );
      const passRes = runIntegrity(dir, ['--all']);
      assert.equal(passRes.status, 0, passRes.stderr || passRes.stdout);

      writeTestFile(
        dir,
        'e2e/always-true-skip.spec.ts',
        'test.skip(true, "unconditionally disabled");\n',
      );
      const failRes = runIntegrity(dir, ['--all']);
      assert.equal(failRes.status, 1);
      assert.match(failRes.stderr, /\[test\.skip\]/);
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

async function withTempHome(fn) {
  const prev = process.env.FRONT_TEST_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'front-test-home-'));
  process.env.FRONT_TEST_HOME = home;
  try {
    return await fn(home);
  } finally {
    if (prev === undefined) delete process.env.FRONT_TEST_HOME;
    else process.env.FRONT_TEST_HOME = prev;
    fs.rmSync(home, { recursive: true, force: true });
  }
}

function snapshotDir(rootDir) {
  const entries = [];
  function walk(dir) {
    const list = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of list) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(rootDir, abs).split(path.sep).join('/');
      if (entry.isDirectory()) {
        entries.push({ rel, kind: 'dir' });
        walk(abs);
      } else if (entry.isSymbolicLink()) {
        entries.push({ rel, kind: 'symlink', target: fs.readlinkSync(abs) });
      } else if (entry.isFile()) {
        const hash = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
        entries.push({ rel, kind: 'file', hash });
      }
    }
  }
  walk(rootDir);
  return entries;
}

function createSampleReactProject(dir, { withViolation = false } = {}) {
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
  writeTestFile(
    dir,
    'src/clean.test.ts',
    'import { expect, it } from "vitest";\nit("adds", () => { expect(1 + 2).toBe(3); });\n',
  );
  if (withViolation) {
    writeTestFile(
      dir,
      'src/bad.test.ts',
      'test.skip("disabled", () => { expect(1).toBe(2); });\n',
    );
  }
}

function runCli(args, { cwd = process.cwd(), home, env = {} } = {}) {
  const mergedEnv = { ...process.env, ...env };
  if (home) mergedEnv.FRONT_TEST_HOME = home;
  return spawnSync(process.execPath, [CLI_SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: mergedEnv,
  });
}

function runCliAsync(args, { cwd = process.cwd(), home, env = {}, input } = {}) {
  const mergedEnv = { ...process.env, ...env };
  if (home) mergedEnv.FRONT_TEST_HOME = home;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_SCRIPT, ...args], {
      cwd,
      env: mergedEnv,
      stdio: [input !== undefined ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    if (input !== undefined) {
      child.stdin.end(input);
    }
  });
}

describe('src/workspace.mjs', () => {
  it('computes getHome() at runtime from FRONT_TEST_HOME and persists config with 0600 mode', async () => {
    await withTempHome((home) => {
      assert.equal(getHome(), path.resolve(home));
      const defaults = readConfig();
      assert.equal(defaults.schemaVersion, 1);
      assert.equal(defaults.retention.keep, 50);

      const updated = writeConfig({ lang: 'zh-TW', retention: { keep: 12 } });
      assert.equal(updated.lang, 'zh-TW');
      assert.equal(updated.retention.keep, 12);
      assert.deepEqual(readConfig(), updated);

      if (process.platform !== 'win32') {
        const mode = fs.statSync(path.join(home, 'config.json')).mode & 0o777;
        assert.equal(mode, 0o600);
      }
    });
  });

  it('enforces state machine legal and illegal transitions', async () => {
    await withTempHome(() => {
      // queued -> running -> passed
      const r1 = createRun({ type: 'url', target: 'http://127.0.0.1:3000', lang: 'en' });
      assert.equal(r1.schemaVersion, 1);
      assert.equal(r1.status, 'queued');
      assert.equal(r1.startedAt, null);

      assert.throws(() => transitionRun(r1.id, 'passed'), (err) => err.code === 'EILLEGALTRANSITION');
      assert.throws(() => transitionRun(r1.id, 'failed'), (err) => err.code === 'EILLEGALTRANSITION');
      assert.throws(() => transitionRun(r1.id, 'error'), (err) => err.code === 'EILLEGALTRANSITION');

      const running = transitionRun(r1.id, 'running');
      assert.equal(running.status, 'running');
      assert.ok(running.startedAt);

      const passed = transitionRun(r1.id, 'passed', { summary: { ok: true } });
      assert.equal(passed.status, 'passed');
      assert.ok(passed.finishedAt);
      assert.equal(typeof passed.durationMs, 'number');

      // Terminal states cannot transition
      assert.throws(() => transitionRun(r1.id, 'running'), (err) => err.code === 'EILLEGALTRANSITION');
      assert.throws(() => transitionRun(r1.id, 'cancelled'), (err) => err.code === 'EILLEGALTRANSITION');
      assert.throws(() => transitionRun(r1.id, 'failed'), (err) => err.code === 'EILLEGALTRANSITION');

      // queued -> cancelled
      const r2 = createRun({ type: 'project', target: '/tmp/proj' });
      const cancelled1 = transitionRun(r2.id, 'cancelled');
      assert.equal(cancelled1.status, 'cancelled');
      assert.throws(() => transitionRun(r2.id, 'running'), (err) => err.code === 'EILLEGALTRANSITION');

      // queued -> running -> cancelled
      const r3 = createRun({ type: 'url', target: 'http://127.0.0.1:3001' });
      transitionRun(r3.id, 'running');
      const cancelled2 = transitionRun(r3.id, 'cancelled');
      assert.equal(cancelled2.status, 'cancelled');

      // queued -> running -> failed / error
      const r4 = createRun({ type: 'url', target: 'http://127.0.0.1:3002' });
      transitionRun(r4.id, 'running');
      assert.equal(transitionRun(r4.id, 'failed').status, 'failed');

      const r5 = createRun({ type: 'url', target: 'http://127.0.0.1:3003' });
      transitionRun(r5.id, 'running');
      assert.equal(transitionRun(r5.id, 'error', { error: { code: 'E', message: 'boom' } }).status, 'error');

      // updateRun ignores protected fields like status and id
      const updated = updateRun(r1.id, { status: 'failed', id: 'hijack', summary: { ok: true, note: 'hi' } });
      assert.equal(updated.status, 'passed');
      assert.equal(updated.id, r1.id);
      assert.equal(updated.summary.note, 'hi');

      // listRuns filters
      assert.equal(listRuns({ type: 'project' }).length, 1);
      assert.equal(listRuns({ status: 'cancelled' }).length, 2);
      assert.equal(listRuns({ limit: 2 }).length, 2);
    });
  });

  it('blocks path traversal on resolveArtifact and writeArtifact', async () => {
    await withTempHome((home) => {
      const run = createRun({ type: 'url', target: 'http://127.0.0.1:3000' });
      const valid = writeArtifact(run.id, 'sub/note.txt', 'hello');
      assert.equal(valid.path, 'sub/note.txt');
      assert.equal(fs.readFileSync(resolveArtifact(run.id, 'sub/note.txt'), 'utf8'), 'hello');

      const badPaths = [
        '../run.json',
        '../../config.json',
        'sub/../../escape.txt',
        '/etc/passwd',
        'foo\0bar.txt',
        '',
        '.',
      ];
      for (const bad of badPaths) {
        assert.throws(() => resolveArtifact(run.id, bad), (err) => err.code === 'EPATHTRAVERSAL', `Expected traversal error for ${JSON.stringify(bad)}`);
      }
      assert.throws(() => writeArtifact(run.id, 'run.json', '{}'), (err) => err.code === 'EPATHTRAVERSAL');

      // Symlink escaping the run dir must also be blocked
      const outsideFile = path.join(home, 'secret.txt');
      fs.writeFileSync(outsideFile, 'secret', 'utf8');
      const linkPath = path.join(runDir(run.id), 'leak.txt');
      fs.symlinkSync(outsideFile, linkPath);
      assert.throws(() => resolveArtifact(run.id, 'leak.txt'), (err) => err.code === 'EPATHTRAVERSAL');

      // Symlinked directory pointing outside run dir must also be blocked
      const outsideDir = path.join(home, 'outside-dir');
      fs.mkdirSync(outsideDir, { recursive: true });
      fs.symlinkSync(outsideDir, path.join(runDir(run.id), 'escape-dir'));
      assert.throws(() => resolveArtifact(run.id, 'escape-dir/new.txt'), (err) => err.code === 'EPATHTRAVERSAL');
    });
  });

  it('enforces cleanRuns retention (keep, olderThanDays, all) and protects active runs unless all=true', async () => {
    await withTempHome(() => {
      const ids = [];
      for (let i = 0; i < 5; i += 1) {
        const r = createRun({ type: 'url', target: `http://127.0.0.1:300${i}` });
        transitionRun(r.id, 'running');
        transitionRun(r.id, 'passed');
        // Backdate createdAt deterministically so ordering is exact
        const recordPath = path.join(runDir(r.id), 'run.json');
        const data = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
        data.createdAt = new Date(Date.now() - (10 - i * 2) * 24 * 60 * 60 * 1000).toISOString();
        fs.writeFileSync(recordPath, `${JSON.stringify(data, null, 2)}\n`);
        ids.push(r.id);
      }
      // One active running run (newest)
      const activeRun = createRun({ type: 'url', target: 'http://127.0.0.1:4000' });
      transitionRun(activeRun.id, 'running');

      // olderThanDays: 7 removes runs 10d and 8d old (ids[0], ids[1]); keeps 6d, 4d, 2d + active
      const aged = cleanRuns({ olderThanDays: 7 });
      assert.equal(aged.deleted.length, 2);
      assert.equal(getRun(ids[0]), null);
      assert.equal(getRun(ids[1]), null);
      assert.ok(getRun(activeRun.id));

      // keep: 2 keeps activeRun + ids[4] (2 newest) and deletes ids[2], ids[3]
      const kept = cleanRuns({ keep: 2 });
      assert.equal(kept.deleted.length, 2);
      assert.equal(kept.kept, 2);
      assert.ok(getRun(activeRun.id));
      assert.ok(getRun(ids[4]));

      // keep: 0 deletes completed runs but does NOT delete active running run
      const keepZero = cleanRuns({ keep: 0 });
      assert.equal(keepZero.deleted.length, 1);
      assert.ok(getRun(activeRun.id), 'Active run should not be deleted by keep: 0');

      // all: true removes everything including active runs
      const cleared = cleanRuns({ all: true });
      assert.equal(cleared.deleted.length, 1);
      assert.equal(cleared.kept, 0);
      assert.equal(listRuns().length, 0);
      assert.equal(deleteRun(activeRun.id), false);
    });
  });
});

describe('src/readonlyGuard.mjs', () => {
  it('allows paths inside FRONT_TEST_HOME and refuses paths outside or inside target project', async () => {
    await withTempHome((home) => {
      withTempDir((target) => {
        assert.equal(assertInsideHome(path.join(home, 'runs', 'r1')), path.resolve(home, 'runs', 'r1'));
        assert.throws(() => assertInsideHome(target), (err) => err.code === 'EOUTSIDEHOME');

        assert.throws(() => assertOutsideTarget(target, target), (err) => err.code === 'EINSIDETARGET');
        assert.throws(() => resolveExportDir(path.join(target, 'reports'), target), (err) => err.code === 'EINSIDETARGET');

        // Symlink outside target that points inside target must be refused
        withTempDir((other) => {
          const linkIntoTarget = path.join(other, 'sneaky');
          fs.symlinkSync(target, linkIntoTarget);
          assert.throws(() => resolveExportDir(path.join(linkIntoTarget, 'out'), target), (err) => err.code === 'EINSIDETARGET');

          // Genuine directory outside target is allowed
          const okOut = path.join(other, 'safe-export');
          assert.equal(resolveExportDir(okOut, target), path.resolve(okOut));
        });
      });
    });
  });
});

describe('src/i18n', () => {
  it('has 100% key and placeholder parity between en and zh-TW', () => {
    const enDict = loadDictionary('en');
    const zhDict = loadDictionary('zh-TW');
    const enKeys = flattenKeys(enDict);
    const zhKeys = flattenKeys(zhDict);
    assert.deepEqual(enKeys, zhKeys);
    assert.ok(enKeys.length > 50);

    const tEn = createT('en');
    const tZh = createT('zh-TW');
    const placeholders = (str) => Array.from(str.matchAll(/\{(\w+)\}/g), (m) => m[1]).sort();
    for (const key of enKeys) {
      const enVal = tEn(key);
      const zhVal = tZh(key);
      assert.ok(enVal.trim().length > 0, `Empty en string for ${key}`);
      assert.ok(zhVal.trim().length > 0, `Empty zh-TW string for ${key}`);
      assert.deepEqual(placeholders(enVal), placeholders(zhVal), `Placeholder mismatch for ${key}`);
    }
  });

  it('resolves language precedence: flag -> FRONT_TEST_LANG -> config -> LANG -> en', () => {
    assert.equal(detectLang({ flag: 'zh-TW', env: { FRONT_TEST_LANG: 'en', LANG: 'en_US.UTF-8' } }), 'zh-TW');
    assert.equal(detectLang({ env: { FRONT_TEST_LANG: 'zh-TW', LANG: 'en_US.UTF-8' } }), 'zh-TW');
    assert.equal(detectLang({ config: { lang: 'zh-TW' }, env: { LANG: 'en_US.UTF-8' } }), 'zh-TW');
    assert.equal(detectLang({ env: { LANG: 'zh_TW.UTF-8' } }), 'zh-TW');
    assert.equal(detectLang({ env: { LANG: 'en_US.UTF-8' } }), 'en');
  });
});

describe('src/planner.mjs (pure planProject) & target-project immutability', () => {
  it('detects Vite + React routes, forms, testIds, aria-labels, APIs without writing anything into target', () => {
    withTempDir((dir) => {
      createSampleReactProject(dir);
      const before = snapshotDir(dir);

      const plan = planProject(dir, { lang: 'en' });
      const after = snapshotDir(dir);

      assert.deepEqual(after, before, 'planProject must not write or modify any file in the target project');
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
      assert.match(plan.planMarkdown, /Vite \+ React/);
      assert.match(plan.planMarkdown, /\/login/);
      assert.match(plan.generatedSpec, /@playwright\/test/);
      assert.match(plan.generatedSpec, /"\/login"/);
      assert.equal(fs.existsSync(path.join(dir, 'front-test-output')), false);
    });
  });
});

describe('src/engine.mjs & src/urlRunner.mjs', () => {
  it('rejects non-http(s) URLs and refuses outDir outside FRONT_TEST_HOME', async () => {
    await withTempHome(() => {
      assert.throws(() => startUrlAudit('ftp://example.com'), (err) => err.code === 'EINVALIDURL');
      return assert.rejects(
        () => runUrlAudit('http://127.0.0.1:9', { outDir: path.join(os.tmpdir(), 'outside-home-out') }),
        (err) => err.code === 'EOUTSIDEHOME',
      );
    });
  });

  it('persists localized reports + screenshots in workspace, emits events, and leaves target project untouched', async () => {
    const server = http.createServer((req, res) => {
      if (req.url === '/ok') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Healthy</title></head><body><main><h1>All Good</h1><p>Clean responsive page.</p></main></body></html>',
        );
        return;
      }
      if (req.url === '/broken') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Broken</title></head><body><main><h1>Broken</h1><a href="/missing-link">Dead</a><a href="#no-such-anchor">Anchor</a><div style="width:2000px;height:40px;">Overflowing Element</div></main><script>console.error("Intentional test console error");</script></body></html>',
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

    try {
      await withTempHome(async (home) => {
        // 1. Healthy URL audit (en)
        const events = [];
        const okStarted = startUrlAudit(`${baseUrl}/ok`, {
          lang: 'en',
          maxPages: 1,
          onEvent: (ev) => events.push(ev),
        });
        assert.equal(okStarted.run.status, 'queued');
        const okRun = await okStarted.done;
        assert.equal(okRun.status, 'passed', JSON.stringify(okRun));
        assert.equal(okRun.summary.ok, true);
        assert.equal(okRun.summary.pagesPassed, 1);
        assert.ok(events.some((e) => e.type === 'state' && e.status === 'running'));
        assert.ok(events.some((e) => e.type === 'progress'));
        assert.ok(events.some((e) => e.type === 'done' && e.status === 'passed'));

        for (const rel of [
          'report.json',
          'report.md',
          'report.html',
          'report.junit.xml',
          'report.sarif.json',
          'screenshots/page-1-desktop.png',
          'screenshots/page-1-mobile.png',
        ]) {
          assert.ok(fs.existsSync(resolveArtifact(okRun.id, rel)), `Expected artifact ${rel}`);
        }
        const okJunit = fs.readFileSync(resolveArtifact(okRun.id, 'report.junit.xml'), 'utf8');
        assert.match(okJunit, /<testsuites\b/);
        const okSarif = JSON.parse(fs.readFileSync(resolveArtifact(okRun.id, 'report.sarif.json'), 'utf8'));
        assert.equal(okSarif.version, '2.1.0');
        const okHtml = fs.readFileSync(resolveArtifact(okRun.id, 'report.html'), 'utf8');
        assert.match(okHtml, /<html lang="en">/);
        assert.match(okHtml, /data:image\/png;base64,/);

        // 2. Broken URL audit (zh-TW) -> failed with normalized fingerprinted issues incl. broken-link & seo
        const brokenRun = await startUrlAudit(`${baseUrl}/broken`, { lang: 'zh-TW', maxPages: 1 }).done;
        assert.equal(brokenRun.status, 'failed');
        assert.ok(brokenRun.summary.totalIssues >= 4);
        const brokenReport = JSON.parse(fs.readFileSync(resolveArtifact(brokenRun.id, 'report.json'), 'utf8'));
        for (const issue of brokenReport.issues) {
          assert.match(issue.id, /^iss-\d{3}$/);
          assert.ok(SEVERITIES.includes(issue.severity));
          assert.equal(typeof issue.category, 'string');
          assert.equal(typeof issue.message, 'string');
          assert.equal(typeof issue.suggestion, 'string');
          assert.equal(typeof issue.fingerprint, 'string');
          assert.ok(issue.fingerprint.length > 0);
        }
        assert.ok(brokenReport.issues.some((i) => i.category === 'console'));
        assert.ok(brokenReport.issues.some((i) => i.category === 'layout'));
        assert.ok(brokenReport.issues.some((i) => i.category === 'broken-link'));
        assert.ok(brokenReport.issues.some((i) => i.category === 'seo'));
        const zhHtml = fs.readFileSync(resolveArtifact(brokenRun.id, 'report.html'), 'utf8');
        assert.match(zhHtml, /<html lang="zh-TW">/);
        assert.match(zhHtml, /Front Test 報告/);

        // 3. Project scan immutability (clean + JUnit/SARIF)
        const projDir = fs.mkdtempSync(path.join(os.tmpdir(), 'front-test-proj-'));
        try {
          createSampleReactProject(projDir);
          const snapBefore = snapshotDir(projDir);
          const scanRun = await startProjectScan(projDir, { lang: 'en' }).done;
          assert.equal(scanRun.status, 'passed');
          assert.deepEqual(snapshotDir(projDir), snapBefore, 'startProjectScan must never modify target project');
          assert.ok(fs.existsSync(resolveArtifact(scanRun.id, 'plan.md')));
          assert.ok(fs.existsSync(resolveArtifact(scanRun.id, 'generated.spec.ts')));
          assert.ok(fs.existsSync(resolveArtifact(scanRun.id, 'report.html')));
          assert.ok(fs.existsSync(resolveArtifact(scanRun.id, 'report.junit.xml')));
          assert.ok(fs.existsSync(resolveArtifact(scanRun.id, 'report.sarif.json')));
          assert.ok(runDir(scanRun.id).startsWith(path.resolve(home)));
        } finally {
          fs.rmSync(projDir, { recursive: true, force: true });
        }
      });
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('bin/front-test.mjs (report-only CLI)', () => {
  it('prints localized help in en and zh-TW and removes init/report/--agents', async () => {
    await withTempHome((home) => {
      const enHelp = runCli(['--help', '--lang', 'en'], { home });
      assert.equal(enHelp.status, 0, enHelp.stderr);
      assert.match(enHelp.stdout, /run <url\|dir>/);
      assert.match(enHelp.stdout, /plan <dir>/);
      assert.match(enHelp.stdout, /runs/);
      assert.match(enHelp.stdout, /show <runId>/);
      assert.match(enHelp.stdout, /clean/);
      assert.match(enHelp.stdout, /check \[dir\]/);
      assert.match(enHelp.stdout, /diagnose/);
      assert.doesNotMatch(enHelp.stdout, /\binit\b/);
      assert.doesNotMatch(enHelp.stdout, /--agents/);

      const zhHelp = runCli(['--lang', 'zh-TW', '--help'], { home });
      assert.equal(zhHelp.status, 0, zhHelp.stderr);
      assert.match(zhHelp.stdout, /絕不修改你的專案/);

      // Removed commands/flags must exit with code 2 (error)
      assert.equal(runCli(['init', '.'], { home }).status, 2);
      assert.equal(runCli(['report', '.'], { home }).status, 2);
      withTempDir((dir) => {
        createSampleReactProject(dir);
        const agentsRes = runCli(['plan', dir, '--agents=claude'], { home });
        assert.equal(agentsRes.status, 2);
      });
    });
  });

  it('enforces target-project immutability, --out guard, run history lifecycle, and exit codes 0 / 1 / 2', async () => {
    await withTempHome((home) => {
      withTempDir((dir) => {
        createSampleReactProject(dir);
        const beforeClean = snapshotDir(dir);

        // 1. plan <dir> (exit 0) + scan alias (exit 0) + run <dir> (exit 0) -> project untouched
        const planRes = runCli(['plan', dir, '--json', '--lang', 'en'], { home });
        assert.equal(planRes.status, 0, planRes.stderr);
        const planJson = JSON.parse(planRes.stdout);
        assert.equal(planJson.run.status, 'passed');
        assert.equal(planJson.report.summary.framework, 'Vite + React');

        const scanRes = runCli(['scan', dir, '--json'], { home });
        assert.equal(scanRes.status, 0, scanRes.stderr);

        const runOk = runCli(['run', dir, '--json', '--lang', 'en'], { home });
        assert.equal(runOk.status, 0, runOk.stderr);

        const checkOk = runCli(['check', dir], { home });
        assert.equal(checkOk.status, 0, checkOk.stderr);

        assert.deepEqual(snapshotDir(dir), beforeClean, 'plan, scan, run, and check must not write into target project');

        // 2. --out inside target project MUST be refused with exit 2 and write nothing
        const outInside = runCli(['run', dir, '--out', path.join(dir, 'reports')], { home });
        assert.equal(outInside.status, 2);
        assert.deepEqual(snapshotDir(dir), beforeClean);

        // 3. --out outside target project succeeds and copies artifacts
        withTempDir((exportDir) => {
          const outOutside = runCli(['plan', dir, '--out', exportDir, '--json'], { home });
          assert.equal(outOutside.status, 0, outOutside.stderr);
          assert.ok(fs.existsSync(path.join(exportDir, 'report.html')));
          assert.ok(fs.existsSync(path.join(exportDir, 'plan.md')));
          assert.ok(fs.existsSync(path.join(exportDir, 'generated.spec.ts')));
          assert.deepEqual(snapshotDir(dir), beforeClean);
        });

        // 4. runs, show <runId>, clean
        const runsRes = runCli(['runs', '--json'], { home });
        assert.equal(runsRes.status, 0, runsRes.stderr);
        const listed = JSON.parse(runsRes.stdout);
        assert.ok(listed.length >= 4);

        const showRes = runCli(['show', listed[0].id, '--json'], { home });
        assert.equal(showRes.status, 0, showRes.stderr);
        assert.equal(JSON.parse(showRes.stdout).run.id, listed[0].id);

        assert.equal(runCli(['show', 'does-not-exist'], { home }).status, 2);

        const cleanRes = runCli(['clean', '--keep', '1', '--json'], { home });
        assert.equal(cleanRes.status, 0, cleanRes.stderr);
        assert.equal(JSON.parse(cleanRes.stdout).kept, 1);

        // 5. Project with test-integrity violation -> exit 1 (issues found), still immutable!
        writeTestFile(dir, 'src/bad.test.ts', 'test.skip("skipped", () => { expect(1).toBe(2); });\n');
        const beforeDirty = snapshotDir(dir);
        const runFail = runCli(['run', dir, '--json'], { home });
        assert.equal(runFail.status, 1, `Expected exit 1 on integrity violation, got ${runFail.status}: ${runFail.stderr}`);
        assert.equal(JSON.parse(runFail.stdout).run.status, 'failed');
        assert.equal(runCli(['check', dir], { home }).status, 1);
        assert.deepEqual(snapshotDir(dir), beforeDirty, 'Failed run/check must not touch target project');

        // 6. Error exit code 2 on missing dir / invalid URL
        assert.equal(runCli(['run', path.join(dir, 'nope')], { home }).status, 2);
        assert.equal(runCli(['run', 'ftp://invalid.example'], { home }).status, 2);
      });
    });
  });

  it('returns exit 0 for healthy URL and exit 1 for failing URL via CLI without touching served project', async () => {
    const servedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'front-test-served-'));
    writeTestFile(
      servedDir,
      'ok.html',
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OK</title></head><body><main><h1>OK</h1></main></body></html>',
    );
    writeTestFile(
      servedDir,
      'about.html',
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>About</title></head><body><main><h1>About</h1></main></body></html>',
    );
    writeTestFile(
      servedDir,
      'bad.html',
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Bad</title></head><body><main><h1>Bad</h1></main><script>console.error("cli-boom");</script></body></html>',
    );
    const snapBefore = snapshotDir(servedDir);

    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (req.url === '/ok') {
        res.end(fs.readFileSync(path.join(servedDir, 'ok.html'), 'utf8'));
      } else if (req.url === '/about') {
        res.end(fs.readFileSync(path.join(servedDir, 'about.html'), 'utf8'));
      } else {
        res.end(fs.readFileSync(path.join(servedDir, 'bad.html'), 'utf8'));
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      await withTempHome(async (home) => {
        // 1. Healthy URL + --step-summary
        const summaryFile = path.join(home, 'step-summary.md');
        const okRes = await runCliAsync(
          ['run', `${baseUrl}/ok`, '--max-pages', '1', '--step-summary', '--json'],
          { cwd: servedDir, home, env: { GITHUB_STEP_SUMMARY: summaryFile } },
        );
        assert.equal(okRes.status, 0, okRes.stderr);
        const okPayload = JSON.parse(okRes.stdout);
        assert.equal(okPayload.run.status, 'passed');
        assert.equal(okPayload.stepSummaryWritten, true);
        assert.match(fs.readFileSync(summaryFile, 'utf8'), /PASSED/);

        // 2. Failing URL (baseline)
        const failRes = await runCliAsync(['run', `${baseUrl}/bad`, '--max-pages', '1', '--json'], { cwd: servedDir, home });
        assert.equal(failRes.status, 1, failRes.stderr);
        const failPayload = JSON.parse(failRes.stdout);
        assert.equal(failPayload.run.status, 'failed');

        // 3. Same failing URL with --diff <failId> --fail-on new -> 0 NEW issues -> exit 0!
        const failOnNewRes = await runCliAsync(
          ['run', `${baseUrl}/bad`, '--max-pages', '1', '--diff', failPayload.run.id, '--fail-on', 'new', '--json'],
          { cwd: servedDir, home },
        );
        assert.equal(failOnNewRes.status, 0, failOnNewRes.stderr);
        const failOnNewPayload = JSON.parse(failOnNewRes.stdout);
        assert.equal(failOnNewPayload.run.status, 'passed');
        assert.equal(failOnNewPayload.report.diff.summary.newCount, 0);
        assert.ok(failOnNewPayload.report.diff.summary.persistingCount >= 1);

        // 4. front-test diff <failId> <okId> -> reports fixed issues
        const diffRes = runCli(['diff', failPayload.run.id, okPayload.run.id, '--json'], { home });
        assert.equal(diffRes.status, 0, diffRes.stderr);
        const diffPayload = JSON.parse(diffRes.stdout);
        assert.ok(diffPayload.summary.fixedCount >= 1);

        // 5. --config (ignore.console allows /bad to pass) & --sitemap / --urls discovery
        const cfgFile = path.join(home, 'front-test.config.json');
        fs.writeFileSync(cfgFile, JSON.stringify({ ignore: { console: ['cli-boom'] }, maxPages: 2 }), 'utf8');
        const cfgRes = await runCliAsync(
          ['run', `${baseUrl}/bad`, '--config', cfgFile, '--max-pages', '1', '--json'],
          { cwd: servedDir, home },
        );
        assert.equal(cfgRes.status, 0, cfgRes.stderr);

        const sitemapFile = path.join(home, 'sitemap.xml');
        fs.writeFileSync(
          sitemapFile,
          `<?xml version="1.0"?><urlset><url><loc>${baseUrl}/ok</loc></url><url><loc>${baseUrl}/about</loc></url></urlset>`,
          'utf8',
        );
        const smRes = await runCliAsync(
          ['run', `${baseUrl}/ok`, '--sitemap', sitemapFile, '--max-pages', '2', '--json'],
          { cwd: servedDir, home },
        );
        assert.equal(smRes.status, 0, smRes.stderr);
        assert.equal(JSON.parse(smRes.stdout).report.pages.length, 2);

        const urlsFile = path.join(home, 'urls.txt');
        fs.writeFileSync(urlsFile, `/ok\n/about\n`, 'utf8');
        const urlsRes = await runCliAsync(
          ['run', `${baseUrl}/ok`, '--urls', urlsFile, '--max-pages', '2', '--json'],
          { cwd: servedDir, home },
        );
        assert.equal(urlsRes.status, 0, urlsRes.stderr);
        assert.equal(JSON.parse(urlsRes.stdout).report.pages.length, 2);

        assert.deepEqual(snapshotDir(servedDir), snapBefore, 'URL audit must not write any files into cwd/served project');
      });
    } finally {
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(servedDir, { recursive: true, force: true });
    }
  });

  it('chat prints setup guide when disabled and chats read-only against a local fake LLM when enabled', async () => {
    const llmServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        JSON.parse(body || '{}');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'chatcmpl-test',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: 'Report-only summary: no critical regressions detected.' },
                finish_reason: 'stop',
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 },
          }),
        );
      });
    });
    await new Promise((resolve) => llmServer.listen(0, '127.0.0.1', resolve));
    const llmPort = llmServer.address().port;

    try {
      await withTempHome(async (home) => {
        // Disabled by default: prints plain-text setup instructions
        const cleanEnv = {
          FRONT_TEST_LLM_API_KEY: '',
          FRONT_TEST_LLM_PROVIDER: '',
          FRONT_TEST_LLM_MODEL: '',
          FRONT_TEST_LLM_BASE_URL: '',
        };
        const disabledEn = runCli(['chat', '--lang', 'en'], { home, env: cleanEnv });
        assert.equal(disabledEn.status, 0, disabledEn.stderr);
        assert.match(disabledEn.stdout, /FRONT_TEST_LLM_API_KEY/);
        assert.match(disabledEn.stdout, /OFF by default/i);

        const disabledZh = runCli(['chat', '--lang', 'zh-TW'], { home, env: cleanEnv });
        assert.equal(disabledZh.status, 0, disabledZh.stderr);
        assert.match(disabledZh.stdout, /FRONT_TEST_LLM_API_KEY/);
        assert.match(disabledZh.stdout, /預設關閉/);

        // Enabled via BYOK env against fake local OpenAI-compatible server
        const run = createRun({ type: 'url', target: 'http://127.0.0.1:3000', lang: 'en' });
        transitionRun(run.id, 'running');
        writeArtifact(run.id, 'report.json', {
          schemaVersion: 1,
          run: { id: run.id, type: 'url', target: run.target },
          status: 'passed',
          summary: { ok: true, totalIssues: 0, bySeverity: { critical: 0, serious: 0, moderate: 0, minor: 0 } },
          issues: [],
        });
        transitionRun(run.id, 'passed', { summary: { ok: true, totalIssues: 0 } });

        const chatRes = await runCliAsync(
          ['chat', run.id, '--message', 'Summarize this run', '--json'],
          {
            home,
            env: {
              FRONT_TEST_LLM_PROVIDER: 'openai',
              FRONT_TEST_LLM_API_KEY: 'sk-test-1234567890',
              FRONT_TEST_LLM_MODEL: 'gpt-4o-mini',
              FRONT_TEST_LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
            },
          },
        );
        assert.equal(chatRes.status, 0, chatRes.stderr);
        const payload = JSON.parse(chatRes.stdout);
        assert.match(payload.reply, /Report-only summary/);
        assert.equal(payload.usage.totalTokens, 52);
        assert.equal(chatRes.stdout.includes('sk-test-1234567890'), false, 'API key must never appear in CLI output');
      });
    } finally {
      await new Promise((resolve) => llmServer.close(resolve));
    }
  });

  it('supports structured summary, clean JSON stdout, --no-color/NO_COLOR, and show --issues/--severity/--prompt', async () => {
    const ANSI_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`);

    await withTempHome((home) => {
      withTempDir((dir) => {
        createSampleReactProject(dir, { withViolation: true });
        const snapBefore = snapshotDir(dir);

        // 1. Human-readable `run <dir>` prints structured summary, report paths, and next steps;
        //    progress lines go to stderr and target project stays 100% immutable.
        const humanRun = runCli(['run', dir, '--lang', 'en', '--no-color'], {
          home,
          env: { FORCE_COLOR: '1' },
        });
        assert.equal(humanRun.status, 1, humanRun.stderr);
        assert.equal(ANSI_RE.test(humanRun.stdout), false, '--no-color must strip ANSI from stdout even with FORCE_COLOR=1');
        assert.equal(ANSI_RE.test(humanRun.stderr), false, '--no-color must strip ANSI from stderr even with FORCE_COLOR=1');
        assert.match(humanRun.stderr, /\[front-test\]/);
        assert.match(humanRun.stdout, /Front Test — Run Summary/);
        assert.match(humanRun.stdout, /Severity/);
        assert.match(humanRun.stdout, /\[iss-001\]/);
        assert.match(humanRun.stdout, /Suggestion:/);
        assert.match(humanRun.stdout, /front-test show \d{8}-\d{6}-project-[0-9a-f]+ --issues/);
        assert.match(humanRun.stdout, /--prompt iss-001/);
        assert.match(humanRun.stdout, /front-test chat \d{8}-\d{6}-project-[0-9a-f]+/);
        assert.match(humanRun.stdout, /Your project was not modified/);

        // 2. `run <dir> --json` produces pure JSON on stdout with zero progress noise on stdout/stderr
        const jsonRun = runCli(['run', dir, '--json', '--lang', 'en'], {
          home,
          env: { FORCE_COLOR: '1' },
        });
        assert.equal(jsonRun.status, 1, jsonRun.stderr);
        assert.equal(jsonRun.stderr.trim(), '', '--json run must not emit progress lines');
        assert.equal(ANSI_RE.test(jsonRun.stdout), false, '--json stdout must never contain ANSI escapes');
        const parsedRun = JSON.parse(jsonRun.stdout);
        assert.equal(parsedRun.run.status, 'failed');
        assert.ok(parsedRun.report.issues.length >= 1);

        // 3. Respect FORCE_COLOR vs NO_COLOR env var and --no-color flag
        const coloredShow = runCli(['show', parsedRun.run.id, '--lang', 'en'], {
          home,
          env: { FORCE_COLOR: '1', NO_COLOR: '' },
        });
        assert.equal(coloredShow.status, 0, coloredShow.stderr);
        assert.equal(ANSI_RE.test(coloredShow.stdout), true, 'FORCE_COLOR=1 should enable ANSI color output');

        const noColorEnvShow = runCli(['show', parsedRun.run.id, '--lang', 'en'], {
          home,
          env: { FORCE_COLOR: '1', NO_COLOR: '1' },
        });
        assert.equal(noColorEnvShow.status, 0, noColorEnvShow.stderr);
        assert.equal(ANSI_RE.test(noColorEnvShow.stdout), false, 'NO_COLOR=1 must disable ANSI color output');

        const noColorFlagShow = runCli(['show', parsedRun.run.id, '--lang', 'en', '--no-color'], {
          home,
          env: { FORCE_COLOR: '1', NO_COLOR: '' },
        });
        assert.equal(noColorFlagShow.status, 0, noColorFlagShow.stderr);
        assert.equal(ANSI_RE.test(noColorFlagShow.stdout), false, '--no-color must disable ANSI color output');

        // 4. Seed a multi-severity run with secrets in evidence to verify --issues, --severity, and --prompt redaction
        const seeded = createRun({ type: 'url', target: 'https://demo.example.com/', lang: 'en' });
        transitionRun(seeded.id, 'running');
        const seededIssues = [
          {
            id: 'iss-001',
            severity: 'critical',
            category: 'http',
            page: 'https://user:secretpass@demo.example.com/checkout?token=topsecret123',
            viewport: 'desktop',
            message: 'Page returned HTTP 500',
            evidence: 'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secretpayload\nCookie: sid=mycookieval',
            suggestion: 'Inspect server logs for /checkout.',
            fingerprint: 'fp-crit-001',
          },
          {
            id: 'iss-002',
            severity: 'serious',
            category: 'console',
            page: 'https://demo.example.com/',
            viewport: 'desktop',
            message: 'console.error was logged',
            evidence: 'TypeError: Cannot read properties of undefined',
            suggestion: 'Guard against undefined before property access.',
            fingerprint: 'fp-ser-002',
          },
          {
            id: 'iss-003',
            severity: 'minor',
            category: 'seo',
            page: 'https://demo.example.com/',
            viewport: null,
            message: 'Missing canonical link',
            evidence: 'No <link rel="canonical">',
            suggestion: 'Add a canonical link tag.',
            fingerprint: 'fp-min-003',
          },
        ];
        writeArtifact(seeded.id, 'report.json', {
          schemaVersion: 1,
          run: { id: seeded.id, type: 'url', target: seeded.target },
          status: 'failed',
          summary: {
            ok: false,
            totalIssues: 3,
            bySeverity: { critical: 1, serious: 1, moderate: 0, minor: 1 },
            pagesTotal: 1,
            pagesPassed: 0,
          },
          issues: seededIssues,
        });
        transitionRun(seeded.id, 'failed', {
          summary: { ok: false, totalIssues: 3, bySeverity: { critical: 1, serious: 1, moderate: 0, minor: 1 } },
        });

        // 4a. show --issues
        const issuesRes = runCli(['show', seeded.id, '--issues', '--lang', 'en', '--no-color'], { home });
        assert.equal(issuesRes.status, 0, issuesRes.stderr);
        assert.match(issuesRes.stdout, /iss-001/);
        assert.match(issuesRes.stdout, /iss-002/);
        assert.match(issuesRes.stdout, /iss-003/);
        assert.equal(issuesRes.stdout.includes('secretpass'), false, 'CLI issue view must redact URL credentials');
        assert.equal(issuesRes.stdout.includes('eyJhbGciOiJIUzI1NiJ9'), false, 'CLI issue view must redact bearer tokens');

        // 4b. show --severity serious (text & json) and comma-separated severity
        const sevRes = runCli(['show', seeded.id, '--severity', 'serious', '--lang', 'en', '--no-color'], { home });
        assert.equal(sevRes.status, 0, sevRes.stderr);
        assert.match(sevRes.stdout, /iss-002/);
        assert.equal(sevRes.stdout.includes('iss-001'), false);
        assert.equal(sevRes.stdout.includes('iss-003'), false);

        const sevJson = runCli(['show', seeded.id, '--severity', 'critical,serious', '--json'], { home });
        assert.equal(sevJson.status, 0, sevJson.stderr);
        const sevPayload = JSON.parse(sevJson.stdout);
        assert.equal(sevPayload.totalMatching, 2);
        assert.deepEqual(
          sevPayload.issues.map((i) => i.id),
          ['iss-001', 'iss-002'],
        );

        // Invalid severity -> exit 2
        assert.equal(runCli(['show', seeded.id, '--severity', 'bogus'], { home }).status, 2);

        // 4c. show --prompt <issueId> outputs clean redacted Markdown (even with FORCE_COLOR=1)
        const promptRes = runCli(['show', seeded.id, '--prompt', 'iss-001', '--lang', 'en'], {
          home,
          env: { FORCE_COLOR: '1' },
        });
        assert.equal(promptRes.status, 0, promptRes.stderr);
        assert.equal(ANSI_RE.test(promptRes.stdout), false, '--prompt output must stay pure Markdown without ANSI');
        assert.match(promptRes.stdout, /### Finding iss-001: \[critical\] http/);
        assert.match(promptRes.stdout, /\[REDACTED\]/);
        assert.equal(promptRes.stdout.includes('secretpass'), false);
        assert.equal(promptRes.stdout.includes('topsecret123'), false);
        assert.equal(promptRes.stdout.includes('eyJhbGciOiJIUzI1NiJ9'), false);
        assert.equal(promptRes.stdout.includes('mycookieval'), false);

        // zh-TW prompt localization
        const promptZh = runCli(['show', seeded.id, '--prompt', 'iss-001', '--lang', 'zh-TW'], { home });
        assert.equal(promptZh.status, 0, promptZh.stderr);
        assert.match(promptZh.stdout, /可能根因/);

        // --prompt <issueId> --json
        const promptJson = runCli(['show', seeded.id, '--prompt', 'iss-002', '--json'], { home });
        assert.equal(promptJson.status, 0, promptJson.stderr);
        const promptPayload = JSON.parse(promptJson.stdout);
        assert.equal(promptPayload.issueId, 'iss-002');
        assert.match(promptPayload.prompt, /### Finding iss-002/);

        // --prompt all with --severity filter
        const promptAll = runCli(['show', seeded.id, '--prompt', 'all', '--severity', 'critical,minor'], { home });
        assert.equal(promptAll.status, 0, promptAll.stderr);
        assert.match(promptAll.stdout, /Finding iss-001/);
        assert.match(promptAll.stdout, /Finding iss-003/);
        assert.equal(promptAll.stdout.includes('Finding iss-002'), false);

        // Non-existent issue ID -> exit 2
        assert.equal(runCli(['show', seeded.id, '--prompt', 'iss-999'], { home }).status, 2);

        // Target project must remain 100% untouched throughout
        assert.deepEqual(snapshotDir(dir), snapBefore, 'CLI commands must never modify the target project');
      });
    });
  });

  it('chat interactive REPL supports /help, /runs, /run <id>, /usage, /clear, read-only tools, and /exit', async () => {
    let callCount = 0;
    const seenRequests = [];
    const llmServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        seenRequests.push(JSON.parse(body || '{}'));
        callCount += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (callCount === 1) {
          // First call triggers a read-only tool call and omits usage to verify token estimation display
          res.end(
            JSON.stringify({
              id: 'chatcmpl-tool',
              choices: [
                {
                  index: 0,
                  message: {
                    role: 'assistant',
                    content: null,
                    tool_calls: [
                      {
                        id: 'call_repl_1',
                        type: 'function',
                        function: { name: 'list_runs', arguments: '{"limit":5}' },
                      },
                    ],
                  },
                  finish_reason: 'tool_calls',
                },
              ],
            }),
          );
          return;
        }
        res.end(
          JSON.stringify({
            id: 'chatcmpl-final',
            choices: [
              {
                index: 0,
                message: { role: 'assistant', content: 'REPL answer: switched run looks healthy.' },
                finish_reason: 'stop',
              },
            ],
          }),
        );
      });
    });
    await new Promise((resolve) => llmServer.listen(0, '127.0.0.1', resolve));
    const llmPort = llmServer.address().port;

    try {
      await withTempHome(async (home) => {
        const runA = createRun({ type: 'url', target: 'http://127.0.0.1:3000/a', lang: 'en' });
        transitionRun(runA.id, 'running');
        writeArtifact(runA.id, 'report.json', {
          schemaVersion: 1,
          run: { id: runA.id, type: 'url', target: runA.target },
          status: 'passed',
          summary: { ok: true, totalIssues: 0, bySeverity: { critical: 0, serious: 0, moderate: 0, minor: 0 } },
          issues: [],
        });
        transitionRun(runA.id, 'passed', { summary: { ok: true, totalIssues: 0 } });

        const runB = createRun({ type: 'url', target: 'http://127.0.0.1:3000/b', lang: 'en' });
        transitionRun(runB.id, 'running');
        writeArtifact(runB.id, 'report.json', {
          schemaVersion: 1,
          run: { id: runB.id, type: 'url', target: runB.target },
          status: 'failed',
          summary: { ok: false, totalIssues: 1, bySeverity: { critical: 0, serious: 1, moderate: 0, minor: 0 } },
          issues: [],
        });
        transitionRun(runB.id, 'failed', { summary: { ok: false, totalIssues: 1 } });

        const script = [
          '/help',
          '/runs',
          `/run ${runB.id}`,
          '/run',
          'Check my runs please',
          '/usage',
          '/clear',
          '/run clear',
          '/exit',
          '',
        ].join('\n');

        const replRes = await runCliAsync(['chat', runA.id, '--lang', 'en', '--no-color'], {
          home,
          input: script,
          env: {
            FRONT_TEST_LLM_PROVIDER: 'openai',
            FRONT_TEST_LLM_API_KEY: 'sk-repl-secret-9999',
            FRONT_TEST_LLM_MODEL: 'gpt-4o-mini',
            FRONT_TEST_LLM_BASE_URL: `http://127.0.0.1:${llmPort}/v1`,
          },
        });

        assert.equal(replRes.status, 0, replRes.stderr);
        assert.match(replRes.stdout, /REPL commands:/);
        assert.match(replRes.stdout, new RegExp(`Switched focus to ${runB.id}`));
        assert.match(replRes.stdout, new RegExp(`Current focused run: ${runB.id}`));
        assert.match(replRes.stdout, /REPL answer: switched run looks healthy/);
        assert.match(replRes.stdout, /Session usage:/);
        assert.match(replRes.stdout, /Conversation history cleared/);
        assert.match(replRes.stdout, /Cleared focused run/);
        assert.match(replRes.stdout, /Exiting chat/);
        assert.match(replRes.stderr, /\[read-only\] Tools called: list_runs/);
        assert.match(replRes.stderr, /\(estimated\)/);
        assert.equal(replRes.stdout.includes('sk-repl-secret-9999'), false);
        assert.equal(replRes.stderr.includes('sk-repl-secret-9999'), false);
        assert.equal(seenRequests.length, 2);
        assert.ok(
          JSON.stringify(seenRequests[0].messages || []).includes(runB.id),
          'Expected /run <id> to focus the switched run in the LLM request context',
        );
      });
    } finally {
      await new Promise((resolve) => llmServer.close(resolve));
    }
  });
});
