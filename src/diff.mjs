/**
 * Run-to-run finding diff (P0 #5).
 * Compares a baseline report (or issue array) against a head report (or issue
 * array) by stable `fingerprint` and returns `{ new, fixed, persisting, summary }`.
 */

import { withFingerprints } from './checks/fingerprint.mjs';

function extractIssues(reportOrIssues) {
  if (!reportOrIssues) return [];
  if (Array.isArray(reportOrIssues)) return reportOrIssues;
  if (Array.isArray(reportOrIssues.issues)) return reportOrIssues.issues;
  return [];
}

/**
 * Diff two reports (or arrays of normalized issues) by fingerprint.
 * Uses multiset matching per fingerprint so duplicate fingerprints are handled
 * accurately instead of silently collapsing counts.
 *
 * @param {object | object[] | null} base - Baseline report (`{ issues }`) or issues array.
 * @param {object | object[] | null} head - Current report (`{ issues }`) or issues array.
 * @returns {{
 *   new: object[],
 *   fixed: object[],
 *   persisting: object[],
 *   summary: { baseTotal: number, headTotal: number, newCount: number, fixedCount: number, persistingCount: number }
 * }}
 */
export function diffReports(base, head) {
  const baseIssues = withFingerprints(extractIssues(base));
  const headIssues = withFingerprints(extractIssues(head));

  // Group base issues by fingerprint (FIFO queue per fingerprint)
  const baseBuckets = new Map();
  for (const issue of baseIssues) {
    const fp = issue.fingerprint;
    if (!baseBuckets.has(fp)) baseBuckets.set(fp, []);
    baseBuckets.get(fp).push(issue);
  }

  const added = [];
  const persisting = [];

  for (const issue of headIssues) {
    const fp = issue.fingerprint;
    const bucket = baseBuckets.get(fp);
    if (bucket && bucket.length > 0) {
      bucket.shift();
      persisting.push(issue);
    } else {
      added.push(issue);
    }
  }

  const fixed = [];
  for (const bucket of baseBuckets.values()) {
    for (const leftover of bucket) {
      fixed.push(leftover);
    }
  }

  return {
    new: added,
    fixed,
    persisting,
    summary: {
      baseTotal: baseIssues.length,
      headTotal: headIssues.length,
      newCount: added.length,
      fixedCount: fixed.length,
      persistingCount: persisting.length,
    },
  };
}
