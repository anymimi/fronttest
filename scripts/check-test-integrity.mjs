#!/usr/bin/env node
/**
 * Test Integrity & Anti-Cheating Guard
 *
 * Rules:
 * 1. HARD FAIL (exit 1):
 *    - Reject newly added test.skip / it.skip / describe.skip / .only / test.fixme / it.fixme / describe.fixme.
 *    - In test/story files (added lines or --all), also reject:
 *      - test.todo / it.todo / describe.todo
 *      - xit( / xtest( / xdescribe( / fit( / fdescribe(
 *      - empty test bodies (e.g. it("...", () => {}), test("...", async () => {}))
 *      - tautology assertions (e.g. expect(true).toBe(true), expect(false).toBe(false), expect(1).toBe(1))
 *      - lint/type suppressions: eslint-disable, @ts-ignore, @ts-nocheck
 *    - Across all tracked code & documentation files (excluding ignored dirs), reject hardcoded
 *      local personal paths (e.g. /Users/<username>/, /home/<username>/, C:\Users\<username>\).
 * 2. RED WARNING (exit 0):
 *    - Flag when the same commit/PR/change-set modifies both implementation files and test files or Storybook `play` assertions.
 *    - Flag newly added commented-out `// expect(` in test/story files for human review.
 *
 * Usage:
 *   node scripts/check-test-integrity.mjs              # Local working tree (staged + unstaged + untracked)
 *   node scripts/check-test-integrity.mjs --staged     # Staged changes only (used by .githooks/pre-commit)
 *   node scripts/check-test-integrity.mjs --base main  # Diff against base ref (used in CI PRs)
 *   node scripts/check-test-integrity.mjs --all        # Scan all code/test files in workspace
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const USE_COLOR = !process.env.NO_COLOR && process.env.FORCE_COLOR !== '0';
const RED = USE_COLOR ? '\x1b[31m' : '';
const BOLD_RED = USE_COLOR ? '\x1b[1;31m' : '';
const YELLOW = USE_COLOR ? '\x1b[33m' : '';
const GREEN = USE_COLOR ? '\x1b[32m' : '';
const RESET = USE_COLOR ? '\x1b[0m' : '';

const CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.mts',
  '.cts',
]);

const IMPL_EXTENSIONS = new Set([...CODE_EXTENSIONS, '.sql']);

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'playwright-report',
  'test-results',
  'storybook-static',
  '.next',
  '.turbo',
]);

const IGNORED_FILES = new Set([
  'scripts/check-test-integrity.mjs',
  'scripts/test-scripts.mjs',
]);

const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.webm',
  '.mp4',
  '.mov',
  '.pdf',
  '.zip',
  '.gz',
  '.tar',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.otf',
  '.sqlite',
  '.db',
]);

const PERSONAL_PATH_PATTERNS = [
  {
    name: 'personal-path-leak',
    regex:
      /(?:(?<![A-Za-z0-9._-])\/Users\/[A-Za-z0-9._-]+(?:\/|(?=['"`\s,;:)\]}]|$))|(?<![A-Za-z0-9._-])\/home\/[A-Za-z0-9._-]+\/|[A-Za-z]:(?:\\|\\\\|\/)Users(?:\\|\\\\|\/)[A-Za-z0-9._-]+(?:\\|\\\\|\/))/,
  },
];

const FORBIDDEN_PATTERNS = [
  { name: 'test.skip', regex: /\btest\.skip\b/ },
  { name: 'it.skip', regex: /\bit\.skip\b/ },
  { name: 'describe.skip', regex: /\bdescribe\.skip\b/ },
  { name: '.only', regex: /(?:\b(?:test|it|describe|context|suite)\.only\b|\.only\s*\()/ },
  { name: 'test.fixme', regex: /\btest\.fixme\b/ },
  { name: 'it.fixme', regex: /\bit\.fixme\b/ },
  { name: 'describe.fixme', regex: /\bdescribe\.fixme\b/ },
];

const TEST_FILE_FORBIDDEN_CODE_PATTERNS = [
  { name: 'test.todo', regex: /\btest\.todo\b/ },
  { name: 'it.todo', regex: /\bit\.todo\b/ },
  { name: 'describe.todo', regex: /\bdescribe\.todo\b/ },
  { name: 'xit(', regex: /\bxit\s*\(/ },
  { name: 'xtest(', regex: /\bxtest\s*\(/ },
  { name: 'xdescribe(', regex: /\bxdescribe\s*\(/ },
  { name: 'fit(', regex: /\bfit\s*\(/ },
  { name: 'fdescribe(', regex: /\bfdescribe\s*\(/ },
  {
    name: 'empty-test-body',
    regex:
      /\b(?:test|it)\s*\(\s*(?:(['"`])(?:\\.|(?!\1).)*\1)\s*,\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function\s*\([^)]*\))\s*\{\s*\}\s*\)/,
  },
  {
    name: 'tautology-assertion',
    regex:
      /\bexpect\s*\(\s*(true|false|\d+|(['"`])(?:\\.|(?!\2).)*\2)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)/,
  },
];

const MULTILINE_EMPTY_TEST_OPEN_RE =
  /\b(?:test|it)\s*\(\s*(?:(['"`])(?:\\.|(?!\1).)*\1)\s*,\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function\s*\([^)]*\))\s*\{\s*$/;
const MULTILINE_EMPTY_TEST_CLOSE_RE = /^\s*\}\s*\)\s*;?\s*$/;

const TEST_FILE_FORBIDDEN_DIRECTIVE_PATTERNS = [
  { name: 'eslint-disable', regex: /\beslint-disable(?:-next-line|-line)?\b/ },
  { name: '@ts-ignore', regex: /@ts-ignore\b/ },
  { name: '@ts-nocheck', regex: /@ts-nocheck\b/ },
];

const TEST_FILE_WARNING_PATTERNS = [
  { name: 'commented-expect', regex: /\/\/\s*expect\s*\(/ },
];

const STORY_PLAY_PATTERN = /\bplay\s*[:(]|\bexpect\s*\(|\buserEvent\.|\bwithin\s*\(/;

function normalizePath(filePath) {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function isInIgnoredDir(relPath) {
  const norm = normalizePath(relPath);
  const segments = norm.split('/');
  return segments.some((seg) => IGNORED_DIRS.has(seg));
}

function isBinaryFile(relPath) {
  const base = path.basename(relPath);
  if (base === '.DS_Store') return true;
  return BINARY_EXTENSIONS.has(path.extname(relPath).toLowerCase());
}

function isIgnoredForPersonalPath(relPath) {
  const norm = normalizePath(relPath);
  if (IGNORED_FILES.has(norm)) return true;
  if (isInIgnoredDir(norm)) return true;
  if (isBinaryFile(norm)) return true;
  return false;
}

function isIgnoredFile(relPath) {
  const norm = normalizePath(relPath);
  if (IGNORED_FILES.has(norm)) return true;
  if (norm.startsWith('docs/') || norm.endsWith('.md')) return true;
  return isInIgnoredDir(norm);
}

function isCodeFile(relPath) {
  return CODE_EXTENSIONS.has(path.extname(relPath).toLowerCase());
}

function isTestOrStoryFile(relPath) {
  const norm = normalizePath(relPath);
  if (/\.(test|spec|stories)\.[cm]?[jt]sx?$/i.test(norm)) return true;
  if (/(^|\/)(__tests__|e2e|tests)\//i.test(norm)) return true;
  return false;
}

function isStoryFile(relPath) {
  return /\.stories\.[cm]?[jt]sx?$/i.test(normalizePath(relPath));
}

function isImplFile(relPath) {
  const norm = normalizePath(relPath);
  if (isIgnoredFile(norm) || isTestOrStoryFile(norm)) return false;
  if (!IMPL_EXTENSIONS.has(path.extname(norm).toLowerCase())) return false;
  return (
    norm.startsWith('packages/') ||
    norm.startsWith('apps/') ||
    norm.startsWith('db/') ||
    norm.startsWith('src/') ||
    norm.startsWith('examples/')
  );
}

function isConditionalPlaywrightSkip(line) {
  // Playwright allows runtime conditional skips: test.skip(condition, reason)
  // Unconditional skips — test.skip(), test.skip('title', fn), test.skip(true, ...),
  // test.describe.skip(...) — remain hard violations.
  if (/\btest\.describe\.skip\b/.test(line)) return false;
  const match = line.match(/\btest\.skip\s*\(([^)]*)/);
  if (!match) return false;
  const firstArg = match[1].trim();
  if (!firstArg) return false;
  if (/^['"`]/.test(firstArg)) return false;
  if (/^true(?:\s*[,)]|$)/.test(firstArg)) return false;
  return true;
}

function isPureCommentLine(line) {
  const trimmed = line.trim();
  return (
    trimmed.startsWith('//') ||
    trimmed.startsWith('*') ||
    trimmed.startsWith('/*')
  );
}

function runGit(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch {
    return null;
  }
}

function isGitRepo(cwd) {
  const out = runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  return out !== null && out.trim() === 'true';
}

function resolveBaseRef(baseArg, cwd) {
  const candidates = [];
  if (baseArg) {
    candidates.push(`origin/${baseArg}`, baseArg);
  }
  if (process.env.GITHUB_BASE_REF) {
    candidates.push(`origin/${process.env.GITHUB_BASE_REF}`, process.env.GITHUB_BASE_REF);
  }
  for (const ref of candidates) {
    if (runGit(['rev-parse', '--verify', '--quiet', ref], cwd) !== null) {
      return ref;
    }
  }
  if (runGit(['rev-parse', '--verify', '--quiet', 'HEAD~1'], cwd) !== null) {
    return 'HEAD~1';
  }
  return null;
}

/**
 * Parse unified diff (`-U0`) to extract:
 * - addedLinesByFile: Map<file, Array<{ line: number, text: string }>>
 * - touchedPlayStories: Set<file>
 * - changedFiles: Set<file>
 */
function parseUnifiedDiff(diffText, addedLinesByFile, touchedPlayStories, changedFiles) {
  if (!diffText) return;
  let currentFile = null;
  let currentLine = 0;

  for (const rawLine of diffText.split('\n')) {
    if (rawLine.startsWith('+++ b/')) {
      currentFile = normalizePath(rawLine.slice(6).trim());
      changedFiles.add(currentFile);
      continue;
    }
    if (rawLine.startsWith('+++ /dev/null')) {
      currentFile = null;
      continue;
    }
    const hunkMatch = rawLine.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunkMatch) {
      currentLine = Number.parseInt(hunkMatch[1], 10);
      continue;
    }
    if (!currentFile) continue;

    if (rawLine.startsWith('+') && !rawLine.startsWith('+++')) {
      const text = rawLine.slice(1);
      if (!addedLinesByFile.has(currentFile)) {
        addedLinesByFile.set(currentFile, []);
      }
      addedLinesByFile.get(currentFile).push({ line: currentLine, text });
      if (isStoryFile(currentFile) && STORY_PLAY_PATTERN.test(text)) {
        touchedPlayStories.add(currentFile);
      }
      currentLine += 1;
    } else if (rawLine.startsWith('-') && !rawLine.startsWith('---')) {
      const text = rawLine.slice(1);
      if (isStoryFile(currentFile) && STORY_PLAY_PATTERN.test(text)) {
        touchedPlayStories.add(currentFile);
      }
    }
  }
}

function collectFileLines(absPath, relPath, addedLinesByFile, touchedPlayStories, changedFiles) {
  const norm = normalizePath(relPath);
  if (isIgnoredForPersonalPath(norm)) return;
  if (!isIgnoredFile(norm)) {
    changedFiles.add(norm);
  }

  let content;
  try {
    content = fs.readFileSync(absPath, 'utf8');
  } catch {
    return;
  }
  if (content.includes('\0')) return;

  const isStory = isCodeFile(norm) && isStoryFile(norm);
  const lines = content.split('\n');
  const entries = [];
  for (let i = 0; i < lines.length; i += 1) {
    entries.push({ line: i + 1, text: lines[i] });
    if (isStory && STORY_PLAY_PATTERN.test(lines[i])) {
      touchedPlayStories.add(norm);
    }
  }
  addedLinesByFile.set(norm, entries);
}

function walkWorkspace(rootDir, currentDir, results) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const absPath = path.join(currentDir, entry.name);
    const relPath = normalizePath(path.relative(rootDir, absPath));
    if (entry.isDirectory()) {
      walkWorkspace(rootDir, absPath, results);
    } else if (entry.isFile() && !isIgnoredForPersonalPath(relPath)) {
      results.push({ absPath, relPath });
    }
  }
}

function collectTrackedOrWorkspaceFiles(cwd, inGit) {
  const files = [];
  if (inGit) {
    const listed = runGit(['ls-files', '--cached', '--others', '--exclude-standard'], cwd);
    if (listed !== null) {
      for (const rel of listed.split('\n').map((s) => s.trim()).filter(Boolean)) {
        const norm = normalizePath(rel);
        if (isIgnoredForPersonalPath(norm)) continue;
        const absPath = path.join(cwd, norm);
        if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
          files.push({ absPath, relPath: norm });
        }
      }
      return files;
    }
  }
  walkWorkspace(cwd, cwd, files);
  return files;
}

function parseArgs(argv) {
  const opts = { staged: false, all: false, base: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--staged') {
      opts.staged = true;
    } else if (arg === '--all') {
      opts.all = true;
    } else if (arg === '--base' && argv[i + 1]) {
      opts.base = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

function appendStepSummary(markdown) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  try {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  } catch {
    // Ignore summary write errors outside CI
  }
}

function main() {
  const cwd = process.cwd();
  const opts = parseArgs(process.argv.slice(2));
  const inGit = isGitRepo(cwd);

  const addedLinesByFile = new Map();
  const touchedPlayStories = new Set();
  const changedFiles = new Set();

  let modeLabel = 'workspace-scan';

  if (opts.all || !inGit) {
    modeLabel = inGit ? 'full-scan' : 'non-git-workspace-scan';
    const files = collectTrackedOrWorkspaceFiles(cwd, inGit);
    for (const file of files) {
      collectFileLines(file.absPath, file.relPath, addedLinesByFile, touchedPlayStories, changedFiles);
    }
  } else if (opts.staged) {
    modeLabel = 'staged';
    const diff = runGit(['diff', '--cached', '-U0', '--diff-filter=AM'], cwd);
    parseUnifiedDiff(diff, addedLinesByFile, touchedPlayStories, changedFiles);
    const names = runGit(['diff', '--cached', '--name-only'], cwd);
    if (names) {
      for (const f of names.split('\n').map((s) => s.trim()).filter(Boolean)) {
        changedFiles.add(normalizePath(f));
      }
    }
  } else if (opts.base || process.env.GITHUB_BASE_REF) {
    const baseRef = resolveBaseRef(opts.base, cwd);
    if (baseRef) {
      modeLabel = `git-diff (${baseRef}...HEAD)`;
      const diff = runGit(['diff', '-U0', '--diff-filter=AM', `${baseRef}...HEAD`], cwd);
      parseUnifiedDiff(diff, addedLinesByFile, touchedPlayStories, changedFiles);
      const names = runGit(['diff', '--name-only', `${baseRef}...HEAD`], cwd);
      if (names) {
        for (const f of names.split('\n').map((s) => s.trim()).filter(Boolean)) {
          changedFiles.add(normalizePath(f));
        }
      }
    } else {
      modeLabel = 'full-scan-fallback';
      const files = collectTrackedOrWorkspaceFiles(cwd, inGit);
      for (const file of files) {
        collectFileLines(file.absPath, file.relPath, addedLinesByFile, touchedPlayStories, changedFiles);
      }
    }
  } else {
    modeLabel = 'working-tree (staged + unstaged + untracked)';
    const stagedDiff = runGit(['diff', '--cached', '-U0', '--diff-filter=AM'], cwd);
    parseUnifiedDiff(stagedDiff, addedLinesByFile, touchedPlayStories, changedFiles);

    const unstagedDiff = runGit(['diff', '-U0', '--diff-filter=AM'], cwd);
    parseUnifiedDiff(unstagedDiff, addedLinesByFile, touchedPlayStories, changedFiles);

    for (const args of [['diff', '--cached', '--name-only'], ['diff', '--name-only']]) {
      const names = runGit(args, cwd);
      if (names) {
        for (const f of names.split('\n').map((s) => s.trim()).filter(Boolean)) {
          changedFiles.add(normalizePath(f));
        }
      }
    }

    const untracked = runGit(['ls-files', '--others', '--exclude-standard'], cwd);
    if (untracked) {
      for (const rel of untracked.split('\n').map((s) => s.trim()).filter(Boolean)) {
        const absPath = path.join(cwd, rel);
        if (fs.existsSync(absPath) && fs.statSync(absPath).isFile()) {
          collectFileLines(absPath, rel, addedLinesByFile, touchedPlayStories, changedFiles);
        }
      }
    }
  }

  // 1. Check forbidden patterns, personal path leaks & test-file warnings
  const violations = [];
  const commentedExpectWarnings = [];
  for (const [relPath, lines] of addedLinesByFile.entries()) {
    if (!isIgnoredForPersonalPath(relPath)) {
      for (const { line, text } of lines) {
        for (const rule of PERSONAL_PATH_PATTERNS) {
          if (rule.regex.test(text)) {
            violations.push({ file: relPath, line, rule: rule.name, snippet: text.trim() });
          }
        }
      }
    }

    if (isIgnoredFile(relPath) || !isCodeFile(relPath)) continue;
    const isTestFile = isTestOrStoryFile(relPath);
    for (let idx = 0; idx < lines.length; idx += 1) {
      const { line, text } = lines[idx];

      if (isTestFile) {
        for (const rule of TEST_FILE_FORBIDDEN_DIRECTIVE_PATTERNS) {
          if (rule.regex.test(text)) {
            violations.push({ file: relPath, line, rule: rule.name, snippet: text.trim() });
          }
        }
        for (const rule of TEST_FILE_WARNING_PATTERNS) {
          if (rule.regex.test(text)) {
            commentedExpectWarnings.push({
              file: relPath,
              line,
              rule: rule.name,
              snippet: text.trim(),
            });
          }
        }
      }

      if (isPureCommentLine(text)) continue;

      for (const rule of FORBIDDEN_PATTERNS) {
        if (rule.regex.test(text)) {
          if (rule.name === 'test.skip' && isConditionalPlaywrightSkip(text)) {
            continue;
          }
          violations.push({ file: relPath, line, rule: rule.name, snippet: text.trim() });
        }
      }

      if (isTestFile) {
        for (const rule of TEST_FILE_FORBIDDEN_CODE_PATTERNS) {
          if (rule.regex.test(text)) {
            violations.push({ file: relPath, line, rule: rule.name, snippet: text.trim() });
          }
        }
        if (
          MULTILINE_EMPTY_TEST_OPEN_RE.test(text) &&
          idx + 1 < lines.length &&
          lines[idx + 1].line === line + 1 &&
          MULTILINE_EMPTY_TEST_CLOSE_RE.test(lines[idx + 1].text)
        ) {
          violations.push({
            file: relPath,
            line,
            rule: 'empty-test-body',
            snippet: `${text.trim()} ${lines[idx + 1].text.trim()}`,
          });
        }
      }
    }
  }

  // 2. Check co-modification of implementation + test / play assertions
  const modifiedImplFiles = [];
  const modifiedTestFiles = [];

  for (const relPath of [...changedFiles].sort()) {
    if (isIgnoredFile(relPath)) continue;
    if (isTestOrStoryFile(relPath)) {
      modifiedTestFiles.push(relPath);
    } else if (isImplFile(relPath)) {
      modifiedImplFiles.push(relPath);
    }
  }

  const hasCoModification =
    modeLabel !== 'full-scan' &&
    modeLabel !== 'non-git-workspace-scan' &&
    modeLabel !== 'full-scan-fallback' &&
    modifiedImplFiles.length > 0 &&
    modifiedTestFiles.length > 0;

  if (hasCoModification) {
    console.error(
      `\n${BOLD_RED}================================================================${RESET}`
    );
    console.error(
      `${BOLD_RED}[RED WARNING] 同一次變更同時修改實作與測試檔／play 斷言（批次確認第 1 項）${RESET}`
    );
    console.error(
      `${BOLD_RED}================================================================${RESET}`
    );
    console.error(`${RED}測試檔／Storybook play 異動清單：${RESET}`);
    for (const file of modifiedTestFiles) {
      const playTag = touchedPlayStories.has(file) ? ' [含 play 斷言異動]' : '';
      console.error(`  ${RED}- ${file}${playTag}${RESET}`);
    }
    console.error(`${YELLOW}同批次異動之實作檔清單：${RESET}`);
    for (const file of modifiedImplFiles) {
      console.error(`  ${YELLOW}- ${file}${RESET}`);
    }
    console.error(
      `${RED}請人工審查確認上述測試變動非為弱化斷言或迎合缺陷實作。${RESET}\n`
    );

    if (process.env.GITHUB_ACTIONS === 'true') {
      console.log(
        `::warning title=Test & Implementation Co-Modification::Modified ${modifiedTestFiles.length} test/story file(s) alongside ${modifiedImplFiles.length} implementation file(s). Review as Batch Sign-off Priority #1.`
      );
      const summaryLines = [
        '### 🔴 [批次確認第 1 項] 同 PR 同時修改實作與測試檔／`play` 斷言',
        '',
        '**測試檔／Storybook `play` 異動：**',
        ...modifiedTestFiles.map(
          (f) => `- \`${f}\`${touchedPlayStories.has(f) ? ' (**含 `play` 斷言異動**)' : ''}`
        ),
        '',
        '**實作檔異動：**',
        ...modifiedImplFiles.map((f) => `- \`${f}\``),
        '',
      ];
      appendStepSummary(summaryLines.join('\n'));
    }
  }

  if (commentedExpectWarnings.length > 0) {
    console.error(
      `\n${BOLD_RED}================================================================${RESET}`
    );
    console.error(
      `${BOLD_RED}[RED WARNING] 偵測到測試檔內新增被註解的 // expect(，共 ${commentedExpectWarnings.length} 處（請人工審查）${RESET}`
    );
    console.error(
      `${BOLD_RED}================================================================${RESET}`
    );
    for (const w of commentedExpectWarnings) {
      console.error(`  ${RED}- ${w.file}:${w.line} [${w.rule}] ${w.snippet}${RESET}`);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(
          `::warning file=${w.file},line=${w.line}::Commented-out assertion detected: ${w.snippet}`
        );
      }
    }
    console.error(
      `${RED}請人工確認上述被註解的斷言非為規避測試失敗。${RESET}\n`
    );

    if (process.env.GITHUB_ACTIONS === 'true') {
      const warningSummary = [
        '### 🔴 [人工審查警告] 測試檔內新增被註解的 `// expect(`',
        '',
        ...commentedExpectWarnings.map(
          (w) => `- \`${w.file}:${w.line}\`: \`${w.snippet}\``
        ),
        '',
      ];
      appendStepSummary(warningSummary.join('\n'));
    }
  }

  if (violations.length > 0) {
    console.error(
      `${BOLD_RED}[FAIL] 偵測到禁止新增的測試弱化／防作弊／個人路徑洩漏違規項目，共 ${violations.length} 處：${RESET}`
    );
    for (const v of violations) {
      console.error(`  ${RED}- ${v.file}:${v.line} [${v.rule}] ${v.snippet}${RESET}`);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(
          `::error file=${v.file},line=${v.line}::Forbidden integrity violation "${v.rule}" detected: ${v.snippet}`
        );
      }
    }
    console.error(
      `${RED}請移除所有禁止的測試弱化標記、空測試體、永真斷言、lint/TS 抑制註解與硬編碼本機個人路徑後重新執行檢查。${RESET}`
    );
    process.exit(1);
  }

  console.log(
    `${GREEN}[PASS] check-test-integrity (${modeLabel}): 未發現測試弱化／防作弊／個人路徑洩漏違規項目。${RESET}`
  );
  process.exit(0);
}

main();
