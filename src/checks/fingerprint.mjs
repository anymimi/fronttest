/**
 * Stable, language-independent finding fingerprints (P0 #5 run-to-run diff).
 *
 * fingerprint = sha1(category | page path | viewport | rule-or-normalized-message | target)
 * truncated to 16 hex chars. Origins are dropped from the page so the same
 * finding matches across staging / production hosts; numbers, UUIDs and hash
 * ids are stripped from free text so timings and build hashes do not churn.
 */

import { createHash } from 'node:crypto';

export const FINGERPRINT_VERSION = 'v1';

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
// Hex runs of 8+ chars containing at least one digit (build hashes, ids).
const HEX_ID_RE = /\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi;
const NUMBER_RE = /\d+(?:[.,]\d+)*/g;

/** Normalize free text: lower-case, drop uuids / hex ids / numbers, collapse whitespace. */
export function normalizeMessage(text) {
  if (text === null || text === undefined) return '';
  return String(text)
    .toLowerCase()
    .replace(UUID_RE, '<id>')
    .replace(HEX_ID_RE, '<id>')
    .replace(NUMBER_RE, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

/** URL → pathname (no origin/query/hash, no trailing slash); file:line → file. */
export function pagePath(page) {
  if (page === null || page === undefined || page === '') return '';
  const text = String(page);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const path = url.pathname.replace(/\/+$/, '');
      return path === '' ? '/' : path;
    } catch {
      // fall through
    }
  }
  return text.replace(/:\d+(?::\d+)?$/, '');
}

function pageOrigin(page) {
  try {
    return new URL(String(page)).origin;
  } catch {
    return null;
  }
}

/** Target URLs keep their origin unless it equals the page origin; query/hash-ids dropped. */
export function normalizeTarget(target, page) {
  if (target === null || target === undefined || target === '') return '';
  const text = String(target);
  try {
    const url = new URL(text);
    const origin = pageOrigin(page);
    const base = origin && url.origin === origin ? '' : url.origin;
    const hash = url.hash && !/^#?[0-9a-f-]{8,}$/i.test(url.hash) ? url.hash : '';
    return `${base}${url.pathname}${hash}`.replace(HEX_ID_RE, '<id>');
  } catch {
    return text.replace(UUID_RE, '<id>').replace(HEX_ID_RE, '<id>').trim();
  }
}

/**
 * @param {{category?: string, page?: string|null, viewport?: string|null, rule?: string|null,
 *   target?: string|null, message?: string|null, evidence?: string|null}} issue
 */
export function fingerprintIssue(issue) {
  const parts = [
    FINGERPRINT_VERSION,
    issue.category || '',
    pagePath(issue.page),
    issue.viewport || '',
  ];
  if (issue.rule) {
    parts.push(`rule:${issue.rule}`, normalizeTarget(issue.target, issue.page));
  } else {
    // Legacy issues (no rule id): generic messages such as "Console error"
    // need the normalized evidence to tell findings on one page apart.
    parts.push(`msg:${normalizeMessage(issue.message)}`, normalizeMessage(issue.evidence).slice(0, 200));
  }
  return createHash('sha1').update(parts.join('\u0000')).digest('hex').slice(0, 16);
}

/** Return copies of `issues` with a `fingerprint` (kept if already present). */
export function withFingerprints(issues) {
  return (issues || []).map((issue) => (issue.fingerprint ? issue : { ...issue, fingerprint: fingerprintIssue(issue) }));
}
