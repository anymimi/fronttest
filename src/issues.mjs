/**
 * Normalized issue schema shared by the CLI, reports, dashboard and assistant.
 *
 * Issue: {
 *   id: string,                      // stable within a run, e.g. "iss-001"
 *   severity: "critical" | "serious" | "moderate" | "minor",
 *   category: string,                // see CATEGORIES
 *   page: string | null,             // URL or project-relative file
 *   viewport: "desktop" | "mobile" | null,
 *   message: string,                 // localized, human readable
 *   evidence: string | null,         // raw observation (truncated)
 *   suggestion: string | null,       // localized TEXT advice only — never applied
 * }
 */

import { fingerprintIssue } from './checks/index.mjs';

export const SEVERITIES = Object.freeze(['critical', 'serious', 'moderate', 'minor']);
export const CATEGORIES = Object.freeze([
  'http',
  'js-error',
  'console',
  'network',
  'broken-image',
  'broken-link',
  'layout',
  'a11y',
  'seo',
  'security',
  'performance',
  'test-integrity',
  'testability',
]);

const MAX_EVIDENCE = 500;
const MAX_PER_KIND = 20;

export function severityRank(severity) {
  const index = SEVERITIES.indexOf(severity);
  return index === -1 ? SEVERITIES.length : index;
}

/** True when `severity` is at least as severe as `threshold`. */
export function meetsThreshold(severity, threshold = 'serious') {
  return severityRank(severity) <= severityRank(threshold);
}

function truncate(value) {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > MAX_EVIDENCE ? `${text.slice(0, MAX_EVIDENCE)}…` : text;
}

export function finalizeIssues(raw) {
  return sortIssues(raw).map((issue, index) => {
    const normalized = {
      id: `iss-${String(index + 1).padStart(3, '0')}`,
      severity: SEVERITIES.includes(issue.severity) ? issue.severity : 'minor',
      category: issue.category,
      page: issue.page ?? null,
      viewport: issue.viewport ?? null,
      message: issue.message,
      evidence: truncate(issue.evidence),
      suggestion: issue.suggestion ?? null,
      ...(issue.rule ? { rule: issue.rule } : {}),
      ...(issue.target ? { target: issue.target } : {}),
    };
    normalized.fingerprint = issue.fingerprint || fingerprintIssue(normalized);
    return normalized;
  });
}

function finalize(raw) {
  return finalizeIssues(raw);
}

function sortIssues(issues) {
  return [...issues].sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
}

function axeSeverity(impact) {
  return SEVERITIES.includes(impact) ? impact : 'moderate';
}

/**
 * Convert a runUrlAudit() result to normalized issues.
 * @param {object} result
 * @param {(key: string, vars?: object) => string} t
 */
export function issuesFromUrlAudit(result, t) {
  const raw = [];
  for (const page of result.pages || []) {
    const url = page.url;
    if (page.navigationError) {
      raw.push({ severity: 'critical', category: 'http', page: url, viewport: 'desktop', message: t('issue.navigation.message'), evidence: page.navigationError, suggestion: t('issue.navigation.suggestion') });
    } else if (page.status === null || page.status >= 400) {
      raw.push({ severity: 'critical', category: 'http', page: url, viewport: null, message: t('issue.http.message', { status: page.status ?? 'ERR' }), evidence: `HTTP ${page.status ?? 'ERR'} ${url}`, suggestion: t('issue.http.suggestion') });
    }
    for (const text of page.pageErrors.slice(0, MAX_PER_KIND)) {
      raw.push({ severity: 'serious', category: 'js-error', page: url, viewport: null, message: t('issue.pageError.message'), evidence: text, suggestion: t('issue.pageError.suggestion') });
    }
    for (const text of page.consoleErrors.slice(0, MAX_PER_KIND)) {
      raw.push({ severity: 'serious', category: 'console', page: url, viewport: null, message: t('issue.consoleError.message'), evidence: text, suggestion: t('issue.consoleError.suggestion') });
    }
    for (const text of page.serverErrors.slice(0, MAX_PER_KIND)) {
      raw.push({ severity: 'serious', category: 'network', page: url, viewport: null, message: t('issue.serverError.message'), evidence: text, suggestion: t('issue.serverError.suggestion') });
    }
    for (const text of page.requestFailed.slice(0, MAX_PER_KIND)) {
      raw.push({ severity: 'serious', category: 'network', page: url, viewport: null, message: t('issue.requestFailed.message'), evidence: text, suggestion: t('issue.requestFailed.suggestion') });
    }
    for (const src of page.brokenImages.slice(0, MAX_PER_KIND)) {
      raw.push({ severity: 'serious', category: 'broken-image', page: url, viewport: null, message: t('issue.brokenImage.message'), evidence: src, suggestion: t('issue.brokenImage.suggestion') });
    }
    for (const viewport of ['desktop', 'mobile']) {
      const overflow = page.overflow?.[viewport];
      if (overflow?.hasOverflow) {
        raw.push({
          severity: 'serious',
          category: 'layout',
          page: url,
          viewport,
          message: t('issue.overflow.message', { viewport: t(`viewport.${viewport}`) }),
          evidence: `scrollWidth=${overflow.scrollWidth} clientWidth=${overflow.clientWidth}`,
          suggestion: t('issue.overflow.suggestion'),
        });
      }
    }
    for (const violation of page.a11yViolations || []) {
      raw.push({
        severity: axeSeverity(violation.impact),
        category: 'a11y',
        page: url,
        viewport: 'desktop',
        message: t('issue.a11y.message', { rule: violation.id, description: violation.description }),
        evidence: [`${violation.nodesCount} node(s)`, ...(violation.targets || [])].join(' | '),
        suggestion: t('issue.a11y.suggestion', { help: violation.helpUrl || '' }),
      });
    }
  }
  return finalize(sortIssues(raw));
}

/**
 * Convert a project scan (plan + optional integrity scan) to normalized issues.
 * @param {object} plan planProject() result
 * @param {{violations: {file: string, line: number, rule: string, snippet: string}[], warnings: string[]}|null} integrity
 * @param {(key: string, vars?: object) => string} t
 */
export function issuesFromProjectScan(plan, integrity, t) {
  const raw = [];
  if (integrity) {
    for (const v of integrity.violations.slice(0, 200)) {
      raw.push({
        severity: 'serious',
        category: 'test-integrity',
        page: `${v.file}:${v.line}`,
        viewport: null,
        message: t('issue.integrity.message', { rule: v.rule }),
        evidence: v.snippet,
        suggestion: t('issue.integrity.suggestion'),
      });
    }
    for (const w of integrity.warnings.slice(0, 50)) {
      raw.push({ severity: 'minor', category: 'test-integrity', page: null, viewport: null, message: t('issue.integrityWarning.message'), evidence: w, suggestion: t('issue.integrityWarning.suggestion') });
    }
  }
  if (!plan.routesDetected) {
    raw.push({ severity: 'minor', category: 'testability', page: null, viewport: null, message: t('issue.noRoutes.message'), evidence: null, suggestion: t('issue.noRoutes.suggestion') });
  }
  if (plan.interactiveElements.testIds.length === 0 && (plan.interactiveElements.forms > 0 || plan.interactiveElements.buttons > 0)) {
    raw.push({ severity: 'minor', category: 'testability', page: null, viewport: null, message: t('issue.noTestIds.message'), evidence: `forms=${plan.interactiveElements.forms} buttons=${plan.interactiveElements.buttons}`, suggestion: t('issue.noTestIds.suggestion') });
  }
  if (plan.hasPackageJson && !plan.scripts.test) {
    raw.push({ severity: 'moderate', category: 'testability', page: 'package.json', viewport: null, message: t('issue.noTestScript.message'), evidence: null, suggestion: t('issue.noTestScript.suggestion') });
  }
  return finalize(sortIssues(raw));
}

/** Aggregate counts for run.summary. */
export function summarizeIssues(issues) {
  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
  const byCategory = {};
  for (const issue of issues) {
    bySeverity[issue.severity] = (bySeverity[issue.severity] || 0) + 1;
    byCategory[issue.category] = (byCategory[issue.category] || 0) + 1;
  }
  return { totalIssues: issues.length, bySeverity, byCategory };
}

/** Parse check-test-integrity.mjs output into structured violations/warnings. */
export function parseIntegrityOutput(text) {
  const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
  const clean = String(text || '').replace(ansi, '');
  const violations = [];
  const warnings = [];
  const lines = clean.split(/\r?\n/);
  let inWarning = false;
  for (const line of lines) {
    const match = line.match(/^\s+-\s+(.+?):(\d+)\s+\[([^\]]+)\]\s?(.*)$/);
    if (match && !inWarning) {
      violations.push({ file: match[1], line: Number(match[2]), rule: match[3], snippet: match[4].trim() });
      continue;
    }
    if (line.includes('[RED WARNING]')) {
      inWarning = true;
      warnings.push(line.replace(/^.*\[RED WARNING\]\s*/, '').trim());
      continue;
    }
    if (line.includes('[FAIL]') || line.includes('[PASS]')) inWarning = false;
    if (inWarning && line.trim() && warnings.length > 0) {
      warnings[warnings.length - 1] = `${warnings[warnings.length - 1]} ${line.trim()}`.slice(0, 500);
    }
  }
  return { violations, warnings };
}
