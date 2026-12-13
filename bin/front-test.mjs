#!/usr/bin/env node
/**
 * Front Test 通用前端測試工具 CLI
 * Universal Front Test CLI (pure Node ESM, zero external dependencies).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL_ROOT = path.resolve(__dirname, '..');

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

function printHelp() {
  const text = `
Front Test — 通用 0 Token 前端測試守門與可視化驗收 CLI
Universal Zero-Token Frontend Testing & Acceptance CLI

用法 / Usage:
  front-test <command> [options]

指令 / Commands:
  init <targetDir> [--force]
      一鍵將 Front Test 接入外部前端專案（複製防作弊腳本、診斷限額、pre-commit、驗收單範本與 Playwright 守門 Fixture）。
      Bootstrap Front Test into an external frontend project (skips existing files unless --force is passed).

  check [targetDir]
      對目標專案執行完整測試防作弊檢查（check-test-integrity.mjs --all）。
      Run full test integrity & anti-cheating check on targetDir (default: current directory).

  diagnose [...args]
      轉發參數至瀏覽器卡關診斷限額包裝器（scripts/playwright-diagnose.mjs）。
      Forward arguments to the bounded Playwright diagnostic wrapper.

  report [targetDir] [...args]
      對目標專案產出統一驗收報告 Markdown（scripts/generate-acceptance-report.mjs）。
      Generate the unified acceptance report for targetDir (default: current directory).

  dashboard [targetDir]
      啟動 Front Test 統一測試與驗收中控台（預設 http://127.0.0.1:4180），並鎖定目標專案。
      Start the Front Test Dashboard pointed at targetDir (default: current directory).

  --help, -h
      顯示本說明訊息 / Show this help message.

範例 / Examples:
  front-test init ../my-web-app
  front-test init ../my-web-app --force
  front-test check ../my-web-app
  front-test diagnose --session debug-1 --status
  front-test report ../my-web-app --no-exec
  front-test dashboard ../my-web-app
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

function main() {
  const argv = process.argv.slice(2);
  const command = argv[0];
  const rest = argv.slice(1);

  if (!command || command === '--help' || command === '-h' || command === 'help') {
    printHelp();
    process.exit(0);
  }

  switch (command) {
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
    case 'dashboard':
      handleDashboard(rest);
      break;
    default:
      console.error(`[front-test] 未知指令 / Unknown command: ${command}`);
      console.error('執行 `front-test --help` 查看可用指令 / Run `front-test --help` for usage.');
      process.exit(1);
  }
}

main();
