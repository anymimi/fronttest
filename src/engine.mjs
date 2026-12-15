/**
 * Front Test engine — orchestrates runs with explicit state management.
 *
 *   startUrlAudit(url, opts)    -> { runId, run, done }
 *   startProjectScan(dir, opts) -> { runId, run, done }
 *   diffRunReports(baseId, headId) -> diff result
 *
 * Both `start*` functions validate input synchronously (throwing EINVALIDURL /
 * ENOTDIR / EINSIDETARGET / ECONFIGNOTFOUND / ECONFIGINVALID / ENORUN), create
 * a `queued` run in the workspace, and return immediately. The work starts on
 * the next tick: queued → running → passed | failed | error (or cancelled).
 * `done` always RESOLVES with the final run record (it never rejects).
 *
 * Everything is persisted inside the run dir (<home>/runs/<id>/):
 * report.json, report.md, report.html, report.junit.xml, report.sarif.json
 * (+ screenshots/ for URL runs, plan.md + generated.spec.ts for project scans).
 * Nothing is ever written to the target project.
 */

import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPageChecks } from './checks/index.mjs';
import {
  evaluateThresholds,
  filterIssuesByConfig,
  loadConfig,
  VALID_FAIL_ON,
  VALID_THRESHOLD_SEVERITIES,
} from './config.mjs';
import { diffReports } from './diff.mjs';
import { discoverFromSitemap, discoverFromUrlsFile } from './discovery.mjs';
import { createT, DEFAULT_LANG, normalizeLang } from './i18n/index.mjs';
import {
  finalizeIssues,
  issuesFromProjectScan,
  issuesFromUrlAudit,
  parseIntegrityOutput,
  summarizeIssues,
} from './issues.mjs';
import { planProject } from './planner.mjs';
import { assertHomeOutsideTarget } from './readonlyGuard.mjs';
import { renderHtml, renderMarkdown } from './report.mjs';
import { formatJUnit, formatSarif } from './reporters/index.mjs';
import { runUrlAudit, validateAuditUrl } from './urlRunner.mjs';
import {
  createRun,
  getRun,
  registerArtifact,
  resolveArtifact,
  runDir,
  transitionRun,
  writeArtifact,
} from './workspace.mjs';

const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INTEGRITY_SCRIPT = path.join(TOOL_ROOT, 'scripts', 'check-test-integrity.mjs');

/** Global event bus: every run event is emitted here as 'event'. */
export const runEvents = new EventEmitter();
runEvents.setMaxListeners(0);

const active = new Map(); // runId -> AbortController

export function activeRunIds() {
  return Array.from(active.keys());
}

/** Request cancellation of a queued/running run started in this process. */
export function cancelRun(id) {
  const controller = active.get(id);
  if (!controller) return false;
  controller.abort();
  return true;
}

function makeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function emitter(runId, onEvent) {
  return (event) => {
    const payload = { runId, at: new Date().toISOString(), ...event };
    try {
      runEvents.emit('event', payload);
    } catch {
      // listeners must not break runs
    }
    if (typeof onEvent === 'function') {
      try {
        onEvent(payload);
      } catch {
        // ignore listener errors
      }
    }
  };
}

/** Read a run's persisted report.json, or null if absent. */
export function readRunReport(id) {
  try {
    const file = resolveArtifact(id, 'report.json');
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Diff two stored runs by stable issue fingerprint. */
export function diffRunReports(baseId, headId) {
  const baseRun = getRun(baseId);
  if (!baseRun) throw makeError('ENORUN', `Base run not found: ${String(baseId)}`);
  const headRun = getRun(headId);
  if (!headRun) throw makeError('ENORUN', `Head run not found: ${String(headId)}`);
  const baseReport = readRunReport(baseId);
  const headReport = readRunReport(headId);
  const diff = diffReports(baseReport, headReport);
  return {
    baseRunId: baseId,
    headRunId: headId,
    baseTarget: baseRun.target,
    headTarget: headRun.target,
    ...diff,
  };
}

function loadBaseReportIfRequested(diffAgainst) {
  if (!diffAgainst) return null;
  const baseRun = getRun(diffAgainst);
  if (!baseRun) throw makeError('ENORUN', `Base run not found for diff: ${String(diffAgainst)}`);
  return readRunReport(diffAgainst) || { issues: [] };
}

function applyFailOnOverrides(config, opts) {
  const effective = structuredClone(config);
  if (opts.failOn !== undefined && opts.failOn !== null) {
    if (VALID_FAIL_ON.includes(opts.failOn)) {
      effective.failOn = opts.failOn;
    } else if (VALID_THRESHOLD_SEVERITIES.includes(opts.failOn)) {
      effective.thresholds.severity = opts.failOn;
    }
  }
  if (opts.threshold !== undefined && VALID_THRESHOLD_SEVERITIES.includes(opts.threshold)) {
    effective.thresholds.severity = opts.threshold;
  }
  return effective;
}

function writeReports(runId, report, t) {
  writeArtifact(runId, 'report.json', report);
  writeArtifact(runId, 'report.md', renderMarkdown(report, t));
  writeArtifact(runId, 'report.html', renderHtml(report, t, { runDir: runDir(runId) }));
  writeArtifact(runId, 'report.junit.xml', formatJUnit(report));
  writeArtifact(runId, 'report.sarif.json', formatSarif(report));
}

/**
 * Shared lifecycle wrapper.
 * @param {object} run created run
 * @param {Function|undefined} onEvent
 * @param {(ctx: {emit: Function, signal: AbortSignal, t: Function}) => Promise<{status: string, summary: object}>} work
 */
function launch(run, onEvent, work) {
  const emit = emitter(run.id, onEvent);
  const controller = new AbortController();
  active.set(run.id, controller);
  const t = createT(run.lang);

  const done = (async () => {
    await new Promise((resolve) => setImmediate(resolve));
    try {
      if (controller.signal.aborted) {
        const final = transitionRun(run.id, 'cancelled');
        emit({ type: 'state', status: 'cancelled' });
        return final;
      }
      transitionRun(run.id, 'running');
      emit({ type: 'state', status: 'running' });
      const { status, summary } = await work({ emit, signal: controller.signal, t });
      if (controller.signal.aborted) throw makeError('ECANCELLED', 'Run cancelled');
      const final = transitionRun(run.id, status, { summary });
      emit({ type: 'state', status });
      return final;
    } catch (error) {
      const current = getRun(run.id);
      const cancelled = controller.signal.aborted || error?.code === 'ECANCELLED';
      const next = cancelled ? 'cancelled' : 'error';
      let final = current;
      if (current && !['passed', 'failed', 'error', 'cancelled'].includes(current.status)) {
        final = transitionRun(
          run.id,
          next,
          cancelled
            ? {}
            : {
                error: {
                  code: error?.code || 'EUNKNOWN',
                  message: error instanceof Error ? error.message : String(error),
                },
              },
        );
      }
      emit({
        type: 'state',
        status: final?.status || next,
        ...(cancelled ? {} : { message: error instanceof Error ? error.message : String(error) }),
      });
      return final;
    } finally {
      active.delete(run.id);
    }
  })().then((final) => {
    emit({ type: 'done', status: final?.status, run: final });
    return final;
  });

  return { runId: run.id, run, done };
}

function resolveLang(lang) {
  return normalizeLang(lang) || DEFAULT_LANG;
}

/* ------------------------------------------------------------------ */
/* URL audit                                                           */
/* ------------------------------------------------------------------ */

/**
 * @param {string} url
 * @param {{
 *   lang?: string,
 *   maxPages?: number,
 *   timeoutMs?: number,
 *   failOn?: string,
 *   threshold?: string,
 *   configPath?: string|null,
 *   cwd?: string,
 *   sitemap?: string|null,
 *   sitemapRewrite?: object|null,
 *   urlsFile?: string|null,
 *   seedUrls?: string[],
 *   diffAgainst?: string|null,
 *   onEvent?: (event: object) => void,
 * }} [opts]
 */
export function startUrlAudit(url, opts = {}) {
  const parsed = validateAuditUrl(url);
  const lang = resolveLang(opts.lang);
  const configCwd = opts.cwd || process.cwd();
  const loaded = loadConfig({ configPath: opts.configPath ?? null, cwd: configCwd });
  const effectiveConfig = applyFailOnOverrides(loaded.config, opts);
  const baseReport = loadBaseReportIfRequested(opts.diffAgainst ?? null);

  // Validate --urls file synchronously if provided
  let fileSeedUrls = [];
  if (opts.urlsFile) {
    fileSeedUrls = discoverFromUrlsFile(path.resolve(configCwd, opts.urlsFile), {
      baseUrl: parsed.origin,
      include: effectiveConfig.include,
      exclude: effectiveConfig.exclude,
    });
  }

  const maxPages =
    Number.isFinite(Number(opts.maxPages)) && Number(opts.maxPages) > 0
      ? Math.floor(Number(opts.maxPages))
      : loaded.found
        ? effectiveConfig.maxPages
        : 3;
  const timeoutMs =
    Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 20000;

  const options = {
    maxPages,
    timeoutMs,
    failOn: effectiveConfig.failOn,
    threshold: effectiveConfig.thresholds.severity,
    ...(loaded.path ? { configPath: loaded.path } : {}),
    ...(opts.sitemap ? { sitemap: opts.sitemap } : {}),
    ...(opts.urlsFile ? { urlsFile: opts.urlsFile } : {}),
    ...(opts.diffAgainst ? { diffAgainst: opts.diffAgainst } : {}),
  };
  const run = createRun({ type: 'url', target: parsed.toString(), options, lang });

  return launch(run, opts.onEvent, async ({ emit, signal, t }) => {
    const seedUrls = [...fileSeedUrls, ...(Array.isArray(opts.seedUrls) ? opts.seedUrls : [])];
    if (opts.sitemap) {
      emit({ type: 'progress', phase: 'discover', message: t('progress.discover') });
      const sitemapSource = /^https?:\/\//i.test(opts.sitemap)
        ? opts.sitemap
        : path.resolve(configCwd, opts.sitemap);
      const fromSitemap = await discoverFromSitemap(sitemapSource, {
        rewrite: opts.sitemapRewrite ?? null,
        include: effectiveConfig.include,
        exclude: effectiveConfig.exclude,
        maxUrls: maxPages,
      });
      seedUrls.push(...fromSitemap);
    }

    const result = await runUrlAudit(run.target, {
      outDir: runDir(run.id),
      maxPages,
      timeoutMs,
      seedUrls,
      include: effectiveConfig.include,
      exclude: effectiveConfig.exclude,
      externalLinks: effectiveConfig.externalLinks,
      auth: effectiveConfig.auth,
      viewports: effectiveConfig.viewports,
      signal,
      onProgress: (progress) => {
        if (progress.phase === 'launch') {
          emit({ type: 'progress', phase: 'launch', message: t('progress.launch') });
        } else if (progress.phase === 'page') {
          emit({
            type: 'progress',
            phase: 'page',
            url: progress.url,
            index: progress.index,
            total: progress.total,
            message: t('progress.page', { index: progress.index + 1, total: progress.total, url: progress.url }),
          });
        }
      },
    });

    for (const page of result.pages) {
      for (const rel of [page.screenshots?.desktop, page.screenshots?.mobile]) {
        if (rel && fs.existsSync(path.join(runDir(run.id), rel))) registerArtifact(run.id, rel);
      }
    }

    emit({ type: 'progress', phase: 'report', message: t('progress.report') });
    const baseIssues = issuesFromUrlAudit(result, t);
    const checkIssues = [];
    for (const collected of result.collectedPages || []) {
      checkIssues.push(
        ...runPageChecks(collected, {
          t,
          categories: effectiveConfig.thresholds.categories,
          externalLinks: effectiveConfig.externalLinks,
          includeServerErrors: false,
          includeDocumentStatus: false,
          idsByUrl: result.idsByUrl || {},
          performanceThresholds: effectiveConfig.thresholds.performance,
        }),
      );
    }

    const filtered = filterIssuesByConfig([...baseIssues, ...checkIssues], effectiveConfig);
    const issues = finalizeIssues(filtered);
    const diff = baseReport ? { baseRunId: opts.diffAgainst, ...diffReports(baseReport, { issues }) } : null;
    const evaluation = evaluateThresholds(issues, effectiveConfig, { diff });
    const status = evaluation.ok ? 'passed' : 'failed';
    const counts = summarizeIssues(issues);

    const summary = {
      ok: status === 'passed',
      ...counts,
      failOn: evaluation.failOn,
      threshold: evaluation.threshold,
      durationMs: result.durationMs,
      pagesTotal: result.summary.totalPages,
      pagesPassed: result.summary.passedPages,
      a11yEnabled: result.summary.a11yEnabled,
      ...(diff ? { diff: diff.summary } : {}),
    };
    const report = {
      schemaVersion: 1,
      generator: 'front-test',
      generatedAt: new Date().toISOString(),
      run: pickRun(getRun(run.id)),
      status,
      summary,
      issues,
      pages: result.pages,
      audit: result.summary,
      ...(diff ? { diff } : {}),
    };
    writeReports(run.id, report, t);
    return { status, summary };
  });
}

/* ------------------------------------------------------------------ */
/* Project scan                                                        */
/* ------------------------------------------------------------------ */

function runIntegrityScan(projectDir, signal) {
  return new Promise((resolve) => {
    const env = { ...process.env, NO_COLOR: '1' };
    delete env.GITHUB_STEP_SUMMARY; // the integrity script would append to it
    delete env.GITHUB_ACTIONS;
    delete env.FORCE_COLOR;
    const child = spawn(process.execPath, [INTEGRITY_SCRIPT, '--all'], {
      cwd: projectDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      signal,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => resolve({ exitCode: null, stdout, stderr, error: error.message }));
    child.on('close', (code) => resolve({ exitCode: code, stdout, stderr, error: null }));
  });
}

/**
 * Validate a project directory for scanning (sync). Returns the resolved path.
 */
export function validateProjectDir(dir) {
  const resolved = path.resolve(String(dir || '.'));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw makeError('ENOTDIR', `Target project directory does not exist: ${resolved}`);
  }
  assertHomeOutsideTarget(resolved);
  return resolved;
}

/**
 * @param {string} dir
 * @param {{
 *   lang?: string,
 *   integrity?: boolean,
 *   failOn?: string,
 *   threshold?: string,
 *   configPath?: string|null,
 *   diffAgainst?: string|null,
 *   onEvent?: (event: object) => void,
 * }} [opts]
 */
export function startProjectScan(dir, opts = {}) {
  const projectDir = validateProjectDir(dir);
  const lang = resolveLang(opts.lang);
  const loaded = loadConfig({ configPath: opts.configPath ?? null, cwd: projectDir });
  const effectiveConfig = applyFailOnOverrides(loaded.config, opts);
  const baseReport = loadBaseReportIfRequested(opts.diffAgainst ?? null);

  const options = {
    integrity: opts.integrity !== false,
    failOn: effectiveConfig.failOn,
    threshold: effectiveConfig.thresholds.severity,
    ...(loaded.path ? { configPath: loaded.path } : {}),
    ...(opts.diffAgainst ? { diffAgainst: opts.diffAgainst } : {}),
  };
  const run = createRun({ type: 'project', target: projectDir, options, lang });

  return launch(run, opts.onEvent, async ({ emit, signal, t }) => {
    emit({ type: 'progress', phase: 'plan', message: t('progress.plan') });
    const plan = planProject(projectDir, { lang });
    writeArtifact(run.id, 'plan.md', plan.planMarkdown);
    writeArtifact(run.id, 'generated.spec.ts', plan.generatedSpec);

    let integrity = null;
    if (options.integrity) {
      emit({ type: 'progress', phase: 'integrity', message: t('progress.integrity') });
      const res = await runIntegrityScan(projectDir, signal);
      if (signal.aborted) throw makeError('ECANCELLED', 'Run cancelled');
      if (res.error) throw makeError('EINTEGRITY', res.error);
      const parsed = parseIntegrityOutput(`${res.stdout}\n${res.stderr}`);
      integrity = { exitCode: res.exitCode, ...parsed };
      writeArtifact(run.id, 'integrity.txt', `${res.stdout}\n${res.stderr}`.trim() + '\n');
    }

    emit({ type: 'progress', phase: 'report', message: t('progress.report') });
    const rawIssues = issuesFromProjectScan(plan, integrity, t);
    const filtered = filterIssuesByConfig(rawIssues, effectiveConfig);
    const issues = finalizeIssues(filtered);
    const diff = baseReport ? { baseRunId: opts.diffAgainst, ...diffReports(baseReport, { issues }) } : null;
    const evaluation = evaluateThresholds(issues, effectiveConfig, { diff });
    const status = evaluation.ok ? 'passed' : 'failed';
    const counts = summarizeIssues(issues);

    const startedAt = Date.parse(getRun(run.id).startedAt);
    const summary = {
      ok: status === 'passed',
      ...counts,
      failOn: evaluation.failOn,
      threshold: evaluation.threshold,
      durationMs: Number.isFinite(startedAt) ? Date.now() - startedAt : null,
      framework: plan.framework,
      packageManager: plan.packageManager,
      routes: plan.routes.length,
      apis: plan.apiEndpoints.length,
      scannedFiles: plan.scannedFilesCount,
      integrityChecked: Boolean(integrity),
      ...(diff ? { diff: diff.summary } : {}),
    };
    const { planMarkdown: _md, generatedSpec: _spec, ...planData } = plan;
    const report = {
      schemaVersion: 1,
      generator: 'front-test',
      generatedAt: new Date().toISOString(),
      run: pickRun(getRun(run.id)),
      status,
      summary,
      issues,
      plan: { ...planData, artifacts: { plan: 'plan.md', spec: 'generated.spec.ts' } },
      integrity,
      ...(diff ? { diff } : {}),
    };
    writeReports(run.id, report, t);
    return { status, summary };
  });
}

function pickRun(run) {
  const { id, type, target, options, lang, createdAt, startedAt } = run;
  return { id, type, target, options, lang, createdAt, startedAt };
}
