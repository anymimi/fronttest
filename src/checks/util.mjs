/**
 * Shared helpers for the pure check modules (no I/O, no browser).
 */

import { fingerprintIssue } from './fingerprint.mjs';

export const SEVERITY_ORDER = Object.freeze(['critical', 'serious', 'moderate', 'minor']);

/**
 * Translate with an English fallback: uses `t(key, vars)` when it knows the
 * key (i.e. does not echo the key back), else interpolates `fallback`.
 * @param {((key: string, vars?: object) => string) | null | undefined} t
 * @param {string} key
 * @param {Record<string, unknown> | undefined} vars
 * @param {string} fallback
 */
export function tr(t, key, vars, fallback) {
  if (typeof t === 'function') {
    try {
      const value = t(key, vars);
      if (typeof value === 'string' && value !== '' && value !== key) return value;
    } catch {
      // fall through to the English fallback
    }
  }
  return String(fallback).replace(/\{(\w+)\}/g, (match, name) =>
    vars && vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match,
  );
}

const MAX_EVIDENCE = 500;

export function truncateText(value, max = MAX_EVIDENCE) {
  if (value === null || value === undefined) return null;
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Build a normalized issue. `rule` is a stable, language-independent id
 * (e.g. "seo/missing-title"); `target` disambiguates multiple findings of the
 * same rule on one page (e.g. the broken href). Both feed the fingerprint.
 */
export function makeIssue({ rule, target = null, severity, category, page, viewport = null, message, evidence = null, suggestion = null }) {
  const issue = {
    id: '',
    severity: SEVERITY_ORDER.includes(severity) ? severity : 'minor',
    category,
    page: page ?? null,
    viewport: viewport ?? null,
    message,
    evidence: truncateText(evidence),
    suggestion: suggestion ?? null,
    rule,
    target: target ?? null,
  };
  issue.fingerprint = fingerprintIssue(issue);
  return issue;
}

/** Lower-case header names; join array values. Accepts object, Map or Headers-like. */
export function normalizeHeaders(headers) {
  const out = {};
  if (!headers) return out;
  const entries =
    typeof headers.entries === 'function' && !(headers instanceof Array) && typeof headers !== 'string'
      ? Array.from(headers.entries())
      : Object.entries(headers);
  for (const [name, value] of entries) {
    if (value === undefined || value === null) continue;
    out[String(name).toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return out;
}

export function safeUrl(value, base) {
  try {
    return base ? new URL(value, base) : new URL(value);
  } catch {
    return null;
  }
}

/** True for http(s) URLs on loopback/localhost hosts (HSTS etc. do not apply). */
export function isLocalHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host) || host === '0.0.0.0';
}
