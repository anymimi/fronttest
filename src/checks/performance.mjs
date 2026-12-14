/**
 * Performance & Core Web Vitals check (P1, deterministic 0-token).
 * Evaluates collected browser PerformanceEntry data (Navigation Timing, Paint,
 * Largest Contentful Paint, Cumulative Layout Shift) plus total transfer size
 * against configurable thresholds (defaults align with Web Vitals "Needs
 * Improvement" / "Poor" boundaries).
 *
 * PURE: operates strictly on collected metrics; never runs a browser.
 */

import { makeIssue, tr } from './util.mjs';

export const PERFORMANCE_THRESHOLDS = Object.freeze({
  lcpMs: Object.freeze({ moderate: 2500, serious: 4000 }),
  cls: Object.freeze({ moderate: 0.1, serious: 0.25 }),
  ttfbMs: Object.freeze({ moderate: 800, serious: 1800 }),
  transferBytes: Object.freeze({ moderate: 1_500_000, serious: 3_000_000 }), // 1.5 MB / 3 MB
});

function finiteNonNeg(value) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Extract normalized metrics from either pre-computed summary fields or raw
 * PerformanceEntry-like objects (`navigation`, `paint`, `lcp`, `cls`, `resources`,
 * `transferBytes`).
 * @param {object} perf
 * @returns {{ lcpMs: number|null, cls: number|null, ttfbMs: number|null, fcpMs: number|null, transferBytes: number|null }}
 */
export function extractPerformanceMetrics(perf) {
  if (!perf || typeof perf !== 'object') {
    return { lcpMs: null, cls: null, ttfbMs: null, fcpMs: null, transferBytes: null };
  }

  // TTFB: explicit ttfbMs or PerformanceNavigationTiming (responseStart - requestStart or startTime)
  let ttfbMs = finiteNonNeg(perf.ttfbMs);
  if (ttfbMs === null && perf.navigation && typeof perf.navigation === 'object') {
    const nav = perf.navigation;
    const responseStart = finiteNonNeg(nav.responseStart);
    const base = finiteNonNeg(nav.activationStart) ?? finiteNonNeg(nav.startTime) ?? 0;
    if (responseStart !== null && responseStart >= base) {
      ttfbMs = Math.round(responseStart - base);
    }
  }

  // LCP: explicit lcpMs or array/entry of largest-contentful-paint (last entry wins per spec)
  let lcpMs = finiteNonNeg(perf.lcpMs);
  if (lcpMs === null) {
    if (Array.isArray(perf.lcp) && perf.lcp.length > 0) {
      const last = perf.lcp[perf.lcp.length - 1];
      lcpMs = finiteNonNeg(last?.startTime ?? last?.renderTime ?? last?.loadTime ?? last);
    } else if (perf.lcp && typeof perf.lcp === 'object') {
      lcpMs = finiteNonNeg(perf.lcp.startTime ?? perf.lcp.renderTime ?? perf.lcp.loadTime);
    } else if (typeof perf.lcp === 'number') {
      lcpMs = finiteNonNeg(perf.lcp);
    }
  }

  // FCP: explicit fcpMs or paint entries
  let fcpMs = finiteNonNeg(perf.fcpMs);
  if (fcpMs === null && Array.isArray(perf.paint)) {
    const fcpEntry = perf.paint.find((e) => e?.name === 'first-contentful-paint');
    if (fcpEntry) fcpMs = finiteNonNeg(fcpEntry.startTime);
  }

  // CLS: explicit cls number, or layout-shift entries (excluding hadRecentInput)
  let cls = finiteNonNeg(perf.cls);
  if (cls === null && Array.isArray(perf.layoutShifts)) {
    let sum = 0;
    let counted = false;
    for (const entry of perf.layoutShifts) {
      if (!entry || entry.hadRecentInput) continue;
      const val = finiteNonNeg(entry.value);
      if (val !== null) {
        sum += val;
        counted = true;
      }
    }
    if (counted) cls = Math.round(sum * 10000) / 10000;
  } else if (cls === null && Array.isArray(perf.cls)) {
    let sum = 0;
    let counted = false;
    for (const entry of perf.cls) {
      if (!entry || entry.hadRecentInput) continue;
      const val = finiteNonNeg(entry.value ?? entry);
      if (val !== null) {
        sum += val;
        counted = true;
      }
    }
    if (counted) cls = Math.round(sum * 10000) / 10000;
  }

  // Transfer bytes: explicit transferBytes, or sum of navigation + resource transferSize
  let transferBytes = finiteNonNeg(perf.transferBytes);
  if (transferBytes === null) {
    let sum = 0;
    let counted = false;
    if (perf.navigation && finiteNonNeg(perf.navigation.transferSize) !== null) {
      sum += finiteNonNeg(perf.navigation.transferSize);
      counted = true;
    }
    if (Array.isArray(perf.resources)) {
      for (const r of perf.resources) {
        const size = finiteNonNeg(r?.transferSize ?? r?.encodedBodySize);
        if (size !== null) {
          sum += size;
          counted = true;
        }
      }
    }
    if (counted) transferBytes = Math.round(sum);
  }

  return { lcpMs, cls, ttfbMs, fcpMs, transferBytes };
}

function mergeBand(defaults, override) {
  if (!override || typeof override !== 'object') return defaults;
  return {
    moderate: finiteNonNeg(override.moderate) ?? defaults.moderate,
    serious: finiteNonNeg(override.serious) ?? defaults.serious,
  };
}

function formatBytes(bytes) {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

/**
 * Check performance metrics for a page against thresholds.
 * @param {{url: string, status?: number|null, viewport?: string|null, performance?: object,
 *   resources?: {transferSize?: number, encodedBodySize?: number}[]}} page
 * @param {{t?: Function, thresholds?: {
 *   lcpMs?: {moderate?: number, serious?: number},
 *   cls?: {moderate?: number, serious?: number},
 *   ttfbMs?: {moderate?: number, serious?: number},
 *   transferBytes?: {moderate?: number, serious?: number}
 * }}} [options]
 */
export function checkPerformance(page, options = {}) {
  const issues = [];
  if (!page || !page.url) return issues;
  if (typeof page.status === 'number' && page.status >= 400) return issues;

  const perfInput = page.performance
    ? {
        ...page.performance,
        resources: page.performance.resources ?? page.resources,
      }
    : null;
  if (!perfInput) return issues;

  const metrics = extractPerformanceMetrics(perfInput);
  const { t, thresholds = {} } = options;
  const lcpBand = mergeBand(PERFORMANCE_THRESHOLDS.lcpMs, thresholds.lcpMs);
  const clsBand = mergeBand(PERFORMANCE_THRESHOLDS.cls, thresholds.cls);
  const ttfbBand = mergeBand(PERFORMANCE_THRESHOLDS.ttfbMs, thresholds.ttfbMs);
  const weightBand = mergeBand(PERFORMANCE_THRESHOLDS.transferBytes, thresholds.transferBytes);

  const add = (issue) =>
    issues.push(
      makeIssue({
        category: 'performance',
        page: page.url,
        viewport: page.viewport ?? null,
        ...issue,
      }),
    );

  // LCP
  if (metrics.lcpMs !== null && metrics.lcpMs > lcpBand.moderate) {
    const severity = metrics.lcpMs > lcpBand.serious ? 'serious' : 'moderate';
    add({
      rule: 'perf/lcp',
      severity,
      message: tr(
        t,
        'checks.perf.lcp.message',
        { value: Math.round(metrics.lcpMs), threshold: lcpBand.moderate },
        'Largest Contentful Paint ({value} ms) exceeds {threshold} ms',
      ),
      evidence: `LCP=${Math.round(metrics.lcpMs)}ms (moderate>${lcpBand.moderate}ms, serious>${lcpBand.serious}ms)`,
      suggestion: tr(
        t,
        'checks.perf.lcp.suggestion',
        null,
        'Preload the hero image or font, reduce render-blocking resources, and improve server response time.',
      ),
    });
  }

  // CLS
  if (metrics.cls !== null && metrics.cls > clsBand.moderate) {
    const severity = metrics.cls > clsBand.serious ? 'serious' : 'moderate';
    add({
      rule: 'perf/cls',
      severity,
      message: tr(
        t,
        'checks.perf.cls.message',
        { value: metrics.cls.toFixed(3), threshold: clsBand.moderate },
        'Cumulative Layout Shift ({value}) exceeds {threshold}',
      ),
      evidence: `CLS=${metrics.cls.toFixed(3)} (moderate>${clsBand.moderate}, serious>${clsBand.serious})`,
      suggestion: tr(
        t,
        'checks.perf.cls.suggestion',
        null,
        'Reserve explicit width/height for images, ads, and embeds, and avoid inserting content above existing content.',
      ),
    });
  }

  // TTFB
  if (metrics.ttfbMs !== null && metrics.ttfbMs > ttfbBand.moderate) {
    const severity = metrics.ttfbMs > ttfbBand.serious ? 'serious' : 'moderate';
    add({
      rule: 'perf/ttfb',
      severity,
      message: tr(
        t,
        'checks.perf.ttfb.message',
        { value: Math.round(metrics.ttfbMs), threshold: ttfbBand.moderate },
        'Time to First Byte ({value} ms) exceeds {threshold} ms',
      ),
      evidence: `TTFB=${Math.round(metrics.ttfbMs)}ms (moderate>${ttfbBand.moderate}ms, serious>${ttfbBand.serious}ms)`,
      suggestion: tr(
        t,
        'checks.perf.ttfb.suggestion',
        null,
        'Cache HTML responses at the edge/CDN, optimize backend queries, or reduce redirect hops.',
      ),
    });
  }

  // Total page transfer weight
  if (metrics.transferBytes !== null && metrics.transferBytes > weightBand.moderate) {
    const severity = metrics.transferBytes > weightBand.serious ? 'serious' : 'moderate';
    add({
      rule: 'perf/page-weight',
      severity,
      message: tr(
        t,
        'checks.perf.weight.message',
        { value: formatBytes(metrics.transferBytes), threshold: formatBytes(weightBand.moderate) },
        'Total page transfer size ({value}) exceeds {threshold}',
      ),
      evidence: `transferBytes=${metrics.transferBytes} (${formatBytes(metrics.transferBytes)}; moderate>${formatBytes(weightBand.moderate)}, serious>${formatBytes(weightBand.serious)})`,
      suggestion: tr(
        t,
        'checks.perf.weight.suggestion',
        null,
        'Compress images (WebP/AVIF), enable gzip/brotli, code-split JS bundles, and lazy-load below-the-fold media.',
      ),
    });
  }

  return issues;
}
