/**
 * Broken links check (P0 #4): 4xx/5xx sub-resources, broken same-origin hrefs
 * (external hrefs opt-in) and missing #anchor targets. PURE: works on the
 * collected page data; the engine performs the actual HTTP verification of
 * hrefs (see `linksToVerify`) and passes the results as `linkStatuses`.
 */

import { parseHtml } from './html.mjs';
import { makeIssue, safeUrl, tr } from './util.mjs';

const NON_NAV_SCHEMES = /^(?:mailto|tel|sms|javascript|data|blob|about|file|ftp|chrome|webcal|geo|skype|whatsapp|intent):/i;

/** Resolve an href against the page (honouring <base href>); null when not an http(s) link. */
export function resolveLink(href, pageUrl, baseHref = null) {
  if (href === null || href === undefined) return null;
  const raw = String(href).trim();
  if (raw === '' || NON_NAV_SCHEMES.test(raw)) return null;
  const base = baseHref ? safeUrl(baseHref, pageUrl) || safeUrl(pageUrl) : safeUrl(pageUrl);
  if (!base) return null;
  const url = safeUrl(raw, base);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return null;
  return url;
}

function withoutHash(url) {
  const copy = new URL(url.toString());
  copy.hash = '';
  return copy.toString();
}

function domOf(page) {
  return page.dom || parseHtml(page.html || '');
}

/**
 * Unique hrefs (hash stripped) the engine should verify with a HEAD/GET.
 * Same-origin only unless `externalLinks` is true.
 * @param {{url: string, html?: string, dom?: object}} page
 * @param {{externalLinks?: boolean, maxLinks?: number}} [options]
 * @returns {string[]}
 */
export function linksToVerify(page, { externalLinks = false, maxLinks = 200 } = {}) {
  const pageUrl = safeUrl(page.url);
  if (!pageUrl) return [];
  const dom = domOf(page);
  const pageKey = withoutHash(pageUrl);
  const out = new Set();
  for (const link of dom.links) {
    const url = resolveLink(link.href, page.url, dom.baseHref);
    if (!url) continue;
    if (url.origin !== pageUrl.origin && !externalLinks) continue;
    const key = withoutHash(url);
    if (key === pageKey) continue;
    out.add(key);
    if (out.size >= maxLinks) break;
  }
  return [...out];
}

function statusOf(entry) {
  if (entry === null || entry === undefined) return { status: null, error: null };
  if (typeof entry === 'number') return { status: entry, error: null };
  return { status: typeof entry.status === 'number' ? entry.status : null, error: entry.error ?? null };
}

function resourceSeverity(type, url, status) {
  const lowerType = String(type || '').toLowerCase();
  if (/\/favicon\.ico$/i.test(url.pathname)) return 'minor';
  if (lowerType === 'fetch' || lowerType === 'xhr') {
    if (status === 401 || status === 403) return null; // auth-gated APIs answer 401/403 by design
    return status === 404 || status === 410 || status >= 500 ? 'moderate' : 'minor';
  }
  if (lowerType === 'script' || lowerType === 'stylesheet' || lowerType === 'document') return 'serious';
  if (lowerType === 'ping' || lowerType === 'beacon' || lowerType === 'eventsource' || lowerType === 'websocket') return null;
  return 'moderate';
}

function isIgnorableFragment(fragment) {
  if (!fragment) return true;
  const lower = fragment.toLowerCase();
  // Hash routers (#/route, #!/route), text fragments, and the "#top" convention.
  return lower === 'top' || lower.startsWith('/') || lower.startsWith('!') || lower.startsWith(':~:');
}

function decodeFragment(hash) {
  const raw = hash.replace(/^#/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * @param {{url: string, status?: number|null, viewport?: string|null, html?: string, dom?: object,
 *   resources?: {url: string, status: number|null, type?: string}[],
 *   linkStatuses?: Record<string, number|null|{status: number|null, error?: string|null}>}} page
 * @param {{t?: Function, externalLinks?: boolean, includeServerErrors?: boolean,
 *   includeDocumentStatus?: boolean, idsByUrl?: Record<string, string[]|Set<string>>, maxIssues?: number}} [options]
 */
export function checkBrokenLinks(page, options = {}) {
  const { t, externalLinks = false, includeServerErrors = false, includeDocumentStatus = false, idsByUrl = {}, maxIssues = 50 } = options;
  const issues = [];
  const pageUrl = safeUrl(page?.url);
  if (!pageUrl) return issues;
  const viewport = page.viewport ?? null;
  const common = { category: 'broken-link', page: page.url, viewport };
  const push = (issue) => {
    if (issues.length < maxIssues) issues.push(makeIssue({ ...common, ...issue }));
  };

  if (includeDocumentStatus && typeof page.status === 'number' && page.status >= 400) {
    push({
      rule: 'links/document-status',
      severity: 'critical',
      message: tr(t, 'checks.links.documentStatus.message', { status: page.status }, 'Page responded with HTTP {status}'),
      evidence: `HTTP ${page.status} ${page.url}`,
      suggestion: tr(t, 'checks.links.documentStatus.suggestion', null, 'Make sure the route exists and the server returns 200 for it.'),
    });
  }

  // 1. Sub-resources that answered 4xx (5xx are already reported as network errors unless asked).
  const seenResources = new Set();
  for (const resource of page.resources || []) {
    const status = resource?.status;
    if (typeof status !== 'number' || status < 400) continue;
    if (status >= 500 && !includeServerErrors) continue;
    const url = safeUrl(resource.url);
    if (!url || withoutHash(url) === withoutHash(pageUrl)) continue;
    const key = withoutHash(url);
    if (seenResources.has(key)) continue;
    seenResources.add(key);
    const severity = resourceSeverity(resource.type, url, status);
    if (!severity) continue;
    push({
      rule: 'links/broken-resource',
      target: key,
      severity,
      message: tr(t, 'checks.links.brokenResource.message', { status, type: resource.type || 'resource' }, 'Sub-resource ({type}) failed with HTTP {status}'),
      evidence: `HTTP ${status} ${resource.type ? `[${resource.type}] ` : ''}${key}`,
      suggestion: tr(t, 'checks.links.brokenResource.suggestion', null, 'Fix or remove the reference, or deploy the missing file.'),
    });
  }

  const dom = domOf(page);
  const pageKey = withoutHash(pageUrl);
  const ownIds = new Set(dom.ids);
  const statuses = page.linkStatuses || {};
  const seenLinks = new Set();
  const seenAnchors = new Set();

  for (const link of dom.links) {
    const url = resolveLink(link.href, page.url, dom.baseHref);
    if (!url) continue;
    const key = withoutHash(url);
    const sameOrigin = url.origin === pageUrl.origin;

    // 2. Missing #anchor targets (same page, or another crawled page whose ids are known).
    if (url.hash && url.hash !== '#') {
      const fragment = decodeFragment(url.hash);
      if (!isIgnorableFragment(fragment)) {
        const targetIds = key === pageKey ? ownIds : idsByUrl[key] ? new Set(idsByUrl[key]) : null;
        const anchorKey = `${key}#${fragment}`;
        if (targetIds && !targetIds.has(fragment) && !seenAnchors.has(anchorKey)) {
          seenAnchors.add(anchorKey);
          push({
            rule: 'links/missing-anchor',
            target: url.toString(),
            severity: 'moderate',
            message: tr(t, 'checks.links.missingAnchor.message', { anchor: `#${fragment}` }, 'Link points to a missing anchor {anchor}'),
            evidence: `href="${link.href}" → no element with id/name "${fragment}"`,
            suggestion: tr(t, 'checks.links.missingAnchor.suggestion', null, 'Add the matching id to the target element or fix the link fragment.'),
          });
        }
      }
    }

    // 3. Broken hrefs, from the statuses the engine verified.
    if (key === pageKey || seenLinks.has(key)) continue;
    if (!sameOrigin && !externalLinks) continue;
    if (!Object.prototype.hasOwnProperty.call(statuses, key)) continue;
    seenLinks.add(key);
    const { status, error } = statusOf(statuses[key]);
    if (status === null) {
      if (!error) continue;
      push({
        rule: 'links/unreachable-href',
        target: key,
        severity: sameOrigin ? 'serious' : 'minor',
        message: tr(t, 'checks.links.unreachable.message', null, 'Link target could not be reached'),
        evidence: `${key} — ${error}`,
        suggestion: tr(t, 'checks.links.unreachable.suggestion', null, 'Check the link target, DNS and TLS configuration.'),
      });
      continue;
    }
    if (status < 400) continue;
    // Bot walls / auth: external 401/403/429/999 are not reliable signals.
    if (!sameOrigin && (status === 401 || status === 403 || status === 429 || status === 999)) continue;
    if (sameOrigin && status === 429) continue;
    const authGated = status === 401 || status === 403;
    push({
      rule: sameOrigin ? 'links/broken-href' : 'links/broken-external-href',
      target: key,
      severity: authGated ? 'minor' : sameOrigin ? 'serious' : 'moderate',
      message: tr(t, 'checks.links.brokenHref.message', { status }, 'Link target responded with HTTP {status}'),
      evidence: `HTTP ${status} href="${link.href}" → ${key}`,
      suggestion: tr(t, 'checks.links.brokenHref.suggestion', null, 'Update or remove the link, or add a redirect for the moved page.'),
    });
  }
  return issues;
}
