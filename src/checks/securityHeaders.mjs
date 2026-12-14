/**
 * Security headers + mixed content check. PURE: works on the main document's
 * response headers, the collected sub-resource list and the page HTML.
 *
 * Header checks are skipped for loopback hosts (dev servers) unless
 * `includeLocalhost` is set, and for error/redirect responses.
 */

import { parseHtml } from './html.mjs';
import { isLocalHost, makeIssue, normalizeHeaders, safeUrl, tr } from './util.mjs';

export const HSTS_MIN_MAX_AGE = 15552000; // 180 days

const ACTIVE_TYPES = new Set(['script', 'stylesheet', 'document', 'subdocument', 'iframe', 'frame', 'object', 'embed', 'fetch', 'xhr', 'font', 'websocket', 'eventsource', 'manifest', 'link', 'other']);

function cspDirective(policy, name) {
  for (const part of String(policy || '').split(';')) {
    const tokens = part.trim().split(/\s+/);
    if (tokens[0] && tokens[0].toLowerCase() === name) return tokens.slice(1).join(' ');
  }
  return null;
}

function metaHttpEquiv(dom, name) {
  const meta = dom.metas.find((m) => (m['http-equiv'] || '').toLowerCase() === name);
  return meta ? meta.content ?? '' : null;
}

/**
 * @param {{url: string, status?: number|null, viewport?: string|null, headers?: object,
 *   html?: string, dom?: object, resources?: {url: string, type?: string}[]}} page
 * @param {{t?: Function, includeLocalhost?: boolean}} [options]
 */
export function checkSecurityHeaders(page, options = {}) {
  const { t, includeLocalhost = false } = options;
  const issues = [];
  const pageUrl = safeUrl(page?.url);
  if (!pageUrl) return issues;
  const add = (issue) => issues.push(makeIssue({ category: 'security', page: page.url, viewport: page.viewport ?? null, ...issue }));
  const dom = page.dom || parseHtml(page.html || '');
  const https = pageUrl.protocol === 'https:';
  const local = isLocalHost(pageUrl.hostname);
  const okStatus = typeof page.status !== 'number' || (page.status >= 200 && page.status < 300);
  const headers = normalizeHeaders(page.headers);
  const haveHeaders = Object.keys(headers).length > 0;

  if (haveHeaders && okStatus && (!local || includeLocalhost)) {
    const csp = headers['content-security-policy'] ?? null;
    const cspMeta = metaHttpEquiv(dom, 'content-security-policy');
    const cspReportOnly = headers['content-security-policy-report-only'] ?? null;
    if (!csp && !cspMeta) {
      add({
        rule: cspReportOnly ? 'security/csp-report-only' : 'security/missing-csp',
        severity: cspReportOnly ? 'minor' : 'moderate',
        message: cspReportOnly
          ? tr(t, 'checks.security.cspReportOnly.message', null, 'Content-Security-Policy is only in report-only mode')
          : tr(t, 'checks.security.missingCsp.message', null, 'No Content-Security-Policy header'),
        evidence: cspReportOnly ? `content-security-policy-report-only: ${cspReportOnly}` : 'content-security-policy: (missing)',
        suggestion: tr(t, 'checks.security.missingCsp.suggestion', null, 'Define a Content-Security-Policy that restricts script, style and frame sources.'),
      });
    }

    if (https && !local) {
      const hsts = headers['strict-transport-security'] ?? null;
      const maxAgeMatch = hsts ? hsts.match(/max-age\s*=\s*"?(\d+)"?/i) : null;
      const maxAge = maxAgeMatch ? Number(maxAgeMatch[1]) : null;
      if (!hsts || maxAge === null || maxAge === 0) {
        add({
          rule: 'security/missing-hsts',
          severity: 'moderate',
          message: tr(t, 'checks.security.missingHsts.message', null, 'HTTPS page without a valid Strict-Transport-Security header'),
          evidence: hsts ? `strict-transport-security: ${hsts}` : 'strict-transport-security: (missing)',
          suggestion: tr(t, 'checks.security.missingHsts.suggestion', null, 'Send Strict-Transport-Security: max-age=31536000; includeSubDomains.'),
        });
      } else if (maxAge < HSTS_MIN_MAX_AGE) {
        add({
          rule: 'security/weak-hsts',
          severity: 'minor',
          message: tr(t, 'checks.security.weakHsts.message', null, 'Strict-Transport-Security max-age is shorter than 180 days'),
          evidence: `strict-transport-security: ${hsts}`,
          suggestion: tr(t, 'checks.security.weakHsts.suggestion', null, 'Raise max-age to at least 15552000 (180 days).'),
        });
      }
    }

    const nosniff = (headers['x-content-type-options'] || '').trim().toLowerCase();
    if (nosniff !== 'nosniff') {
      add({
        rule: 'security/missing-nosniff',
        severity: 'minor',
        message: tr(t, 'checks.security.missingNosniff.message', null, 'X-Content-Type-Options: nosniff is not set'),
        evidence: `x-content-type-options: ${headers['x-content-type-options'] ?? '(missing)'}`,
        suggestion: tr(t, 'checks.security.missingNosniff.suggestion', null, 'Send X-Content-Type-Options: nosniff.'),
      });
    }

    const referrer = (headers['referrer-policy'] ?? metaReferrer(dom) ?? '').trim().toLowerCase();
    const effectiveReferrer = referrer.split(',').map((p) => p.trim()).filter(Boolean).pop() || '';
    if (!effectiveReferrer) {
      add({
        rule: 'security/missing-referrer-policy',
        severity: 'minor',
        message: tr(t, 'checks.security.missingReferrer.message', null, 'No Referrer-Policy set'),
        evidence: 'referrer-policy: (missing)',
        suggestion: tr(t, 'checks.security.missingReferrer.suggestion', null, 'Send Referrer-Policy: strict-origin-when-cross-origin (or stricter).'),
      });
    } else if (effectiveReferrer === 'unsafe-url' || effectiveReferrer === 'no-referrer-when-downgrade') {
      add({
        rule: 'security/weak-referrer-policy',
        severity: effectiveReferrer === 'unsafe-url' ? 'moderate' : 'minor',
        message: tr(t, 'checks.security.weakReferrer.message', { policy: effectiveReferrer }, 'Referrer-Policy "{policy}" leaks full URLs to other sites'),
        evidence: `referrer-policy: ${referrer}`,
        suggestion: tr(t, 'checks.security.missingReferrer.suggestion', null, 'Send Referrer-Policy: strict-origin-when-cross-origin (or stricter).'),
      });
    }

    // Frame protection: only the header form of frame-ancestors is honoured by browsers.
    const xfo = (headers['x-frame-options'] || '').trim().toLowerCase();
    const frameAncestors = csp ? cspDirective(csp, 'frame-ancestors') : null;
    if (xfo !== 'deny' && xfo !== 'sameorigin' && frameAncestors === null) {
      add({
        rule: 'security/missing-frame-protection',
        severity: 'moderate',
        message: tr(t, 'checks.security.missingFrame.message', null, 'Page can be framed by any site (clickjacking)'),
        evidence: `x-frame-options: ${headers['x-frame-options'] ?? '(missing)'}; frame-ancestors: (missing)`,
        suggestion: tr(t, 'checks.security.missingFrame.suggestion', null, "Send CSP frame-ancestors 'self' (or X-Frame-Options: SAMEORIGIN)."),
      });
    }
  }

  // Mixed content: http:// sub-resources on an https page (loopback is a secure context).
  if (https) {
    const seen = new Set();
    const candidates = [
      ...(page.resources || []).map((r) => ({ url: r.url, type: String(r.type || 'other').toLowerCase(), source: 'request' })),
      ...dom.resources.map((r) => ({ url: r.url, type: r.tag === 'img' || r.tag === 'video' || r.tag === 'audio' || r.tag === 'source' || r.tag === 'track' ? 'image' : r.tag === 'link' ? (/stylesheet/.test(r.rel || '') ? 'stylesheet' : 'link') : r.tag === 'iframe' || r.tag === 'frame' ? 'iframe' : r.tag, source: 'html' })),
    ];
    for (const candidate of candidates) {
      const url = safeUrl(candidate.url, page.url);
      if (!url || (url.protocol !== 'http:' && url.protocol !== 'ws:')) continue;
      if (isLocalHost(url.hostname)) continue;
      const key = url.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      const active = ACTIVE_TYPES.has(candidate.type);
      add({
        rule: active ? 'security/mixed-content-active' : 'security/mixed-content-passive',
        target: key,
        severity: active ? 'serious' : 'moderate',
        message: active
          ? tr(t, 'checks.security.mixedActive.message', null, 'HTTPS page loads an active resource over insecure HTTP')
          : tr(t, 'checks.security.mixedPassive.message', null, 'HTTPS page loads an image/media file over insecure HTTP'),
        evidence: `[${candidate.type}] ${key}`,
        suggestion: tr(t, 'checks.security.mixed.suggestion', null, 'Load the resource over https:// (or a relative URL).'),
      });
    }
  }
  return issues;
}

function metaReferrer(dom) {
  const meta = dom.metas.find((m) => (m.name || '').toLowerCase() === 'referrer');
  return meta ? meta.content ?? null : null;
}
