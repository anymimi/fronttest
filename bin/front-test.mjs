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
import {
  formatEvidenceBundles,
  formatIssueEvidenceBundle,
  formatMarkdownSummaryLocalized,
  redactSensitiveText,
} from '../src/reporters/index.mjs';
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
  'severity',
  'prompt',
]);
const BOOL_FLAGS = new Set(['json', 'all', 'no-integrity', 'help', 'staged', 'step-summary', 'no-color', 'issues']);
const ALLOWED_FAIL_ON = [...VALID_FAIL_ON, ...VALID_THRESHOLD_SEVERITIES];

class UsageError extends Error {
  constructor(key, vars) {
    super(key);
    this.key = key;
    this.vars = vars;
  }
}

/* ------------------------------------------------------------------ */
/* Terminal styling & alignment helpers (respects --no-color/NO_COLOR) */
/* ------------------------------------------------------------------ */

function shouldUseColor(stream, flags) {
  if (flags?.['no-color'] || flags?.json) return false;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false;
  if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== '' && process.env.FORCE_COLOR !== '0') {
    return true;
  }
  if (process.env.TERM === 'dumb') return false;
  return Boolean(stream && stream.isTTY);
}

function createStyle(enabled) {
  const wrap = (code) => (text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : String(text));
  const bold = wrap('1');
  const dim = wrap('2');
  const red = wrap('31');
  const green = wrap('32');
  const yellow = wrap('33');
  const cyan = wrap('36');
  const boldRed = wrap('1;31');
  const boldGreen = wrap('1;32');
  const boldCyan = wrap('1;36');

  return {
    enabled,
    bold,
    dim,
    red,
    green,
    yellow,
    cyan,
    heading: boldCyan,
    label: dim,
    cmd: cyan,
    status(statusCode, text) {
      if (statusCode === 'passed') return boldGreen(text);
      if (statusCode === 'failed' || statusCode === 'error') return boldRed(text);
      if (statusCode === 'cancelled') return yellow(text);
      if (statusCode === 'running') return cyan(text);
      return dim(text);
    },
    severity(level, text) {
      if (level === 'critical') return boldRed(text);
      if (level === 'serious') return red(text);
      if (level === 'moderate') return yellow(text);
      return cyan(text);
    },
  };
}

const WIDE_CHAR_RE = /[\u1100-\u115F\u2E80-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]/;

function displayWidth(text) {
  let width = 0;
  for (const ch of String(text)) {
    width += WIDE_CHAR_RE.test(ch) ? 2 : 1;
  }
  return width;
}

function padRightVisible(plain, width, styled = plain) {
  const pad = Math.max(0, width - displayWidth(plain));
  return `${styled}${' '.repeat(pad)}`;
}

function padLeftVisible(plain, width, styled = plain) {
  const pad = Math.max(0, width - displayWidth(plain));
  return `${' '.repeat(pad)}${styled}`;
}

/* ------------------------------------------------------------------ */
/* Argument parsing                                                    */
/* ------------------------------------------------------------------ */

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

/** Split leading global flags (`--lang x`, `--json`, `--no-color`, `-h`) from the command. */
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
  return { command: argv[i], lead: lead.filter((v) => v !== undefined), tail: argv.slice(i + 1) };
}

function intFlag(flags, name, { min = 0 } = {}) {
  if (flags[name] === undefined) return undefined;
  const n = Number(flags[name]);
  if (!Number.isInteger(n) || n < min) throw new UsageError('cli.errors.invalidNumber', { flag: `--${name}`, value: flags[name] });
  return n;
}

function parseSeverityFilter(raw) {
  if (raw === undefined) return null;
  const parts = String(raw)
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) {
    throw new UsageError('cli.errors.invalidSeverity', { value: raw, allowed: SEVERITIES.join('|') });
  }
  for (const level of parts) {
    if (!SEVERITIES.includes(level)) {
      throw new UsageError('cli.errors.invalidSeverity', { value: raw, allowed: SEVERITIES.join('|') });
    }
  }
  return [...new Set(parts)];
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

function severitySummary(t, style, bySeverity = {}, totalIssues = 0) {
  const parts = SEVERITIES.map((level) => {
    const count = bySeverity[level] || 0;
    const text = `${t(`severity.${level}`)} ${count}`;
    return count > 0 ? style.severity(level, text) : style.dim(text);
  });
  return `${parts.join(style.dim(' · '))}  ${style.dim(t('cli.run.totalSuffix', { total: totalIssues }))}`;
}

/* ------------------------------------------------------------------ */
/* Progress & structured summary output                                */
/* ------------------------------------------------------------------ */

function createProgressReporter({ t, style, enabled, target }) {
  if (!enabled) return { onEvent: undefined };
  const startedAt = Date.now();
  const isTTY = Boolean(process.stderr.isTTY);

  const phaseText = (event) => {
    const base = event.phase ? t(`cli.phase.${event.phase}`) : '';
    if (event.phase === 'page' && Number.isInteger(event.index) && Number.isInteger(event.total)) {
      return `${base} ${event.index + 1}/${event.total}`;
    }
    return base || event.phase || 'run';
  };

  const onEvent = (event) => {
    if (event.type === 'state' && event.status === 'running') {
      if (isTTY) {
        err(`${style.cyan('▸')} ${style.bold(t('cli.run.started', { id: event.runId }))} ${style.dim(`(${target})`)}`);
      } else {
        err(`[front-test] ${t('cli.run.started', { id: event.runId })} (${target})`);
      }
      return;
    }
    if (event.type === 'progress' && event.message) {
      const badge = `[${phaseText(event)}]`;
      if (isTTY) {
        const elapsed = formatDuration(Date.now() - startedAt);
        err(`  ${style.cyan('•')} ${style.bold(badge)} ${event.message} ${style.dim(`(${elapsed})`)}`);
      } else {
        err(`[front-test] ${badge} ${event.message}`);
      }
    }
  };

  return { onEvent };
}

function printKeyValueRows(style, rows) {
  const labelWidth = Math.max(...rows.map(([label]) => displayWidth(label))) + 2;
  for (const [label, value] of rows) {
    out(`  ${padRightVisible(label, labelWidth, style.label(label))}${value}`);
  }
}

function printIssues(t, style, issues, { limit = 10, runId = null, emptyKey = 'cli.run.noIssues' } = {}) {
  if (!issues || issues.length === 0) {
    out(`  ${emptyKey === 'cli.run.noIssues' ? style.green(t(emptyKey)) : style.dim(t(emptyKey))}`);
    return;
  }
  const shown = issues.slice(0, limit);
  const numWidth = String(shown.length).length;
  for (let i = 0; i < shown.length; i += 1) {
    const issue = shown[i];
    const indexLabel = `${String(i + 1).padStart(numWidth, ' ')}.`;
    const idTag = issue.id ? `${style.dim(`[${issue.id}]`)} ` : '';
    const sevTag = style.severity(issue.severity, `[${t(`severity.${issue.severity}`)}]`);
    const safeMsg = redactSensitiveText(issue.message || '');
    out(`  ${style.dim(indexLabel)} ${idTag}${sevTag} ${style.bold(safeMsg)}`);

    const indent = ' '.repeat(numWidth + 4);
    const where = [issue.page ? redactSensitiveText(issue.page) : null, issue.viewport ? t(`viewport.${issue.viewport}`) : null]
      .filter(Boolean)
      .join(' · ');
    if (where) out(`${indent}${style.label(`${t('report.page')}:`)} ${where}`);
    if (issue.evidence) {
      const firstLine = redactSensitiveText(issue.evidence).split('\n')[0].slice(0, 160);
      out(`${indent}${style.label(`${t('report.evidence')}:`)} ${firstLine}`);
    }
    if (issue.suggestion) {
      out(`${indent}${style.label(`${t('report.suggestion')}:`)} ${redactSensitiveText(issue.suggestion)}`);
    }
  }
  if (issues.length > limit) {
    out(`  ${style.dim(t('cli.run.moreIssues', { count: issues.length - limit, runId: runId || '<runId>' }))}`);
  }
}

function printSummaryTable(t, style, run, report) {
  const rule = style.dim('─'.repeat(64));
  out('');
  out(style.heading(t('cli.run.summaryTitle')));
  out(rule);

  const exitCode = statusExit(run.status);
  const statusDisplay = `${style.status(run.status, t(`status.${run.status}`))} ${style.dim(t('cli.run.exitHint', { code: exitCode }))}`;
  const rows = [
    [t('report.runId'), style.bold(run.id)],
    [t('report.target'), run.target],
    [t('report.status'), statusDisplay],
    [t('report.duration'), formatDuration(run.durationMs)],
  ];

  if (run.status === 'error') {
    rows.push([t('cli.run.errorLabel'), style.red(run.error?.message || '-')]);
  } else if (report) {
    const summary = report.summary || {};
    if (run.type === 'url') {
      rows.push([t('report.pages'), `${summary.pagesPassed ?? 0}/${summary.pagesTotal ?? 0}`]);
    } else {
      rows.push([
        t('report.framework'),
        `${summary.framework || '-'} · ${t('report.routes')}: ${summary.routes ?? 0} · APIs: ${summary.apis ?? 0}`,
      ]);
    }
    rows.push([t('cli.run.severityBreakdown'), severitySummary(t, style, summary.bySeverity, summary.totalIssues ?? 0)]);
    if (report.diff && report.diff.summary) {
      rows.push([t('report.diffAgainst'), `${report.diff.baseRunId} — ${t('cli.diff.counts', report.diff.summary)}`]);
    }
  }

  printKeyValueRows(style, rows);
  out(rule);
}

function printNextSteps(t, style, run, report) {
  const issues = Array.isArray(report?.issues) ? report.issues : [];
  const entries = [];
  if (issues.length > 0) {
    entries.push([`front-test show ${run.id} --issues`, t('cli.run.nextShowIssues')]);
    if (issues[0].id) {
      entries.push([`front-test show ${run.id} --prompt ${issues[0].id}`, t('cli.run.nextPrompt', { id: issues[0].id })]);
    }
  } else {
    entries.push([`front-test show ${run.id}`, t('cli.run.nextShow')]);
  }
  entries.push([`front-test chat ${run.id}`, t('cli.run.nextChat')]);

  const cmdWidth = Math.max(...entries.map(([cmd]) => displayWidth(cmd))) + 3;
  out('');
  out(style.bold(t('cli.run.nextSteps')));
  for (const [cmd, desc] of entries) {
    out(`  ${padRightVisible(cmd, cmdWidth, style.cmd(cmd))}${style.dim(desc)}`);
  }
}

function printRunResult(t, style, run, report, { limit = 10, showNextSteps = true } = {}) {
  printSummaryTable(t, style, run, report);
  if (run.status === 'error' || !report) return;

  const issues = Array.isArray(report.issues) ? report.issues : [];
  out('');
  if (issues.length > 0) {
    out(style.bold(t('cli.run.topIssues', { shown: Math.min(issues.length, limit), total: issues.length })));
  }
  printIssues(t, style, issues, { limit, runId: run.id });

  out('');
  const dir = runDir(run.id);
  out(style.bold(t('cli.run.reports')));
  const reportRows = [
    ['HTML', path.join(dir, 'report.html')],
    ['JSON', path.join(dir, 'report.json')],
    ['MD', path.join(dir, 'report.md')],
    ['JUnit', path.join(dir, 'report.junit.xml')],
    ['SARIF', path.join(dir, 'report.sarif.json')],
  ];
  if (run.type === 'project') {
    reportRows.push([t('cli.plan.planFile'), path.join(dir, 'plan.md')]);
    reportRows.push([t('cli.plan.specFile'), path.join(dir, 'generated.spec.ts')]);
  }
  printKeyValueRows(style, reportRows);
  if (run.type === 'project') {
    out(`  ${style.dim(t('cli.plan.copyHint'))}`);
  }
  out(`  ${style.dim(t('cli.run.reportOnly'))}`);

  if (showNextSteps) {
    printNextSteps(t, style, run, report);
  }
}

/* ------------------------------------------------------------------ */
/* run / plan                                                          */
/* ------------------------------------------------------------------ */

async function executeRun(t, outStyle, errStyle, lang, flags, target, { planOnly = false } = {}) {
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
  const issueLimit = intFlag(flags, 'limit', { min: 1 }) ?? 10;
  if (flags['fail-on'] !== undefined && !ALLOWED_FAIL_ON.includes(flags['fail-on'])) {
    throw new UsageError('cli.errors.invalidFailOn', { value: flags['fail-on'], allowed: ALLOWED_FAIL_ON.join('|') });
  }

  const { onEvent } = createProgressReporter({
    t,
    style: errStyle,
    enabled: !flags.json,
    target: url ? target : projectDir,
  });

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
    err(errStyle.yellow(t('cli.run.cancelling')));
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
    printRunResult(t, outStyle, run, report, { limit: issueLimit, showNextSteps: true });
    if (exportDir) out(`  ${outStyle.green(t('cli.run.exported', { count: exported.length, dir: exportDir }))}`);
    if (stepSummaryWritten) out(`  ${outStyle.green(t('cli.run.stepSummaryWritten'))}`);
  }
  return statusExit(run.status);
}

/* ------------------------------------------------------------------ */
/* runs / show / diff / clean                                          */
/* ------------------------------------------------------------------ */

function printRunsTable(t, style, runs) {
  const idW = Math.max(displayWidth(t('cli.runs.colId')), ...runs.map((r) => displayWidth(r.id))) + 2;
  const statusW = Math.max(displayWidth(t('cli.runs.colStatus')), ...runs.map((r) => displayWidth(t(`status.${r.status}`)))) + 2;
  const typeW = Math.max(displayWidth(t('cli.runs.colType')), ...runs.map((r) => displayWidth(t(`runType.${r.type}`)))) + 2;
  const durW = Math.max(displayWidth(t('cli.runs.colDuration')), ...runs.map((r) => displayWidth(formatDuration(r.durationMs)))) + 2;
  const issueStrings = runs.map((r) =>
    r.summary ? `${r.summary.totalIssues} (${SEVERITIES.map((s) => r.summary.bySeverity?.[s] || 0).join('/')})` : '-',
  );
  const issW = Math.max(displayWidth(t('cli.runs.colIssues')), ...issueStrings.map((s) => displayWidth(s))) + 2;

  const header =
    '  ' +
    padRightVisible(t('cli.runs.colId'), idW, style.label(t('cli.runs.colId'))) +
    padRightVisible(t('cli.runs.colStatus'), statusW, style.label(t('cli.runs.colStatus'))) +
    padRightVisible(t('cli.runs.colType'), typeW, style.label(t('cli.runs.colType'))) +
    padLeftVisible(t('cli.runs.colDuration'), durW - 2, style.label(t('cli.runs.colDuration'))) +
    '  ' +
    padRightVisible(t('cli.runs.colIssues'), issW, style.label(t('cli.runs.colIssues'))) +
    style.label(t('cli.runs.colTarget'));
  out(header);
  out(`  ${style.dim('─'.repeat(Math.min(100, idW + statusW + typeW + durW + issW + 18)))}`);

  for (let i = 0; i < runs.length; i += 1) {
    const run = runs[i];
    const statusPlain = t(`status.${run.status}`);
    const typePlain = t(`runType.${run.type}`);
    const durPlain = formatDuration(run.durationMs);
    const issPlain = issueStrings[i];
    out(
      '  ' +
        padRightVisible(run.id, idW, style.bold(run.id)) +
        padRightVisible(statusPlain, statusW, style.status(run.status, statusPlain)) +
        padRightVisible(typePlain, typeW, typePlain) +
        padLeftVisible(durPlain, durW - 2, style.dim(durPlain)) +
        '  ' +
        padRightVisible(issPlain, issW, issPlain) +
        run.target,
    );
  }
}

function commandRuns(t, style, flags) {
  const limit = intFlag(flags, 'limit', { min: 1 }) ?? 20;
  const runs = listRuns({ limit, status: flags.status, type: flags.type });
  if (flags.json) {
    out(JSON.stringify(runs, null, 2));
    return EXIT.PASS;
  }
  if (runs.length === 0) {
    out(t('cli.runs.empty'));
    out(style.dim(t('cli.runs.home', { home: getHome() })));
    return EXIT.PASS;
  }
  out(style.heading(t('cli.runs.heading', { count: runs.length, home: getHome() })));
  out('');
  printRunsTable(t, style, runs);
  out('');
  out(style.dim(t('cli.runs.legend')));
  out(style.dim(t('cli.runs.nextHint', { cmd: `front-test show ${runs[0].id}` })));
  return EXIT.PASS;
}

function commandShow(t, style, flags, id) {
  if (!id) throw new UsageError('cli.errors.runIdRequired');
  const run = getRun(id);
  if (!run) throw new UsageError('cli.errors.runNotFound', { id });
  const severityFilter = parseSeverityFilter(flags.severity);
  const limit = intFlag(flags, 'limit', { min: 1 });
  const report = readRunReport(id);
  const allIssues = Array.isArray(report?.issues) ? report.issues : [];

  if (flags.prompt !== undefined) {
    const wanted = flags.prompt.trim();
    if (wanted.toLowerCase() === 'all') {
      const matching = severityFilter ? allIssues.filter((issue) => severityFilter.includes(issue.severity)) : allIssues;
      if (matching.length === 0) {
        if (flags.json) {
          out(JSON.stringify({ runId: run.id, target: run.target, count: 0, omitted: 0, truncated: false, prompt: '' }, null, 2));
        } else {
          out(t('cli.show.promptAllEmpty'));
        }
        return EXIT.PASS;
      }
      const bundle = formatEvidenceBundles(matching, { runId: run.id, target: run.target, t });
      if (flags.json) {
        out(
          JSON.stringify(
            {
              runId: run.id,
              target: run.target,
              count: bundle.included,
              omitted: bundle.omitted,
              truncated: bundle.truncated,
              prompt: bundle.markdown,
            },
            null,
            2,
          ),
        );
      } else {
        out(bundle.markdown);
      }
      return EXIT.PASS;
    }

    const issue = allIssues.find(
      (item) => (item.id && item.id.toLowerCase() === wanted.toLowerCase()) || item.fingerprint === wanted,
    );
    if (!issue) {
      throw new UsageError('cli.errors.issueNotFound', { id: wanted, runId: run.id });
    }
    const prompt = formatIssueEvidenceBundle(issue, {
      runId: run.id,
      target: run.target,
      includePromptInstruction: true,
      t,
    });
    if (flags.json) {
      out(
        JSON.stringify(
          {
            runId: run.id,
            target: run.target,
            issueId: issue.id,
            severity: issue.severity,
            fingerprint: issue.fingerprint,
            prompt,
          },
          null,
          2,
        ),
      );
    } else {
      out(prompt);
    }
    return EXIT.PASS;
  }

  if (flags.issues || severityFilter) {
    const filteredIssues = severityFilter ? allIssues.filter((issue) => severityFilter.includes(issue.severity)) : allIssues;
    const effectiveLimit = limit ?? filteredIssues.length;
    if (flags.json) {
      out(
        JSON.stringify(
          {
            run,
            report: report ? { ...report, issues: filteredIssues } : null,
            issues: filteredIssues.slice(0, effectiveLimit),
            totalMatching: filteredIssues.length,
            filter: { severity: severityFilter },
          },
          null,
          2,
        ),
      );
      return EXIT.PASS;
    }
    if (!report) {
      out(t('cli.show.noReport', { status: t(`status.${run.status}`) }));
      return EXIT.PASS;
    }
    out('');
    out(
      style.heading(
        t('cli.show.issuesHeading', {
          runId: run.id,
          shown: Math.min(filteredIssues.length, effectiveLimit),
          total: allIssues.length,
        }),
      ),
    );
    if (severityFilter) {
      out(style.dim(t('cli.show.severityFilter', { levels: severityFilter.map((s) => t(`severity.${s}`)).join(', ') })));
    }
    out(style.dim('─'.repeat(64)));
    printIssues(t, style, filteredIssues, {
      limit: effectiveLimit,
      runId: run.id,
      emptyKey: 'cli.show.noMatchingIssues',
    });
    if (filteredIssues.length > 0 && filteredIssues[0].id) {
      out('');
      out(style.dim(t('cli.show.promptHint', { cmd: `front-test show ${run.id} --prompt ${filteredIssues[0].id}` })));
    }
    return EXIT.PASS;
  }

  if (flags.json) {
    out(JSON.stringify({ run, report }, null, 2));
  } else {
    printRunResult(t, style, run, report, { limit: limit ?? 10, showNextSteps: true });
  }
  return EXIT.PASS;
}

function commandDiff(t, style, flags, baseId, headId) {
  if (!baseId || !headId) throw new UsageError('cli.errors.diffArgsRequired');
  const limit = intFlag(flags, 'limit', { min: 1 }) ?? 20;
  const diff = diffRunReports(baseId, headId);
  if (flags.json) {
    out(JSON.stringify(diff, null, 2));
    return EXIT.PASS;
  }
  out('');
  out(style.heading(t('cli.diff.heading')));
  out(style.dim('─'.repeat(64)));
  printKeyValueRows(style, [
    [t('cli.diff.baseline'), `${diff.baseRunId} (${diff.baseTarget})`],
    [t('cli.diff.head'), `${diff.headRunId} (${diff.headTarget})`],
    [t('report.result'), t('cli.diff.counts', diff.summary)],
  ]);
  out(style.dim('─'.repeat(64)));
  out('');
  if (diff.new.length === 0 && diff.fixed.length === 0) {
    out(`  ${style.green(t('cli.diff.noChanges'))}`);
    return EXIT.PASS;
  }
  if (diff.new.length > 0) {
    out(style.red(t('cli.diff.newSection', { count: diff.new.length })));
    printIssues(t, style, diff.new, { limit, runId: diff.headRunId });
    out('');
  }
  if (diff.fixed.length > 0) {
    out(style.green(t('cli.diff.fixedSection', { count: diff.fixed.length })));
    printIssues(t, style, diff.fixed, { limit, runId: diff.baseRunId });
  }
  return EXIT.PASS;
}

function commandClean(t, style, flags) {
  const options = {};
  if (flags.all) options.all = true;
  const older = intFlag(flags, 'older-than', { min: 0 });
  if (older !== undefined) options.olderThanDays = older;
  const keep = intFlag(flags, 'keep', { min: 0 });
  if (keep !== undefined) options.keep = keep;
  const result = cleanRuns(options);
  if (flags.json) out(JSON.stringify(result, null, 2));
  else out(style.green(t('cli.clean.result', { deleted: result.deleted.length, kept: result.kept })));
  return EXIT.PASS;
}

/* ------------------------------------------------------------------ */
/* chat (optional, off-by-default, read-only BYOK AI assistant)        */
/* ------------------------------------------------------------------ */

async function commandChat(t, outStyle, errStyle, flags, lang, initialRunId) {
  let currentRunId = initialRunId;
  if (currentRunId && !getRun(currentRunId)) {
    throw new UsageError('cli.errors.runNotFound', { id: currentRunId });
  }
  const status = await getAssistantStatus();
  if (!status.enabled) {
    if (flags.json) {
      out(JSON.stringify({ enabled: false, status, guide: t('cli.chat.disabledGuide') }, null, 2));
    } else {
      out(outStyle.bold(t('cli.chat.disabledHeading')));
      out(outStyle.dim(t('cli.chat.disabledReason', { reason: status.reason || 'disabled' })));
      out('');
      out(t('cli.chat.disabledGuide'));
    }
    return EXIT.PASS;
  }

  const assistant = createAssistant();
  const history = [];

  const printTurnMeta = (res, indent = '') => {
    if (res.toolCalls.length > 0) {
      const tools = res.toolCalls.map((c) => (c.ok ? c.name : `${c.name}(err)`)).join(', ');
      err(`${indent}${errStyle.cyan(t('cli.chat.readOnlyToolsUsed', { tools }))}`);
    }
    const estimated = res.usage.estimated ? t('cli.chat.estimatedTag') : '';
    const maxSession = res.budget?.maxSessionTokens ?? status.limits?.maxSessionTokens;
    if (maxSession) {
      err(
        `${indent}${errStyle.dim(
          t('cli.chat.usageWithBudget', {
            total: res.usage.totalTokens,
            estimated,
            input: res.usage.inputTokens,
            output: res.usage.outputTokens,
            session: res.usage.sessionTokens,
            maxSession,
          }),
        )}`,
      );
    } else {
      err(
        `${indent}${errStyle.dim(
          t('cli.chat.usage', {
            total: res.usage.totalTokens,
            input: res.usage.inputTokens,
            output: res.usage.outputTokens,
            session: res.usage.sessionTokens,
          }),
        )}`,
      );
    }
  };

  if (flags.message !== undefined) {
    history.push({ role: 'user', content: flags.message });
    const res = await assistant.chat({ messages: history, runId: currentRunId, lang });
    if (flags.json) {
      out(JSON.stringify(res, null, 2));
    } else {
      out(res.reply);
      printTurnMeta(res);
    }
    return EXIT.PASS;
  }

  out(outStyle.heading(t('cli.chat.ready', { provider: status.provider, model: status.model })));
  if (currentRunId) {
    const sum = await assistant.summary(currentRunId);
    if (sum) {
      out(
        outStyle.cyan(
          t('cli.chat.focusRun', {
            runId: currentRunId,
            status: t(`status.${sum.status}`),
            totalIssues: sum.summary?.totalIssues ?? 0,
          }),
        ),
      );
    }
  }
  out(outStyle.dim(t('cli.chat.promptHint')));

  const handleReplLine = async (rawLine) => {
    const trimmed = String(rawLine).trim();
    if (!trimmed) return true;
    if (trimmed === 'exit' || trimmed === 'quit' || trimmed === '/exit' || trimmed === '/quit') {
      out(outStyle.dim(t('cli.chat.bye')));
      return false;
    }
    if (trimmed === '/help' || trimmed === '/?') {
      out(t('cli.chat.replHelp'));
      return true;
    }
    if (trimmed === '/clear') {
      history.length = 0;
      assistant.resetSession();
      out(outStyle.dim(t('cli.chat.clearedHistory')));
      return true;
    }
    if (trimmed === '/usage') {
      const usage = assistant.sessionUsage();
      const maxSession = status.limits?.maxSessionTokens ?? '-';
      out(outStyle.dim(t('cli.chat.sessionUsage', { tokens: usage.totalTokens, maxSession, turns: usage.turns })));
      return true;
    }
    if (trimmed === '/runs') {
      const recent = listRuns({ limit: 10 });
      if (recent.length === 0) {
        out(t('cli.runs.empty'));
      } else {
        printRunsTable(t, outStyle, recent);
      }
      return true;
    }
    if (trimmed === '/run' || trimmed.startsWith('/run ')) {
      const arg = trimmed.slice(4).trim();
      if (!arg) {
        out(currentRunId ? t('cli.chat.currentRun', { runId: currentRunId }) : outStyle.dim(t('cli.chat.noFocusedRun')));
        return true;
      }
      if (arg === 'none' || arg === 'clear' || arg === '-') {
        currentRunId = undefined;
        out(outStyle.dim(t('cli.chat.clearedRun')));
        return true;
      }
      const targetRun = getRun(arg);
      if (!targetRun) {
        err(errStyle.red(`[front-test] ${t('cli.errors.runNotFound', { id: arg })}`));
        return true;
      }
      currentRunId = arg;
      const sum = await assistant.summary(currentRunId);
      const runStatus = sum?.status || targetRun.status;
      const totalIssues = sum?.summary?.totalIssues ?? targetRun.summary?.totalIssues ?? 0;
      out(
        outStyle.cyan(
          t('cli.chat.switchedRun', {
            runId: currentRunId,
            status: t(`status.${runStatus}`),
            totalIssues,
          }),
        ),
      );
      return true;
    }
    if (trimmed.startsWith('/')) {
      err(errStyle.yellow(t('cli.chat.unknownSlash', { command: trimmed.split(/\s+/)[0] })));
      return true;
    }

    history.push({ role: 'user', content: trimmed });
    try {
      const res = await assistant.chat({ messages: history, runId: currentRunId, lang });
      history.push({ role: 'assistant', content: res.reply });
      out('');
      out(res.reply);
      printTurnMeta(res, '  ');
      out('');
    } catch (chatErr) {
      history.pop();
      err(errStyle.red(t('cli.chat.turnError', { message: chatErr instanceof Error ? chatErr.message : String(chatErr) })));
    }
    return true;
  };

  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      for (;;) {
        const promptText = currentRunId ? `${outStyle.dim(`(${currentRunId})`)} > ` : '> ';
        let line;
        try {
          line = await rl.question(promptText);
        } catch {
          break;
        }
        const keepGoing = await handleReplLine(line);
        if (!keepGoing) break;
      }
    } finally {
      rl.close();
    }
  } else {
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    try {
      for await (const line of rl) {
        const keepGoing = await handleReplLine(line);
        if (!keepGoing) break;
      }
    } finally {
      rl.close();
    }
  }
  return EXIT.PASS;
}

/* ------------------------------------------------------------------ */
/* check / diagnose / ui                                               */
/* ------------------------------------------------------------------ */

function commandCheck(t, errStyle, flags, dir) {
  const targetDir = path.resolve(process.cwd(), dir || '.');
  if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    throw new UsageError('cli.errors.targetNotFound', { target: targetDir });
  }
  const args = flags.staged ? ['--staged'] : flags.base ? ['--base', flags.base] : ['--all'];
  const env = { ...process.env };
  delete env.GITHUB_STEP_SUMMARY; // keep the scan strictly read-only
  if (flags['no-color']) env.NO_COLOR = '1';
  err(errStyle.dim(t('cli.check.readOnly', { dir: targetDir })));
  const res = spawnSync(process.execPath, [path.join(TOOL_ROOT, 'scripts', 'check-test-integrity.mjs'), ...args], {
    cwd: targetDir,
    stdio: 'inherit',
    env,
  });
  if (res.error) {
    err(errStyle.red(t('cli.errors.spawnFailed', { message: res.error.message })));
    return EXIT.ERROR;
  }
  if (res.status === 0) return EXIT.PASS;
  if (res.status === 1) return EXIT.ISSUES;
  return EXIT.ERROR;
}

function stripLeadingGlobalFlags(lead) {
  const forwarded = [];
  let noColor = false;
  for (let i = 0; i < lead.length; i += 1) {
    const arg = lead[i];
    if (arg === '--lang') {
      i += 1;
      continue;
    }
    if (arg.startsWith('--lang=')) continue;
    if (arg === '--no-color') {
      noColor = true;
      continue;
    }
    forwarded.push(arg);
  }
  return { forwarded, noColor };
}

function commandDiagnose(t, errStyle, lead, tail) {
  const { forwarded, noColor } = stripLeadingGlobalFlags(lead);
  const env = { ...process.env };
  if (noColor) env.NO_COLOR = '1';
  const res = spawnSync(process.execPath, [path.join(TOOL_ROOT, 'scripts', 'playwright-diagnose.mjs'), ...forwarded, ...tail], {
    stdio: 'inherit',
    env,
  });
  if (res.error) {
    err(errStyle.red(t('cli.errors.spawnFailed', { message: res.error.message })));
    return EXIT.ERROR;
  }
  return res.status ?? EXIT.ERROR;
}

function commandUi(t, outStyle, errStyle, flags, lang) {
  const dashboardDir = path.join(TOOL_ROOT, 'apps', 'dashboard');
  if (!fs.existsSync(path.join(dashboardDir, 'package.json'))) {
    throw new UsageError('cli.errors.uiMissing');
  }
  const port = intFlag(flags, 'port', { min: 1 }) ?? Number(process.env.DASHBOARD_PORT || 4180);
  out(outStyle.heading(t('cli.ui.starting', { url: `http://127.0.0.1:${port}`, home: getHome() })));
  const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const env = { ...process.env, DASHBOARD_PORT: String(port), FRONT_TEST_LANG: lang };
  if (flags['no-color']) env.NO_COLOR = '1';
  const res = spawnSync(pnpmCmd, ['--filter', '@front-test/dashboard', 'start'], {
    cwd: TOOL_ROOT,
    stdio: 'inherit',
    env,
  });
  if (res.error) {
    err(errStyle.red(t('cli.errors.spawnFailed', { message: res.error.message })));
    return EXIT.ERROR;
  }
  return res.status ?? EXIT.PASS;
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */

function preScanGlobal(argv) {
  let lang;
  let noColor = false;
  let json = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') break;
    if (arg === '--lang') lang = argv[i + 1];
    else if (arg.startsWith('--lang=')) lang = arg.slice('--lang='.length);
    else if (arg === '--no-color') noColor = true;
    else if (arg === '--json') json = true;
  }
  return { lang, noColor, json };
}

async function main(argv) {
  const pre = preScanGlobal(argv);
  const lang = detectLang({ flag: pre.lang, config: safeConfig() });
  const t = createT(lang);
  const { command, lead, tail } = splitCommand(argv);
  const rest = [...lead, ...tail];
  const fallbackErrStyle = createStyle(shouldUseColor(process.stderr, { 'no-color': pre.noColor, json: pre.json }));

  if (command === 'diagnose') return commandDiagnose(t, fallbackErrStyle, lead, tail);

  try {
    const { flags, positionals } = parseArgs(rest);
    const outStyle = createStyle(shouldUseColor(process.stdout, flags));
    const errStyle = createStyle(shouldUseColor(process.stderr, flags));

    if (!command || command === 'help' || flags.help) {
      out(t('cli.help'));
      return EXIT.PASS;
    }
    switch (command) {
      case 'run':
        return await executeRun(t, outStyle, errStyle, lang, flags, positionals[0]);
      case 'plan':
      case 'scan':
        return await executeRun(t, outStyle, errStyle, lang, flags, positionals[0] ?? '.', { planOnly: true });
      case 'runs':
        return commandRuns(t, outStyle, flags);
      case 'show':
        return commandShow(t, outStyle, flags, positionals[0]);
      case 'diff':
        return commandDiff(t, outStyle, flags, positionals[0], positionals[1]);
      case 'clean':
        return commandClean(t, outStyle, flags);
      case 'chat':
        return await commandChat(t, outStyle, errStyle, flags, lang, positionals[0]);
      case 'check':
        return commandCheck(t, errStyle, flags, positionals[0]);
      case 'ui':
      case 'dashboard':
        return commandUi(t, outStyle, errStyle, flags, lang);
      default:
        throw new UsageError('cli.errors.unknownCommand', { command });
    }
  } catch (error) {
    if (error instanceof UsageError) {
      err(fallbackErrStyle.red(`[front-test] ${t(error.key, error.vars)}`));
      if (error.key === 'cli.errors.unknownCommand' || error.key === 'cli.errors.unknownFlag') {
        err(fallbackErrStyle.dim(t('cli.errors.seeHelp')));
      }
      return EXIT.ERROR;
    }
    const code = error?.code;
    if (code === 'EINSIDETARGET') err(fallbackErrStyle.red(`[front-test] ${t('cli.errors.insideTarget', { message: error.message })}`));
    else if (code === 'EINVALIDURL') err(fallbackErrStyle.red(`[front-test] ${t('cli.errors.invalidUrl', { message: error.message })}`));
    else if (code === 'ECONFIGNOTFOUND' || code === 'ECONFIGINVALID' || code === 'ECONFIGREAD') {
      err(fallbackErrStyle.red(`[front-test] ${t('cli.errors.configError', { message: error.message })}`));
    } else if (code === 'ENORUN') err(fallbackErrStyle.red(`[front-test] ${t('cli.errors.runNotFound', { id: error.message })}`));
    else err(fallbackErrStyle.red(`[front-test] ${t('cli.errors.unexpected', { message: error instanceof Error ? error.message : String(error) })}`));
    return EXIT.ERROR;
  }
}

process.exitCode = await main(process.argv.slice(2));
