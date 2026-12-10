#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const INTEGRITY_SCRIPT = path.join(__dirname, 'check-test-integrity.mjs');
const DIAGNOSE_SCRIPT = path.join(__dirname, 'playwright-diagnose.mjs');
const REPORT_SCRIPT = path.join(__dirname, 'generate-acceptance-report.mjs');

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
