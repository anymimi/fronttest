#!/usr/bin/env node
/**
 * Front Test CLI — report-only front-end testing.
 *
 * Front Test never modifies the project under test. Every output (run state,
 * reports, screenshots, generated test plans) lives in the Front Test
 * workspace: $FRONT_TEST_HOME or ~/.front-test.
 *
 * Exit codes: 0 = passed, 1 = issues found (failed), 2 = error / invalid usage.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { createAssistant, getAssistantStatus } from '../src/assistant/index.mjs';
import { VALID_FAIL_ON, VALID_THRESHOLD_SEVERITIES } from '../src/config.mjs';
import { cancelRun, diffRunReports, readRunReport, startProjectScan, startUrlAudit } from '../src/engine.mjs';
import { createT, detectLang } from '../src/i18n/index.mjs';
import { SEVERITIES } from '../src/issues.mjs';
import { exportFiles, resolveExportDir } from '../src/readonlyGuard.mjs';
import { formatMarkdownSummaryLocalized } from '../src/reporters/index.mjs';
import {
  cleanRuns,
  getHome,
  getRun,
  listRuns,
  readConfig,
  resolveArtifact,
  runDir,
} from '../src/workspace.mjs';

const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const EXIT = Object.freeze({ PASS: 0, ISSUES: 1, ERROR: 2 });

const VALUE_FLAGS = new Set([
  'lang',
  'config',
  'max-pages',
  'timeout',
  'sitemap',
  'urls',
  'diff',
  'fail-on',
  'out',
  'limit',
  'status',
  'type',
  'older-than',
  'keep',
  'port',
  'base',
  'message',
]);
const BOOL_FLAGS = new Set(['json', 'all', 'no-integrity', 'help', 'staged', 'step-summary']);
const ALLOWED_FAIL_ON = [...VALID_FAIL_ON, ...VALID_THRESHOLD_SEVERITIES];

class UsageError extends Error {
  constructor(key, vars) {
    super(key);
    this.key = key;
    this.vars = vars;
  }
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h') {
      flags.help = true;
    } else if (arg === '-m') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new UsageError('cli.errors.missingValue', { flag: '-m' });
      }
      flags.message = value;
      i += 1;
    } else if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    } else if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      const name = arg.slice(2, eq === -1 ? undefined : eq);
      if (VALUE_FLAGS.has(name)) {
        const value = eq === -1 ? argv[i + 1] : arg.slice(eq + 1);
        if (value === undefined || (eq === -1 && value.startsWith('--'))) {
          throw new UsageError('cli.errors.missingValue', { flag: `--${name}` });
        }
        flags[name] = value;
        if (eq === -1) i += 1;
      } else if (BOOL_FLAGS.has(name)) {
        flags[name] = true;
      } else {
        throw new UsageError('cli.errors.unknownFlag', { flag: arg });
      }
    } else {
      positionals.push(arg);
    }
  }
  return { flags, positionals };
}

/** Split leading global flags (`--lang x`, `--json`, `-h`) from the command. */
function splitCommand(argv) {
  const lead = [];
  let i = 0;
  while (i < argv.length && argv[i].startsWith('-')) {
    const arg = argv[i];
    if ((VALUE_FLAGS.has(arg.slice(2)) && !arg.includes('=')) || arg === '-m') {
      lead.push(arg, argv[i + 1]);
      i += 2;
    } else {
      lead.push(arg);
      i += 1;
    }
  }
  return { command: argv[i], rest: [...lead.filter((v) => v !== undefined), ...argv.slice(i + 1)] };
}

function intFlag(flags, name, { min = 0 } = {}) {
  if (flags[name] === undefined) return undefined;
  const n = Number(flags[name]);
  if (!Number.isInteger(n) || n < min) throw new UsageError('cli.errors.invalidNumber', { flag: `--${name}`, value: flags[name] });
  return n;
}

function safeConfig() {
  try {
    return readConfig();
  } catch {
    return null;
  }
}

function isHttpUrl(value) {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function out(text = '') {
  process.stdout.write(`${text}\n`);
}

function err(text = '') {
  process.stderr.write(`${text}\n`);
}

function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '-';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function statusExit(status) {
  if (status === 'passed') return EXIT.PASS;
  if (status === 'failed') return EXIT.ISSUES;
  return EXIT.ERROR;
}

function severityLine(t, bySeverity = {}) {
  return SEVERITIES.map((s) => `${t(`severity.${s}`)} ${bySeverity[s] || 0}`).join(' · ');
}

/* ------------------------------------------------------------------ */
/* run / plan                                                          */
/* ------------------------------------------------------------------ */

function printIssues(t, issues, limit = 10) {
  if (!issues || issues.length === 0) {
    out(`  ${t('cli.run.noIssues')}`);
    return;
  }
  for (const issue of issues.slice(0, limit)) {
    const where = [issue.page, issue.viewport ? t(`viewport.${issue.viewport}`) : null].filter(Boolean).join(' · ');
    out(`  [${t(`severity.${issue.severity}`)}] ${issue.message}${where ? `  (${where})` : ''}`);
    if (issue.evidence) out(`      ${t('report.evidence')}: ${issue.evidence.split('\n')[0].slice(0, 160)}`);
    if (issue.suggestion) out(`      ${t('report.suggestion')}: ${issue.suggestion}`);
  }
  if (issues.length > limit) out(`  ${t('cli.run.moreIssues', { count: issues.length - limit })}`);
}

function printRunResult(t, run, report) {
  out('');
  out(t('cli.run.heading'));
  out(`  ${t('report.runId')}: ${run.id}`);
  out(`  ${t('report.target')}: ${run.target}`);
  out(`  ${t('report.status')}: ${t(`status.${run.status}`)}`);
  out(`  ${t('report.duration')}: ${formatDuration(run.durationMs)}`);
  if (run.status === 'error') {
    out(`  ${t('cli.run.errorLabel')}: ${run.error?.message || '-'}`);
    return;
  }
  if (!report) return;
  const summary = report.summary;
  if (run.type === 'url') {
    out(`  ${t('report.pages')}: ${summary.pagesPassed}/${summary.pagesTotal}`);
  } else {
    out(`  ${t('report.framework')}: ${summary.framework} · ${t('report.routes')}: ${summary.routes} · APIs: ${summary.apis}`);
  }
  out(`  ${t('report.issues')}: ${summary.totalIssues} (${severityLine(t, summary.bySeverity)})`);
  if (report.diff && report.diff.summary) {
    out(`  ${t('report.diffAgainst')}: ${report.diff.baseRunId} — ${t('cli.diff.counts', report.diff.summary)}`);
  }
  out('');
  printIssues(t, report.issues);
  out('');
  const dir = runDir(run.id);
  out(t('cli.run.reports'));
  out(`  HTML:  ${path.join(dir, 'report.html')}`);
  out(`  JSON:  ${path.join(dir, 'report.json')}`);
  out(`  JUnit: ${path.join(dir, 'report.junit.xml')}`);
  out(`  SARIF: ${path.join(dir, 'report.sarif.json')}`);
  if (run.type === 'project') {
    out(`  ${t('cli.plan.planFile')}: ${path.join(dir, 'plan.md')}`);
    out(`  ${t('cli.plan.specFile')}: ${path.join(dir, 'generated.spec.ts')}`);
    out(`  ${t('cli.plan.copyHint')}`);
  }
  out(`  ${t('cli.run.reportOnly')}`);
}

async function executeRun(t, lang, flags, target, { planOnly = false } = {}) {
  if (!target) throw new UsageError('cli.errors.runTargetRequired');

  const url = isHttpUrl(target);
  if (planOnly && url) throw new UsageError('cli.errors.planNeedsDir');
  let projectDir = null;
  if (!url) {
    projectDir = path.resolve(process.cwd(), target);
    if (!fs.existsSync(projectDir) || !fs.statSync(projectDir).isDirectory()) {
      throw new UsageError('cli.errors.targetNotFound', { target: projectDir });
    }
  }
  const exportDir = flags.out ? resolveExportDir(path.resolve(process.cwd(), flags.out), projectDir) : null;
  const maxPages = intFlag(flags, 'max-pages', { min: 1 });
  const timeoutMs = intFlag(flags, 'timeout', { min: 1 });
  if (flags['fail-on'] !== undefined && !ALLOWED_FAIL_ON.includes(flags['fail-on'])) {
    throw new UsageError('cli.errors.invalidFailOn', { value: flags['fail-on'], allowed: ALLOWED_FAIL_ON.join('|') });
  }

  const onEvent = flags.json
    ? undefined
    : (event) => {
        if (event.type === 'progress' && event.message) err(`  … ${event.message}`);
        if (event.type === 'state' && event.status === 'running') err(t('cli.run.started', { id: event.runId }));
      };

  const started = url
    ? startUrlAudit(target, {
        lang,
        maxPages,
        timeoutMs,
        failOn: flags['fail-on'],
        configPath: flags.config ?? null,
        cwd: process.cwd(),
        sitemap: flags.sitemap ?? null,
        urlsFile: flags.urls ?? null,
        diffAgainst: flags.diff ?? null,
        onEvent,
      })
    : startProjectScan(projectDir, {
        lang,
        failOn: flags['fail-on'],
        configPath: flags.config ?? null,
        diffAgainst: flags.diff ?? null,
        integrity: planOnly ? false : !flags['no-integrity'],
        onEvent,
      });

  const onSigint = () => {
    err(t('cli.run.cancelling'));
    cancelRun(started.runId);
  };
  process.once('SIGINT', onSigint);
  const run = await started.done;
  process.removeListener('SIGINT', onSigint);

  const report = readRunReport(run.id);
  let exported = [];
  if (exportDir && run.status !== 'error' && run.status !== 'cancelled') {
    const files = (run.artifacts || []).map((a) => ({ absPath: resolveArtifact(run.id, a.path), relPath: a.path }));
    exported = exportFiles(exportDir, files, projectDir);
  }

  let stepSummaryWritten = false;
  if (flags['step-summary'] && report && process.env.GITHUB_STEP_SUMMARY) {
    const summaryPath = path.resolve(process.env.GITHUB_STEP_SUMMARY);
    const md = await formatMarkdownSummaryLocalized(report, { lang });
    fs.appendFileSync(summaryPath, `${md}\n`, 'utf8');
    stepSummaryWritten = true;
  }

  if (flags.json) {
    out(JSON.stringify({ run, report, exported, stepSummaryWritten }, null, 2));
  } else {
    printRunResult(t, run, report);
    if (exportDir) out(`  ${t('cli.run.exported', { count: exported.length, dir: exportDir })}`);
    if (stepSummaryWritten) out(`  ${t('cli.run.stepSummaryWritten')}`);
  }
  return statusExit(run.status);
}

/* ------------------------------------------------------------------ */
/* runs / show / diff / clean                                          */
/* ------------------------------------------------------------------ */

function commandRuns(t, flags) {
  const limit = intFlag(flags, 'limit', { min: 1 }) ?? 20;
  const runs = listRuns({ limit, status: flags.status, type: flags.type });
  if (flags.json) {
    out(JSON.stringify(runs, null, 2));
    return EXIT.PASS;
  }
  if (runs.length === 0) {
    out(t('cli.runs.empty'));
    out(t('cli.runs.home', { home: getHome() }));
    return EXIT.PASS;
  }
  out(t('cli.runs.heading', { count: runs.length, home: getHome() }));
  for (const run of runs) {
    const issues = run.summary
      ? `${run.summary.totalIssues} (${SEVERITIES.map((s) => run.summary.bySeverity?.[s] || 0).join('/')})`
      : '-';
    out(`  ${run.id}  ${t(`status.${run.status}`).padEnd(10)} ${t(`runType.${run.type}`).padEnd(8)} ${formatDuration(run.durationMs).padStart(8)}  ${t('cli.runs.issues')}: ${issues}  ${run.target}`);
  }
  out(t('cli.runs.legend'));
  return EXIT.PASS;
}

function commandShow(t, flags, id) {
  if (!id) throw new UsageError('cli.errors.runIdRequired');
  const run = getRun(id);
  if (!run) throw new UsageError('cli.errors.runNotFound', { id });
  const report = readRunReport(id);
  if (flags.json) {
    out(JSON.stringify({ run, report }, null, 2));
  } else {
    printRunResult(t, run, report);
  }
  return EXIT.PASS;
}

function commandDiff(t, flags, baseId, headId) {
  if (!baseId || !headId) throw new UsageError('cli.errors.diffArgsRequired');
  const diff = diffRunReports(baseId, headId);
  if (flags.json) {
    out(JSON.stringify(diff, null, 2));
    return EXIT.PASS;
  }
  out('');
  out(t('cli.diff.heading'));
  out(`  ${t('cli.diff.baseline')}: ${diff.baseRunId} (${diff.baseTarget})`);
  out(`  ${t('cli.diff.head')}:     ${diff.headRunId} (${diff.headTarget})`);
  out(`  ${t('cli.diff.counts', diff.summary)}`);
  out('');
  if (diff.new.length === 0 && diff.fixed.length === 0) {
    out(`  ${t('cli.diff.noChanges')}`);
    return EXIT.PASS;
  }
  if (diff.new.length > 0) {
    out(t('cli.diff.newSection', { count: diff.new.length }));
    printIssues(t, diff.new, 20);
    out('');
  }
  if (diff.fixed.length > 0) {
    out(t('cli.diff.fixedSection', { count: diff.fixed.length }));
    printIssues(t, diff.fixed, 20);
  }
  return EXIT.PASS;
}

function commandClean(t, flags) {
  const options = {};
  if (flags.all) options.all = true;
  const older = intFlag(flags, 'older-than', { min: 0 });
  if (older !== undefined) options.olderThanDays = older;
  const keep = intFlag(flags, 'keep', { min: 0 });
  if (keep !== undefined) options.keep = keep;
  const result = cleanRuns(options);
  if (flags.json) out(JSON.stringify(result, null, 2));
  else out(t('cli.clean.result', { deleted: result.deleted.length, kept: result.kept }));
  return EXIT.PASS;
}

/* ------------------------------------------------------------------ */
/* chat (optional, off-by-default, read-only BYOK AI assistant)        */
/* ------------------------------------------------------------------ */

async function commandChat(t, flags, lang, runId) {
  if (runId && !getRun(runId)) {
    throw new UsageError('cli.errors.runNotFound', { id: runId });
  }
  const status = await getAssistantStatus();
  if (!status.enabled) {
    if (flags.json) {
      out(JSON.stringify({ enabled: false, status, guide: t('cli.chat.disabledGuide') }, null, 2));
    } else {
      out(t('cli.chat.disabledHeading'));
      out(t('cli.chat.disabledReason', { reason: status.reason || 'disabled' }));
      out('');
      out(t('cli.chat.disabledGuide'));
    }
    return EXIT.PASS;
  }

  const assistant = createAssistant();
  const history = [];

  if (flags.message) {
    history.push({ role: 'user', content: flags.message });
    const res = await assistant.chat({ messages: history, runId, lang });
    if (flags.json) {
      out(JSON.stringify(res, null, 2));
    } else {
      out(res.reply);
      if (res.toolCalls.length > 0) {
        err(t('cli.chat.toolsUsed', { tools: res.toolCalls.map((c) => c.name).join(', ') }));
      }
      err(
        t('cli.chat.usage', {
          total: res.usage.totalTokens,
          input: res.usage.inputTokens,
          output: res.usage.outputTokens,
          session: res.usage.sessionTokens,
        }),
      );
    }
    return EXIT.PASS;
  }

  out(t('cli.chat.ready', { provider: status.provider, model: status.model }));
  if (runId) {
    const sum = await assistant.summary(runId);
    if (sum) {
      out(t('cli.chat.focusRun', { runId, status: t(`status.${sum.status}`), totalIssues: sum.summary?.totalIssues ?? 0 }));
    }
  }
  out(t('cli.chat.promptHint'));

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      let line;
      try {
        line = await rl.question('> ');
      } catch {
        break;
      }
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed === 'exit' || trimmed === 'quit' || trimmed === '/exit') break;
      history.push({ role: 'user', content: trimmed });
      const res = await assistant.chat({ messages: history, runId, lang });
      history.push({ role: 'assistant', content: res.reply });
      out('');
      out(res.reply);
      if (res.toolCalls.length > 0) {
        err(`  (${t('cli.chat.toolsUsed', { tools: res.toolCalls.map((c) => c.name).join(', ') })})`);
      }
      err(
        `  (${t('cli.chat.usage', {
          total: res.usage.totalTokens,
          input: res.usage.inputTokens,
          output: res.usage.outputTokens,
          session: res.usage.sessionTokens,
        })})`,
      );
      out('');
    }
  } finally {
    rl.close();
  }
  return EXIT.PASS;
}

/* ------------------------------------------------------------------ */
/* check / diagnose / ui                                               */
/* ------------------------------------------------------------------ */

function commandCheck(t, flags, dir) {
  const targetDir = path.resolve(process.cwd(), dir || '.');
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new UsageError('cli.errors.targetNotFound', { target: targetDir });
  }
  const args = flags.staged ? ['--staged'] : flags.base ? ['--base', flags.base] : ['--all'];
  const env = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY; // keep the scan strictly read-only
  err(t('cli.check.readOnly', { dir: targetDir }));
  const res = spawnSync(process.execPath, [path.join(TOOL_ROOT, 'scripts', 'check-test-integrity.mjs'), ...args], {
    cwd: targetDir,
    stdio: 'inherit',
    env,
  });
  if (res.error) {
    err(t('cli.errors.spawnFailed', { message: res.error.message }));
    return EXIT.ERROR;
  }
  if (res.status === 0) return EXIT.PASS;
  if (res.status === 1) return EXIT.ISSUES;
  return EXIT.ERROR;
}

function commandDiagnose(t, rawArgs) {
  const res = spawnSync(process.execPath, [path.join(TOOL_ROOT, 'scripts', 'playwright-diagnose.mjs'), ...rawArgs], {
    stdio: 'inherit',
  });
  if (res.error) {
    err(t('cli.errors.spawnFailed', { message: res.error.message }));
    return EXIT.ERROR;
  }
  return res.status ?? EXIT.ERROR;
}

function commandUi(t, flags, lang) {
  const dashboardDir = path.join(TOOL_ROOT, 'apps', 'dashboard');
  if (!fs.existsSync(path.join(dashboardDir, 'package.json'))) {
    throw new UsageError('cli.errors.uiMissing');
  }
  const port = intFlag(flags, 'port', { min: 1 }) ?? Number(process.env.DASHBOARD_PORT || 4180);
  out(t('cli.ui.starting', { url: `http://127.0.0.1:${port}`, home: getHome() }));
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const res = spawnSync(pnpmCmd, ['--filter', '@front-test/dashboard', 'start'], {
    cwd: TOOL_ROOT,
    stdio: 'inherit',
    env: { ...process.env, DASHBOARD_PORT: String(port), FRONT_TEST_LANG: lang },
  });
  if (res.error) {
    err(t('cli.errors.spawnFailed', { message: res.error.message }));
    return EXIT.ERROR;
  }
  return res.status ?? EXIT.PASS;
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */

function preScanLang(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--') break;
    if (argv[i] === '--lang') return argv[i + 1];
    if (argv[i].startsWith('--lang=')) return argv[i].slice('--lang='.length);
  }
  return undefined;
}

async function main(argv) {
  const lang = detectLang({ flag: preScanLang(argv), config: safeConfig() });
  const t = createT(lang);
  const { command, rest } = splitCommand(argv);

  if (command === 'diagnose') return commandDiagnose(t, rest);

  try {
    const { flags, positionals } = parseArgs(rest);
    if (!command || command === 'help' || flags.help) {
      out(t('cli.help'));
      return EXIT.PASS;
    }
    switch (command) {
      case 'run':
        return await executeRun(t, lang, flags, positionals[0]);
      case 'plan':
      case 'scan':
        return await executeRun(t, lang, flags, positionals[0] ?? '.', { planOnly: true });
      case 'runs':
        return commandRuns(t, flags);
      case 'show':
        return commandShow(t, flags, positionals[0]);
      case 'diff':
        return commandDiff(t, flags, positionals[0], positionals[1]);
      case 'clean':
        return commandClean(t, flags);
      case 'chat':
        return await commandChat(t, flags, lang, positionals[0]);
      case 'check':
        return commandCheck(t, flags, positionals[0]);
      case 'ui':
      case 'dashboard':
        return commandUi(t, flags, lang);
      default:
        throw new UsageError('cli.errors.unknownCommand', { command });
    }
  } catch (error) {
    if (error instanceof UsageError) {
      err(`[front-test] ${t(error.key, error.vars)}`);
      if (error.key === 'cli.errors.unknownCommand' || error.key === 'cli.errors.unknownFlag') err(t('cli.errors.seeHelp'));
      return EXIT.ERROR;
    }
    const code = error?.code;
    if (code === 'EINSIDETARGET') err(`[front-test] ${t('cli.errors.insideTarget', { message: error.message })}`);
    else if (code === 'EINVALIDURL') err(`[front-test] ${t('cli.errors.invalidUrl', { message: error.message })}`);
    else if (code === 'ECONFIGNOTFOUND' || code === 'ECONFIGINVALID' || code === 'ECONFIGREAD') {
      err(`[front-test] ${t('cli.errors.configError', { message: error.message })}`);
    } else if (code === 'ENORUN') err(`[front-test] ${t('cli.errors.runNotFound', { id: error.message })}`);
    else err(`[front-test] ${t('cli.errors.unexpected', { message: error instanceof Error ? error.message : String(error) })}`);
    return EXIT.ERROR;
  }
}

process.exitCode = await main(process.argv.slice(2));
