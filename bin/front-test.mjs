#!/usr/bin/env node
/**
 * Front Test 通用前端測試工具 CLI
 * Universal Front Test CLI (pure Node ESM).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { planProject } from '../src/planner.mjs';
import { runUrlAudit } from '../src/urlRunner.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL_ROOT = path.resolve(__dirname, '..');

const VALID_AGENT_LOOPS = new Set(['claude', 'codex', 'vscode']);

const INIT_FILE_MAP = [
  {
    src: path.join('scripts', 'check-test-integrity.mjs'),
    dest: path.join('scripts', 'check-test-integrity.mjs'),
    executable: true,
  },
  {
    src: path.join('scripts', 'playwright-diagnose.mjs'),
    dest: path.join('scripts', 'playwright-diagnose.mjs'),
    executable: true,
  },
  {
    src: path.join('templates', 'pre-commit'),
    dest: path.join('.githooks', 'pre-commit'),
    executable: true,
  },
  {
    src: path.join('templates', 'ACCEPTANCE_TEMPLATE.md'),
    dest: path.join('docs', 'ACCEPTANCE_TEMPLATE.md'),
    executable: false,
  },
  {
    src: path.join('templates', 'e2e-fixtures.ts'),
    dest: path.join('e2e', 'fixtures.ts'),
    executable: false,
  },
];

function isHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function formatBadge(ok) {
  return ok ? '✅ PASS' : '❌ FAIL';
}

function printHelp() {
  const text = `
Front Test — 開箱即用前端自動測試引擎與可視化驗收 CLI
Standalone Zero-Config Frontend Auto-Testing Engine & CLI

用法 / Usage:
  front-test <command> [options]

核心指令 / Core Commands:
  run <url-or-dir> [--out <dir>] [--max-pages <n>] [--with-tests]
      一鍵自動測試！
      - 若輸入 http(s):// 網址：自動啟動 Playwright Chromium 健檢（HTTP < 400、零 pageerror、零 console.error、零 5xx/requestfailed、零破圖、桌機 1280×800 & 手機 390×844 零橫向溢出、WCAG A11y 與雙端截圖）。
      - 若輸入本機資料夾：自動執行 0 Token 靜態規劃（產出驗收條件與 Playwright 測試碼）＋防作弊守門檢查（加 --with-tests 可一併執行專案測試腳本）。

  plan [targetDir] [--out <dir>] [--agents=claude|codex|vscode]
      0 Token 靜態掃描專案（框架／路由／表單／API），免人工撰寫驗收條件，自動產出 front-test.plan.md 與 front-test.generated.spec.ts。
      若指定 --agents，將同步銜接 Playwright 1.56+ 官方 AI Test Agents（npx playwright init-agents --loop=<target>）。

  ui [targetDir]
      啟動 Front Test 可視化中控台（預設 http://127.0.0.1:4180），貼上網址或專案路徑即可一鍵自動測試。
      （dashboard [targetDir] 為相容別名 / alias of dashboard [targetDir]）

其他指令 / Additional Commands:
  dashboard [targetDir]
      啟動 Front Test 統一測試與驗收中控台（預設 http://127.0.0.1:4180），並鎖定目標專案。

  init <targetDir> [--force]
      一鍵將 Front Test 接入外部前端專案（複製防作弊腳本、診斷限額、pre-commit、驗收單範本與 Playwright 守門 Fixture）。

  check [targetDir]
      對目標專案執行完整測試防作弊檢查（check-test-integrity.mjs --all）。

  diagnose [...args]
      轉發參數至瀏覽器卡關診斷限額包裝器（scripts/playwright-diagnose.mjs）。

  report [targetDir] [...args]
      對目標專案產出統一驗收報告 Markdown（scripts/generate-acceptance-report.mjs）。

  --help, -h
      顯示本說明訊息 / Show this help message.

範例 / Examples:
  front-test run http://localhost:3000
  front-test run https://example.com --max-pages 5 --out ./audit-out
  front-test run ./your-app
  front-test plan ./your-app --agents=claude
  front-test ui ./your-app
  front-test init ./your-app
  front-test check ./your-app
`.trimStart();

  process.stdout.write(text);
}

function resolveExistingDirectory(rawDir) {
  const targetDir = path.resolve(process.cwd(), rawDir || '.');
  if (!fs.existsSync(targetDir)) {
    console.error(`[front-test] 錯誤：目標目錄不存在 / Target directory does not exist: ${targetDir}`);
    process.exit(1);
  }
  const stat = fs.statSync(targetDir);
  if (!stat.isDirectory()) {
    console.error(`[front-test] 錯誤：目標路徑不是目錄 / Target path is not a directory: ${targetDir}`);
    process.exit(1);
  }
  return targetDir;
}

function printPlanSummary(plan) {
  console.log('');
  console.log('=== Front Test 0-Token 自動規劃摘要 / Static Plan Summary ===');
  console.log(`專案目錄 / Project   : ${plan.projectDir}`);
  console.log(`偵測框架 / Framework : ${plan.framework}`);
  console.log(`套件管理 / Pkg Mgr   : ${plan.packageManager}`);
  console.log(`掃描檔案 / Files     : ${plan.scannedFilesCount}`);
  console.log(`偵測路由 / Routes    : ${plan.routes.length} (${plan.routes.slice(0, 8).join(', ')}${plan.routes.length > 8 ? ', ...' : ''})`);
  console.log(
    `互動元素 / UI        : ${plan.interactiveElements.forms} forms, ${plan.interactiveElements.buttons} buttons, ${plan.interactiveElements.testIds.length} data-testid, ${plan.interactiveElements.ariaLabels.length} aria-label`,
  );
  console.log(`偵測 API / APIs      : ${plan.apiEndpoints.length}`);
  if (plan.files.planPath) {
    console.log(`驗收計畫 / Plan MD   : ${plan.files.planPath}`);
  }
  if (plan.files.specPath) {
    console.log(`測試程式 / Spec TS   : ${plan.files.specPath}`);
  }
  console.log('');
}

function printUrlAuditSummary(result) {
  console.log('');
  console.log('=== Front Test 即時網址健檢報告 / Live URL Audit Report ===');
  console.log(`整體結果 / Overall   : ${formatBadge(result.ok)}`);
  console.log(`目標網址 / Target    : ${result.url}`);
  console.log(`耗時 / Duration      : ${result.durationMs} ms`);
  console.log(`掃描頁數 / Pages     : ${result.summary.passedPages}/${result.summary.totalPages} passed`);
  console.log('');

  for (const page of result.pages) {
    console.log(`${formatBadge(page.ok)}  ${page.url}  (HTTP ${page.status ?? 'ERR'})`);
    console.log(
      `   HTTP < 400: ${formatBadge(page.checks.httpStatus)} | pageerror: ${page.pageErrors.length} | console.error: ${page.consoleErrors.length} | 5xx: ${page.serverErrors.length} | reqFail: ${page.requestFailed.length}`,
    );
    console.log(
      `   Broken imgs: ${page.brokenImages.length} | Desktop overflow: ${page.overflow.desktop.hasOverflow ? '❌ YES' : '✅ NO'} | Mobile overflow: ${page.overflow.mobile.hasOverflow ? '❌ YES' : '✅ NO'} | A11y violations: ${page.a11yViolations.length}`,
    );
    if (page.navigationError) {
      console.log(`   Navigation error: ${page.navigationError}`);
    }
    if (page.pageErrors.length > 0) {
      console.log(`   Page errors: ${page.pageErrors.slice(0, 3).join(' | ')}`);
    }
    if (page.consoleErrors.length > 0) {
      console.log(`   Console errors: ${page.consoleErrors.slice(0, 3).join(' | ')}`);
    }
    if (page.serverErrors.length > 0) {
      console.log(`   Server 5xx: ${page.serverErrors.slice(0, 3).join(' | ')}`);
    }
    if (page.brokenImages.length > 0) {
      console.log(`   Broken images: ${page.brokenImages.slice(0, 3).join(' | ')}`);
    }
  }

  console.log('');
  console.log(`JSON 報告 / Report   : ${result.reportPath}`);
  if (result.screenshots.desktop) {
    console.log(`桌機截圖 / Desktop   : ${result.screenshots.desktop}`);
  }
  if (result.screenshots.mobile) {
    console.log(`手機截圖 / Mobile    : ${result.screenshots.mobile}`);
  }
  console.log('');
}

async function handleRun(args) {
  let target = null;
  let outDir = undefined;
  let maxPages = undefined;
  let withTests = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (arg === '--out') {
      outDir = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
    } else if (arg === '--max-pages') {
      maxPages = Number(args[i + 1]);
      i += 1;
    } else if (arg.startsWith('--max-pages=')) {
      maxPages = Number(arg.slice('--max-pages='.length));
    } else if (arg === '--with-tests') {
      withTests = true;
    } else if (!arg.startsWith('-') && target === null) {
      target = arg;
    } else {
      console.error(`[front-test] 未知參數 / Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  if (!target) {
    target = '.';
  }

  // Mode A: Live URL audit
  if (isHttpUrl(target)) {
    console.log(`[front-test] 正在執行即時網址健檢 / Auditing URL: ${target}`);
    try {
      const result = await runUrlAudit(target, { outDir, maxPages });
      printUrlAuditSummary(result);
      process.exit(result.ok ? 0 : 1);
    } catch (err) {
      console.error(`[front-test] 網址健檢失敗 / URL audit failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
  }

  // Mode B: Local project directory auto-plan + integrity guard (+ optional project unit tests)
  const targetDir = resolveExistingDirectory(target);
  console.log(`[front-test] 正在執行本機專案自動規劃與守門檢查 / Running project audit: ${targetDir}`);

  const plan = planProject(targetDir, { outDir, write: true });
  printPlanSummary(plan);

  const localScript = path.join(targetDir, 'scripts', 'check-test-integrity.mjs');
  const scriptPath = fs.existsSync(localScript)
    ? localScript
    : path.join(TOOL_ROOT, 'scripts', 'check-test-integrity.mjs');

  console.log('[front-test] 執行防作弊守門檢查 / Running test integrity guard...');
  const checkRes = spawnSync(process.execPath, [scriptPath, '--all'], {
    cwd: targetDir,
    stdio: 'inherit',
  });
  const integrityOk = checkRes.status === 0;

  let projectTestOk = true;
  let projectTestRan = false;
  if (withTests && plan.scripts.test) {
    projectTestRan = true;
    const pmCmd =
      process.platform === 'win32'
        ? `${plan.packageManager}.cmd`
        : plan.packageManager;
    console.log(`[front-test] 執行專案測試腳本 / Running ${plan.packageManager} run ${plan.scripts.test}...`);
    const testRes = spawnSync(pmCmd, ['run', plan.scripts.test], {
      cwd: targetDir,
      stdio: 'inherit',
    });
    projectTestOk = testRes.status === 0;
  }

  console.log('');
  console.log('=== Front Test 本機專案執行總結 / Project Run Summary ===');
  console.log(`自動規劃與產碼 / Plan & Spec : ✅ PASS (${plan.routes.length} routes)`);
  console.log(`防作弊守門 / Integrity Guard : ${formatBadge(integrityOk)}`);
  if (projectTestRan) {
    console.log(`專案測試 / Project Tests     : ${formatBadge(projectTestOk)} (${plan.scripts.test})`);
  } else if (plan.scripts.test) {
    console.log(`專案測試 / Project Tests     : ℹ️  偵測到 \`${plan.scripts.test}\`（加上 --with-tests 可一併執行）`);
  }
  console.log('');

  process.exit(integrityOk && projectTestOk ? 0 : 1);
}

function handlePlan(args) {
  let rawTargetDir = '.';
  let outDir = undefined;
  let agentsLoop = null;
  let targetAssigned = false;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (arg === '--out') {
      outDir = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--out=')) {
      outDir = arg.slice('--out='.length);
    } else if (arg === '--agents') {
      agentsLoop = args[i + 1] || '';
      i += 1;
    } else if (arg.startsWith('--agents=')) {
      agentsLoop = arg.slice('--agents='.length);
    } else if (!arg.startsWith('-') && !targetAssigned) {
      rawTargetDir = arg;
      targetAssigned = true;
    } else {
      console.error(`[front-test] 未知參數 / Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  if (agentsLoop !== null && !VALID_AGENT_LOOPS.has(agentsLoop)) {
    console.error(
      `[front-test] 不支援的 --agents 目標：${agentsLoop}（僅支援 claude | codex | vscode）`,
    );
    process.exit(1);
  }

  const targetDir = resolveExistingDirectory(rawTargetDir);
  const plan = planProject(targetDir, { outDir, write: true });
  printPlanSummary(plan);

  if (agentsLoop) {
    console.log(
      `[front-test] 正在銜接 Playwright 1.56+ 官方 AI Test Agents（Planner / Generator / Healer）：npx playwright init-agents --loop=${agentsLoop}`,
    );
    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const res = spawnSync(npxCmd, ['playwright', 'init-agents', `--loop=${agentsLoop}`], {
      cwd: targetDir,
      stdio: 'inherit',
    });
    if (res.error) {
      console.error(`[front-test] 無法執行 npx playwright init-agents: ${res.error.message}`);
      process.exit(1);
    }
    process.exit(res.status ?? 0);
  }

  process.exit(0);
}

function handleInit(args) {
  let force = false;
  let rawTargetDir = null;

  for (const arg of args) {
    if (arg === '--force' || arg === '-f') {
      force = true;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (!arg.startsWith('-') && rawTargetDir === null) {
      rawTargetDir = arg;
    } else {
      console.error(`[front-test] 未知參數 / Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  if (!rawTargetDir) {
    console.error('[front-test] 用法 / Usage: front-test init <targetDir> [--force]');
    process.exit(1);
  }

  const targetDir = path.resolve(process.cwd(), rawTargetDir);
  fs.mkdirSync(targetDir, { recursive: true });

  const copied = [];
  const skipped = [];

  for (const entry of INIT_FILE_MAP) {
    const srcPath = path.join(TOOL_ROOT, entry.src);
    const destPath = path.join(targetDir, entry.dest);

    if (!fs.existsSync(srcPath)) {
      console.error(`[front-test] 找不到來源範本檔案 / Missing source template: ${srcPath}`);
      process.exit(1);
    }

    if (fs.existsSync(destPath) && !force) {
      skipped.push(entry.dest);
      continue;
    }

    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    fs.copyFileSync(srcPath, destPath);
    if (entry.executable) {
      fs.chmodSync(destPath, 0o755);
    }
    copied.push(entry.dest);
  }

  console.log(`[front-test] 初始化目標專案 / Initialized target project: ${targetDir}`);
  if (copied.length > 0) {
    console.log(`[front-test] 已複製檔案 / Copied (${copied.length}):`);
    for (const file of copied) {
      console.log(`  + ${file}`);
    }
  }
  if (skipped.length > 0) {
    console.log(`[front-test] 已安全跳過既有檔案（加上 --force 可覆蓋）/ Skipped existing (${skipped.length}):`);
    for (const file of skipped) {
      console.log(`  - ${file}`);
    }
  }

  console.log('');
  console.log(`下一步 1 / Next 1: cd "${rawTargetDir}" && git config core.hooksPath .githooks`);
  console.log(`下一步 2 / Next 2: front-test dashboard "${rawTargetDir}"`);
}

function handleCheck(args) {
  let rawTargetDir = '.';
  const extraFlags = [];

  for (const arg of args) {
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (arg.startsWith('-')) {
      extraFlags.push(arg);
    } else if (rawTargetDir === '.') {
      rawTargetDir = arg;
    } else {
      extraFlags.push(arg);
    }
  }

  const targetDir = resolveExistingDirectory(rawTargetDir);
  const localScript = path.join(targetDir, 'scripts', 'check-test-integrity.mjs');
  const scriptPath = fs.existsSync(localScript)
    ? localScript
    : path.join(TOOL_ROOT, 'scripts', 'check-test-integrity.mjs');
  const scriptArgs = extraFlags.length > 0 ? extraFlags : ['--all'];

  const res = spawnSync(process.execPath, [scriptPath, ...scriptArgs], {
    cwd: targetDir,
    stdio: 'inherit',
  });

  if (res.error) {
    console.error(`[front-test] 執行失敗 / Failed to run check: ${res.error.message}`);
    process.exit(1);
  }
  process.exit(res.status ?? 1);
}

function handleDiagnose(args) {
  const scriptPath = path.join(TOOL_ROOT, 'scripts', 'playwright-diagnose.mjs');
  const res = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: process.cwd(),
    stdio: 'inherit',
  });

  if (res.error) {
    console.error(`[front-test] 執行失敗 / Failed to run diagnose: ${res.error.message}`);
    process.exit(1);
  }
  process.exit(res.status ?? 1);
}

function handleReport(args) {
  let rawTargetDir = '.';
  const extraArgs = [];
  let targetAssigned = false;

  for (const arg of args) {
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (!arg.startsWith('-') && !targetAssigned) {
      rawTargetDir = arg;
      targetAssigned = true;
    } else {
      extraArgs.push(arg);
    }
  }

  const targetDir = resolveExistingDirectory(rawTargetDir);
  const scriptPath = path.join(TOOL_ROOT, 'scripts', 'generate-acceptance-report.mjs');
  const res = spawnSync(process.execPath, [scriptPath, ...extraArgs], {
    cwd: targetDir,
    stdio: 'inherit',
  });

  if (res.error) {
    console.error(`[front-test] 執行失敗 / Failed to run report: ${res.error.message}`);
    process.exit(1);
  }
  process.exit(res.status ?? 1);
}

function handleDashboard(args) {
  let rawTargetDir = '.';
  for (const arg of args) {
    if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (!arg.startsWith('-')) {
      rawTargetDir = arg;
      break;
    }
  }

  const targetDir = resolveExistingDirectory(rawTargetDir);
  const port = process.env.DASHBOARD_PORT || '4180';
  console.log(`[front-test] 正在啟動中控台（http://127.0.0.1:${port}），目標專案：${targetDir}`);

  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const res = spawnSync(pnpmCmd, ['--filter', '@front-test/dashboard', 'start'], {
    cwd: TOOL_ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      DASHBOARD_PROJECT_DIR: targetDir,
    },
  });

  if (res.error) {
    console.error(`[front-test] 無法啟動中控台 / Failed to launch dashboard: ${res.error.message}`);
    process.exit(1);
  }
  process.exit(res.status ?? 0);
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];
  const rest = argv.slice(1);

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    process.exit(0);
  }

  switch (command) {
    case 'run':
      await handleRun(rest);
      break;
    case 'plan':
      handlePlan(rest);
      break;
    case 'ui':
    case 'dashboard':
      handleDashboard(rest);
      break;
    case 'init':
      handleInit(rest);
      break;
    case 'check':
      handleCheck(rest);
      break;
    case 'diagnose':
      handleDiagnose(rest);
      break;
    case 'report':
      handleReport(rest);
      break;
    default:
      console.error(`[front-test] 未知指令 / Unknown command: ${command}`);
      console.error('執行 `front-test --help` 查看可用指令 / Run `front-test --help` for usage.');
      process.exit(1);
  }
}

await main();
