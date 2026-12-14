/**
 * Front Test — AI assistant: stable issue fingerprints and run diff (0-token, deterministic).
 *
 * Uses `issue.fingerprint` when the engine provides one; otherwise computes
 * sha1(category | url path | viewport | normalized message) where the message is
 * stripped of numbers, hex ids, quoted values and URLs so it is stable across runs.
 */

import crypto from 'node:crypto';

function urlPath(page) {
  const raw = typeof page === 'string' ? page : page?.url || page?.path || '';
  if (!raw) return '';
  try {
    const u = new URL(raw, 'http://front-test.local');
    return u.pathname.replace(/\/+$/, '') || '/';
  } catch {
    return String(raw);
  }
}

export function normalizeMessage(message) {
  return String(message ?? '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, '<url>')
    .replace(/(["'`]).*?\1/g, '<str>')
    .replace(/\b[0-9a-f]{8,}\b/g, '<id>')
    .replace(/\d+(\.\d+)?/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim();
}

export function issueFingerprint(issue) {
  if (issue && typeof issue.fingerprint === 'string' && issue.fingerprint) return issue.fingerprint;
  const viewport = typeof issue?.viewport === 'object' ? issue.viewport?.name : issue?.viewport;
  const basis = [
    String(issue?.category ?? '').toLowerCase(),
    urlPath(issue?.page),
    String(viewport ?? '').toLowerCase(),
    normalizeMessage(issue?.message),
  ].join('|');
  return crypto.createHash('sha1').update(basis).digest('hex').slice(0, 16);
}

/**
 * Diff two issue lists by fingerprint.
 * @returns {{ new: object[], fixed: object[], persisting: object[] }} (each entry carries `fingerprint`)
 */
export function diffIssues(baseIssues = [], headIssues = []) {
  const index = (list) => {
    const map = new Map();
    for (const issue of list) {
      const fp = issueFingerprint(issue);
      if (!map.has(fp)) map.set(fp, issue);
    }
    return map;
  };
  const base = index(baseIssues);
  const head = index(headIssues);
  const out = { new: [], fixed: [], persisting: [] };
  for (const [fp, issue] of head) (base.has(fp) ? out.persisting : out.new).push({ fingerprint: fp, issue });
  for (const [fp, issue] of base) if (!head.has(fp)) out.fixed.push({ fingerprint: fp, issue });
  return out;
}
