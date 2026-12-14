/**
 * JUnit XML reporter (P0 #1).
 * Produces well-formed XML 1.0 compatible with GitHub Actions, GitLab CI,
 * Jenkins, CircleCI and Azure Pipelines.
 */

import { withFingerprints } from '../checks/fingerprint.mjs';

// XML 1.0 forbids C0 control characters other than \t (0x09), \n (0x0A), \r (0x0D).
function stripInvalidXmlChars(text) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code !== 0xfffe && code !== 0xffff)
    ) {
      out += text[i];
    }
  }
  return out;
}

/** Escape text for XML content and attribute values. */
export function escapeXml(value) {
  return stripInvalidXmlChars(String(value ?? ''))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function seconds(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '0.000';
  return (n / 1000).toFixed(3);
}

/**
 * Format a Front Test report object as JUnit XML.
 *
 * @param {{
 *   run?: { id?: string, target?: string, durationMs?: number, createdAt?: string },
 *   summary?: { ok?: boolean, totalIssues?: number },
 *   issues?: object[],
 *   pages?: { url: string, durationMs?: number }[]
 * }} report
 * @param {{ suiteName?: string }} [options]
 * @returns {string}
 */
export function formatJUnit(report = {}, options = {}) {
  const issues = withFingerprints(report.issues || []);
  const pages = Array.isArray(report.pages) ? report.pages : [];
  const run = report.run || {};
  const suiteName = options.suiteName || `front-test${run.target ? `: ${run.target}` : ''}`;

  // Group issues by page key
  const byPage = new Map();
  for (const p of pages) {
    if (p?.url && !byPage.has(p.url)) {
      byPage.set(p.url, { url: p.url, durationMs: p.durationMs ?? 0, issues: [] });
    }
  }
  for (const issue of issues) {
    const key = issue.page || '(general)';
    if (!byPage.has(key)) {
      byPage.set(key, { url: key, durationMs: 0, issues: [] });
    }
    byPage.get(key).issues.push(issue);
  }

  // Ensure at least one test case exists even for an empty clean run
  if (byPage.size === 0) {
    byPage.set(run.target || 'audit', { url: run.target || 'audit', durationMs: run.durationMs ?? 0, issues: [] });
  }

  const testcases = [];
  let totalFailures = 0;

  for (const entry of byPage.values()) {
    if (entry.issues.length === 0) {
      testcases.push(
        `    <testcase classname="${escapeXml(entry.url)}" name="page health check" time="${seconds(entry.durationMs)}" />`,
      );
      continue;
    }

    for (const issue of entry.issues) {
      totalFailures += 1;
      const ruleOrCat = issue.rule || issue.category || 'check';
      const vpSuffix = issue.viewport ? ` [${issue.viewport}]` : '';
      const name = `${ruleOrCat}${vpSuffix}: ${issue.message || 'Finding'}`;
      const details = [
        `ID: ${issue.id || '(unassigned)'}`,
        `Severity: ${issue.severity || 'minor'}`,
        `Category: ${issue.category || 'unknown'}`,
        issue.rule ? `Rule: ${issue.rule}` : null,
        `Fingerprint: ${issue.fingerprint}`,
        issue.page ? `Page: ${issue.page}` : null,
        issue.viewport ? `Viewport: ${issue.viewport}` : null,
        issue.evidence ? `Evidence: ${issue.evidence}` : null,
        issue.suggestion ? `Suggestion: ${issue.suggestion}` : null,
      ]
        .filter(Boolean)
        .join('\n');

      testcases.push(
        [
          `    <testcase classname="${escapeXml(entry.url)}" name="${escapeXml(name)}" time="0.000">`,
          `      <failure message="${escapeXml(issue.message || ruleOrCat)}" type="${escapeXml(issue.severity || 'minor')}">${escapeXml(details)}</failure>`,
          '    </testcase>',
        ].join('\n'),
      );
    }
  }

  const totalTests = testcases.length;
  const totalTime = seconds(run.durationMs ?? 0);
  const timestampAttr = run.createdAt ? ` timestamp="${escapeXml(run.createdAt)}"` : '';

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="front-test" tests="${totalTests}" failures="${totalFailures}" errors="0" time="${totalTime}">`,
    `  <testsuite name="${escapeXml(suiteName)}" tests="${totalTests}" failures="${totalFailures}" errors="0" skipped="0" time="${totalTime}"${timestampAttr}>`,
    ...testcases,
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n');
}
