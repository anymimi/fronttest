#!/usr/bin/env node
/**
 * Unified Acceptance Report Generator
 *
 * Aggregates:
 * 1. Five-gate CI / local verification statuses (integrity-guard, unit, db, ui, e2e)
 * 2. Test Integrity Guard anti-cheating status
 * 3. Vitest V8 coverage summaries (packages/* & apps/* coverage-summary.json)
 * 4. Playwright E2E JSON summary (test-results/e2e-results.json)
 * 5. Human Batch Sign-Off Checklist (aligned with docs/ACCEPTANCE_TEMPLATE.md)
 *
 * Outputs structured Markdown to:
 * - docs/reports/latest-acceptance-report.md (by default, or --output <path>)
 * - $GITHUB_STEP_SUMMARY (automatically appended when env var is present)
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_OUTPUT = path.join('docs', 'reports', 'latest-acceptance-report.md');

function parseArgs(argv) {
  const opts = {
    output: DEFAULT_OUTPUT,
    noFile: false,
    noExec: false,
    gates: {
      integrity: process.env.GATE_INTEGRITY_RESULT || null,
      unit: process.env.GATE_UNIT_RESULT || null,
      db: process.env.GATE_DB_RESULT || null,
      ui: process.env.GATE_UI_RESULT || null,
      e2e: process.env.GATE_E2E_RESULT || null,
    },
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--no-file') {
      opts.noFile = true;
    } else if (arg === '--no-exec') {
      opts.noExec = true;
    } else if (arg === '--output' && argv[i + 1]) {
      opts.output = argv[i + 1];
      i += 1;
    } else if (arg === '--integrity' && argv[i + 1]) {
      opts.gates.integrity = argv[i + 1];
      i += 1;
    } else if (arg === '--unit' && argv[i + 1]) {
      opts.gates.unit = argv[i + 1];
      i += 1;
    } else if (arg === '--db' && argv[i + 1]) {
      opts.gates.db = argv[i + 1];
      i += 1;
    } else if (arg === '--ui' && argv[i + 1]) {
      opts.gates.ui = argv[i + 1];
      i += 1;
    } else if (arg === '--e2e' && argv[i + 1]) {
      opts.gates.e2e = argv[i + 1];
      i += 1;
    }
  }

  return opts;
}

function safeGit(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function formatStatus(raw) {
  if (!raw) return '⏸️ PENDING';
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'success' || normalized === 'pass' || normalized === 'passed') {
    return '✅ PASS';
  }
  if (normalized === 'failure' || normalized === 'fail' || normalized === 'failed') {
    return '❌ FAIL';
  }
  if (normalized === 'skipped') {
    return '⏭️ SKIPPED';
  }
  if (normalized === 'cancelled' || normalized === 'canceled') {
    return '🚫 CANCELLED';
  }
  return `ℹ️ ${raw}`;
}

function readE2eSummary(cwd) {
  const jsonPath = path.join(cwd, 'test-results', 'e2e-results.json');
  if (!fs.existsSync(jsonPath)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const stats = data.stats || {};
    const expected = Number(stats.expected) || 0;
    const unexpected = Number(stats.unexpected) || 0;
    const flaky = Number(stats.flaky) || 0;
    const skipped = Number(stats.skipped) || 0;
    const durationMs = Number(stats.duration) || 0;
    return {
      expected,
      unexpected,
      flaky,
      skipped,
      durationSec: (durationMs / 1000).toFixed(1),
      inferredResult: unexpected > 0 ? 'failure' : expected > 0 ? 'success' : null,
    };
  } catch {
    return null;
  }
}

function collectCoverageSummaries(cwd) {
  const rows = [];
  const roots = [
    'packages',
    'apps',
    'examples/reference-app/packages',
    'examples/reference-app/apps',
  ];

  for (const root of roots) {
    const rootAbs = path.join(cwd, root);
    if (!fs.existsSync(rootAbs)) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(rootAbs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const summaryPath = path.join(rootAbs, entry.name, 'coverage', 'coverage-summary.json');
      if (!fs.existsSync(summaryPath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
        const total = parsed.total;
        if (!total) continue;
        rows.push({
          workspace: `${root}/${entry.name}`,
          lines: total.lines?.pct ?? null,
          statements: total.statements?.pct ?? null,
          functions: total.functions?.pct ?? null,
          branches: total.branches?.pct ?? null,
        });
      } catch {
        // Skip malformed coverage files
      }
    }
  }

  return rows.sort((a, b) => a.workspace.localeCompare(b.workspace));
}

function formatPct(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return 'N/A';
  return `${value.toFixed(1)}%`;
}

function checkIntegrityLive(cwd) {
  const scriptPath = path.join(__dirname, 'check-test-integrity.mjs');
  const res = spawnSync(process.execPath, [scriptPath, '--all'], {
    cwd,
    encoding: 'utf8',
  });
  return {
    status: res.status === 0 ? 'success' : 'failure',
    hasRedWarning: /\[RED WARNING\]/.test(res.stderr || ''),
  };
}

function buildMarkdown({ cwd, opts, e2eSummary, coverageRows, integrityCheck }) {
  const now = new Date().toISOString();
  const branch = process.env.GITHUB_REF_NAME || safeGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd) || 'unknown';
  const sha = (process.env.GITHUB_SHA || safeGit(['rev-parse', '--short', 'HEAD'], cwd) || 'unknown').slice(0, 12);

  const integrityResult = opts.gates.integrity || integrityCheck?.status || null;
  const e2eResult = opts.gates.e2e || e2eSummary?.inferredResult || null;

  const e2eNote = e2eSummary
    ? `${e2eSummary.expected} passed, ${e2eSummary.unexpected} failed, ${e2eSummary.flaky} flaky, ${e2eSummary.skipped} skipped (${e2eSummary.durationSec}s)`
    : '無本地 E2E JSON 摘要';

  const integrityNote = integrityCheck?.hasRedWarning
    ? '含標紅人工審查警告（詳見 CI / 終端輸出）'
    : '硬阻擋規則（skip/only/fixme/todo/xit/fit/空測試體/永真斷言/抑制註解）全數啟用';

  const lines = [
    '# 統一驗收交付報告（Acceptance Report）',
    '',
    `- **產出時間 (UTC)**：\`${now}\``,
    `- **分支 / Commit**：\`${branch}\` (\`${sha}\`)`,
    '',
    '## 1. 五道關卡執行結果（Five-Gate Status）',
    '',
    '| 關卡 | 驗證項目 | 狀態 | 備註 |',
    '|---|---|---|---|',
    `| \`integrity-guard\` | 防作弊與測試完整性守門 | ${formatStatus(integrityResult)} | ${integrityNote} |`,
    `| \`unit\` | Typecheck / Lint / Build / Unit / Script Tests | ${formatStatus(opts.gates.unit)} | 含 OpenAPI 漂移檢查與腳本回歸測試 |`,
    `| \`db\` | PostgreSQL + Flyway + RLS 隔離整合測試 | ${formatStatus(opts.gates.db)} | 非 superuser \`app_user\` + fail-closed |`,
    `| \`ui\` | Storybook 9 互動與元件級 A11y 測試 | ${formatStatus(opts.gates.ui)} | 零 Token 確定性 UI 驗證 |`,
    `| \`e2e\` | Playwright 核心流程 + 頁面級 A11y + 錯誤守門 | ${formatStatus(e2eResult)} | ${e2eNote} |`,
    '',
    '## 2. 防作弊與測試完整性狀態（Test Integrity Guard）',
    '',
    `- **防作弊檢查結果**：${formatStatus(integrityResult)}`,
    '- **硬阻擋項目（Exit 1）**：`.skip` / `.only` / `.fixme` / `.todo` / `xit` / `xtest` / `xdescribe` / `fit` / `fdescribe` / 空測試體 / 永真斷言 / 測試檔 `eslint-disable`、`@ts-ignore`、`@ts-nocheck`',
    '- **標紅警告項目（Exit 0，需人工簽核）**：同變更同時異動實作與測試檔（或 Storybook `play` 斷言）、測試檔新增被註解的 `// expect(`',
    '',
    '## 3. 覆蓋率摘要（Coverage Summary）',
    '',
  ];

  if (coverageRows.length > 0) {
    lines.push('| Workspace | Lines | Statements | Functions | Branches |');
    lines.push('|---|---|---|---|---|');
    for (const row of coverageRows) {
      lines.push(
        `| \`${row.workspace}\` | ${formatPct(row.lines)} | ${formatPct(row.statements)} | ${formatPct(row.functions)} | ${formatPct(row.branches)} |`,
      );
    }
  } else {
    lines.push('_尚無覆蓋率產物（可執行 `pnpm test:coverage` 產生 V8 `coverage-summary.json`）。_');
  }

  lines.push(
    '',
    '## 4. 批次結束人工必簽清單（Batch Sign-Off Checklist）',
    '',
    '- [ ] **CI 標紅測試檔變動**：已檢視同 PR 同時修改實作與測試檔／`play` 斷言／被註解 `// expect(` 的摘要，確認無降低測試強度。',
    '- [ ] **驗收條件與未驗證清單**：所有核心 AC 全數 `PASS`，無核心項目殘留 `未驗證`。',
    '- [ ] **Playwright 原生 HTML Report**：已檢視核心流程錄影與桌機（`1280×800`）／手機（`390×844`）截圖。',
    '- [ ] **Chrome Extension 手測（如適用）**：已於真實外部網站確認 MV3 `Load unpacked` 載入與 DOM 採集匯入正常。',
    '- [ ] **Flyway migration 與 RLS policy**：已審查 SQL 遷移腳本，確認非 superuser、`FORCE ROW LEVEL SECURITY` 與 fail-closed 未弱化。',
    '- [ ] **正式環境金鑰與計費骨架**：確認無寫死密鑰／憑證，且 `/api/billing/*` 預設關閉（回傳 `501` 或 `404`）。',
    '- [ ] **Core Schema 向下相容與 XSS 消毒**：確認舊檔與 Extension round-trip 通過，未放寬消毒規則或 `sandbox` 隔離。',
    '- [ ] **Extension `manifest.json` 權限**：確認僅維持最小權限（`activeTab`、`scripting`），未新增非必要權限。',
    '',
  );

  return lines.join('\n');
}

function main() {
  const cwd = process.cwd();
  const opts = parseArgs(process.argv.slice(2));
  const e2eSummary = readE2eSummary(cwd);
  const coverageRows = collectCoverageSummaries(cwd);
  const integrityCheck = !opts.gates.integrity && !opts.noExec ? checkIntegrityLive(cwd) : null;

  const markdown = buildMarkdown({ cwd, opts, e2eSummary, coverageRows, integrityCheck });

  if (!opts.noFile) {
    const absOutput = path.isAbsolute(opts.output) ? opts.output : path.join(cwd, opts.output);
    fs.mkdirSync(path.dirname(absOutput), { recursive: true });
    fs.writeFileSync(absOutput, markdown, 'utf8');
    console.log(`[OK] Acceptance report written to ${path.relative(cwd, absOutput)}`);
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
    console.log('[OK] Acceptance report appended to GITHUB_STEP_SUMMARY');
  }
}

main();
