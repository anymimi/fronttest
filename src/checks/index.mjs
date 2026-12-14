/**
 * Pure, deterministic, 0-token page checks barrel export.
 * All check functions accept collected page data and return normalized issues
 * with stable fingerprints (no browser, no network, no filesystem I/O).
 */

import { checkBrokenLinks, linksToVerify, resolveLink } from './brokenLinks.mjs';
import { FINGERPRINT_VERSION, fingerprintIssue, normalizeMessage, normalizeTarget, pagePath, withFingerprints } from './fingerprint.mjs';
import { decodeEntities, parseAttributes, parseHtml } from './html.mjs';
import { checkPerformance, extractPerformanceMetrics, PERFORMANCE_THRESHOLDS } from './performance.mjs';
import { checkSecurityHeaders, HSTS_MIN_MAX_AGE } from './securityHeaders.mjs';
import { checkSeo, SEO_DEFAULTS } from './seo.mjs';
import { isLocalHost, makeIssue, normalizeHeaders, safeUrl, SEVERITY_ORDER, tr, truncateText } from './util.mjs';

export {
  checkBrokenLinks,
  checkPerformance,
  checkSecurityHeaders,
  checkSeo,
  decodeEntities,
  extractPerformanceMetrics,
  FINGERPRINT_VERSION,
  fingerprintIssue,
  HSTS_MIN_MAX_AGE,
  isLocalHost,
  linksToVerify,
  makeIssue,
  normalizeHeaders,
  normalizeMessage,
  normalizeTarget,
  pagePath,
  parseAttributes,
  parseHtml,
  PERFORMANCE_THRESHOLDS,
  resolveLink,
  safeUrl,
  SEO_DEFAULTS,
  SEVERITY_ORDER,
  tr,
  truncateText,
  withFingerprints,
};

function severityRank(severity) {
  const idx = SEVERITY_ORDER.indexOf(severity);
  return idx === -1 ? SEVERITY_ORDER.length : idx;
}

/**
 * Run all (or selected) pure page checks on a single collected page object.
 * Parses HTML once and shares `dom` across checks.
 *
 * @param {object} page - Collected page data (`{ url, status, viewport, headers, html, resources, linkStatuses, performance }`).
 * @param {{
 *   t?: Function,
 *   categories?: Record<string, boolean>,
 *   externalLinks?: boolean,
 *   includeServerErrors?: boolean,
 *   includeDocumentStatus?: boolean,
 *   includeLocalhost?: boolean,
 *   idsByUrl?: Record<string, string[]|Set<string>>,
 *   performanceThresholds?: object,
 *   seo?: { maxTitleLength?: number, maxDescriptionLength?: number },
 * }} [options]
 */
export function runPageChecks(page, options = {}) {
  if (!page || !page.url) return [];
  const categories = options.categories || {};
  const enabled = (name) => categories[name] !== false;

  const dom = page.dom || (typeof page.html === 'string' && page.html.trim() ? parseHtml(page.html) : null);
  const sharedPage = dom ? { ...page, dom } : page;
  const issues = [];

  if (enabled('broken-link')) {
    issues.push(
      ...checkBrokenLinks(sharedPage, {
        t: options.t,
        externalLinks: options.externalLinks,
        includeServerErrors: options.includeServerErrors,
        includeDocumentStatus: options.includeDocumentStatus,
        idsByUrl: options.idsByUrl,
      }),
    );
  }
  if (enabled('seo')) {
    issues.push(
      ...checkSeo(sharedPage, {
        t: options.t,
        maxTitleLength: options.seo?.maxTitleLength,
        maxDescriptionLength: options.seo?.maxDescriptionLength,
      }),
    );
  }
  if (enabled('security')) {
    issues.push(
      ...checkSecurityHeaders(sharedPage, {
        t: options.t,
        includeLocalhost: options.includeLocalhost,
      }),
    );
  }
  if (enabled('performance')) {
    issues.push(
      ...checkPerformance(sharedPage, {
        t: options.t,
        thresholds: options.performanceThresholds,
      }),
    );
  }

  return issues
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
    .map((issue, idx) => ({
      ...issue,
      id: issue.id || `iss-${String(idx + 1).padStart(3, '0')}`,
    }));
}
