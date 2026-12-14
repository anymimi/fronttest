/**
 * CI step-summary Markdown reporter (P0 #1, e.g. `$GITHUB_STEP_SUMMARY`).
 * Accepts an optional `t(key, vars)` translator, or resolves one via
 * `src/i18n/index.mjs` when available, with clean English fallbacks.
 */

import { withFingerprints } from '../checks/fingerprint.mjs';
import { SEVERITY_ORDER, tr } from '../checks/util.mjs';

function escapeMdCell(value) {
  return String(value ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .trim();
}

function summarize(issues) {
  const bySeverity = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0]));
  const byCategory = {};
  for (const issue of issues) {
    const sev = SEVERITY_ORDER.includes(issue.severity) ? issue.severity : 'minor';
    bySeverity[sev] += 1;
    const cat = issue.category || 'other';
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  }
  return { total: issues.length, bySeverity, byCategory };
}

/**
 * Resolve an optional translator from `src/i18n/index.mjs` if a `lang` is given
 * and the dictionary exists on disk. Never throws if i18n files are absent.
 */
async function resolveTranslator(options) {
  if (typeof options.t === 'function') return options.t;
  if (!options.lang) return null;
  try {
    const mod = await import('../i18n/index.mjs');
    if (typeof mod.createT === 'function') {
      // Probe dictionary loading; if JSON dict hasn't been created yet, fall back cleanly.
      mod.loadDictionary(options.lang);
      return mod.createT(options.lang);
    }
  } catch {
    // Fall back to built-in English strings via tr().
  }
  return null;
}

/**
 * Synchronously render a CI step-summary Markdown report.
 *
 * @param {{
 *   run?: { id?: string, type?: string, target?: string, status?: string, durationMs?: number },
 *   summary?: { ok?: boolean, totalIssues?: number, pagesTotal?: number, pagesPassed?: number },
 *   issues?: object[],
 *   diff?: { new?: object[], fixed?: object[], persisting?: object[] }
 * }} report
 * @param {{ t?: Function, maxIssues?: number, title?: string }} [options]
 * @returns {string}
 */
export function formatMarkdownSummary(report = {}, options = {}) {
  const { t = null, maxIssues = 30 } = options;
  const issues = withFingerprints(report.issues || []);
  const counts = summarize(issues);
  const run = report.run || {};
  const summary = report.summary || {};
  const passed = summary.ok !== undefined ? Boolean(summary.ok) : run.status === 'passed' || counts.total === 0;

  const statusText = passed
    ? tr(t, 'report.status.passed', null, 'PASSED')
    : tr(t, 'report.status.failed', null, 'FAILED');
  const heading = options.title || tr(t, 'report.md.heading', null, 'Front Test Summary');

  const lines = [];
  lines.push(`## ${heading} — ${statusText}`);
  lines.push('');

  // Metadata
  const metaRows = [];
  if (run.target) metaRows.push(`| ${tr(t, 'report.md.target', null, 'Target')} | \`${escapeMdCell(run.target)}\` |`);
  if (run.id) metaRows.push(`| ${tr(t, 'report.md.runId', null, 'Run ID')} | \`${escapeMdCell(run.id)}\` |`);
  if (summary.pagesTotal !== undefined) {
    metaRows.push(
      `| ${tr(t, 'report.md.pages', null, 'Pages')} | ${summary.pagesPassed ?? 0}/${summary.pagesTotal} |`,
    );
  }
  if (run.durationMs !== undefined) {
    metaRows.push(`| ${tr(t, 'report.md.duration', null, 'Duration')} | ${(Number(run.durationMs) / 1000).toFixed(2)}s |`);
  }
  metaRows.push(`| ${tr(t, 'report.md.totalIssues', null, 'Total Findings')} | **${counts.total}** |`);

  lines.push(`| ${tr(t, 'report.md.metric', null, 'Metric')} | ${tr(t, 'report.md.value', null, 'Value')} |`);
  lines.push('| --- | --- |');
  lines.push(...metaRows);
  lines.push('');

  // Severity table
  lines.push(`### ${tr(t, 'report.md.bySeverity', null, 'Findings by Severity')}`);
  lines.push('');
  lines.push('| Critical | Serious | Moderate | Minor |');
  lines.push('| ---: | ---: | ---: | ---: |');
  lines.push(
    `| ${counts.bySeverity.critical} | ${counts.bySeverity.serious} | ${counts.bySeverity.moderate} | ${counts.bySeverity.minor} |`,
  );
  lines.push('');

  // Optional category breakdown
  const catEntries = Object.entries(counts.byCategory).sort((a, b) => b[1] - a[1]);
  if (catEntries.length > 0) {
    lines.push(`### ${tr(t, 'report.md.byCategory', null, 'Findings by Category')}`);
    lines.push('');
    lines.push(`| ${tr(t, 'report.md.category', null, 'Category')} | ${tr(t, 'report.md.count', null, 'Count')} |`);
    lines.push('| --- | ---: |');
    for (const [cat, count] of catEntries) {
      lines.push(`| \`${escapeMdCell(cat)}\` | ${count} |`);
    }
    lines.push('');
  }

  // Optional diff summary
  if (report.diff && typeof report.diff === 'object') {
    const newCount = report.diff.new?.length ?? 0;
    const fixedCount = report.diff.fixed?.length ?? 0;
    const persistingCount = report.diff.persisting?.length ?? 0;
    lines.push(`### ${tr(t, 'report.md.diff', null, 'Comparison vs Baseline')}`);
    lines.push('');
    lines.push('| New | Fixed | Persisting |');
    lines.push('| ---: | ---: | ---: |');
    lines.push(`| ${newCount} | ${fixedCount} | ${persistingCount} |`);
    lines.push('');
  }

  // Issues list
  if (issues.length === 0) {
    lines.push(tr(t, 'report.md.noIssues', null, '_No issues detected._'));
    lines.push('');
  } else {
    lines.push(`### ${tr(t, 'report.md.findings', null, 'Findings')}`);
    lines.push('');
    lines.push(
      `| ${tr(t, 'report.md.severity', null, 'Severity')} | ${tr(t, 'report.md.category', null, 'Category')} | ${tr(t, 'report.md.page', null, 'Page')} | ${tr(t, 'report.md.message', null, 'Message')} | ${tr(t, 'report.md.fingerprint', null, 'Fingerprint')} |`,
    );
    lines.push('| --- | --- | --- | --- | --- |');
    const shown = issues.slice(0, maxIssues);
    for (const issue of shown) {
      const pageLabel = issue.page ? `\`${escapeMdCell(issue.page)}\`` : '-';
      lines.push(
        `| **${escapeMdCell(issue.severity)}** | \`${escapeMdCell(issue.category)}\` | ${pageLabel} | ${escapeMdCell(issue.message)} | \`${escapeMdCell(issue.fingerprint)}\` |`,
      );
    }
    if (issues.length > maxIssues) {
      lines.push('');
      lines.push(
        tr(
          t,
          'report.md.moreIssues',
          { count: issues.length - maxIssues },
          '_…and {count} more finding(s) omitted. See full JSON report for details._',
        ),
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Async variant that resolves `src/i18n` for `options.lang` automatically when
 * no `t` function was passed.
 */
export async function formatMarkdownSummaryLocalized(report = {}, options = {}) {
  const t = await resolveTranslator(options);
  return formatMarkdownSummary(report, { ...options, t });
}
