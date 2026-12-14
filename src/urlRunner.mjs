/**
 * Front Test — zero-config live URL health audit engine
 * (Playwright Chromium + optional axe-core). Report-only: it observes pages and
 * writes screenshots ONLY into the given run directory inside the Front Test
 * workspace.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extractPerformanceMetrics, linksToVerify } from './checks/index.mjs';
import { matchesUrlFilter } from './config.mjs';
import { extractCrawlLinks } from './discovery.mjs';
import { assertInsideHome } from './readonlyGuard.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const TOOL_ROOT = path.resolve(__dirname, '..');

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };

/**
 * Validate and normalize target URL (only http:// and https:// allowed).
 * @param {string} rawUrl
 * @returns {URL}
 */
export function validateAuditUrl(rawUrl) {
  const fail = (message) => {
    const error = new Error(message);
    error.code = 'EINVALIDURL';
    return error;
  };
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw fail('URL is required and must start with http:// or https://');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw fail(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw fail(`Unsupported URL protocol "${parsed.protocol}". Only http:// and https:// are allowed.`);
  }
  return parsed;
}

/**
 * Dynamically resolve and load a package from multiple candidate roots:
 * 1. Tool root node_modules
 * 2. Tool workspaces that bundle Playwright (dashboard, reference app)
 * 3. Current working directory
 * 4. Standard ESM import fallback
 *
 * @param {string} packageName
 * @returns {Promise<any>}
 */
async function loadOptionalPackage(packageName) {
  const candidateRoots = [
    TOOL_ROOT,
    path.join(TOOL_ROOT, 'apps', 'dashboard'),
    path.join(TOOL_ROOT, 'examples', 'reference-app', 'apps', 'web'),
    process.cwd(),
  ];

  for (const root of candidateRoots) {
    const pkgAnchor = path.join(root, 'package.json');
    if (!fs.existsSync(pkgAnchor)) continue;
    try {
      const req = createRequire(pkgAnchor);
      const resolved = req.resolve(packageName);
      return await import(pathToFileURL(resolved).href);
    } catch {
      // try next candidate
    }
  }

  try {
    return await import(packageName);
  } catch {
    return null;
  }
}

/**
 * Resolve Playwright module or throw an actionable install error.
 */
async function loadPlaywright() {
  const mod = await loadOptionalPackage('playwright');
  const chromium = mod?.chromium || mod?.default?.chromium;
  if (!chromium) {
    throw new Error(
      'Unable to locate Playwright Chromium. Install it with `pnpm add -D playwright && npx playwright install chromium` or run inside the front-test workspace.',
    );
  }
  return { chromium };
}

/**
 * Resolve @axe-core/playwright AxeBuilder if available.
 */
async function loadAxeBuilder() {
  const mod = await loadOptionalPackage('@axe-core/playwright');
  return mod?.AxeBuilder || mod?.default || null;
}

function stripHash(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    return u.toString();
  } catch {
    return rawUrl;
  }
}

async function verifyHrefStatus(request, href, timeoutMs) {
  const reqTimeout = Math.min(timeoutMs, 5000);
  try {
    let res = await request.head(href, { timeout: reqTimeout, maxRedirects: 5 });
    if (res.status() === 405 || res.status() === 501) {
      res = await request.get(href, { timeout: reqTimeout, maxRedirects: 5 });
    }
    return { status: res.status(), error: null };
  } catch (err) {
    return { status: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Audit a single page on desktop & mobile viewports, collecting full page data
 * for deterministic P0/P1 checks (broken links, SEO, security headers, perf).
 */
async function auditSinglePage(
  context,
  url,
  {
    index,
    outDir,
    AxeBuilder,
    timeoutMs,
    failOnA11y,
    desktopViewport,
    mobileViewport,
    externalLinks,
    verifiedLinks,
  },
) {
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const serverErrors = [];
  const requestFailed = [];
  const resources = [];

  // Observe LCP & CLS before document scripts run
  await page
    .addInitScript(() => {
      window.__ftPerf = { lcp: [], layoutShifts: [] };
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__ftPerf.lcp.push({
              startTime: entry.startTime,
              renderTime: entry.renderTime,
              loadTime: entry.loadTime,
            });
          }
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch {
        // unsupported in older engines
      }
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__ftPerf.layoutShifts.push({
              value: entry.value,
              hadRecentInput: Boolean(entry.hadRecentInput),
            });
          }
        }).observe({ type: 'layout-shift', buffered: true });
      } catch {
        // unsupported in older engines
      }
    })
    .catch(() => {});

  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('response', (res) => {
    const st = res.status();
    const resUrl = res.url();
    const resType = res.request().resourceType();
    if (resources.length < 300) {
      resources.push({ url: resUrl, status: st, type: resType });
    }
    if (st >= 500) {
      serverErrors.push(`${st} ${resUrl}`);
    }
  });
  page.on('requestfailed', (req) => {
    const failureText = req.failure()?.errorText || 'request failed';
    requestFailed.push(`${req.method()} ${req.url()} (${failureText})`);
  });

  const pageStartedAt = Date.now();
  let status = null;
  let title = '';
  let headers = {};
  let html = '';
  let anchorIds = [];
  let rawPerformance = null;
  let brokenImages = [];
  let desktopOverflow = { scrollWidth: 0, clientWidth: desktopViewport.width, hasOverflow: false };
  let mobileOverflow = { scrollWidth: 0, clientWidth: mobileViewport.width, hasOverflow: false };
  let a11yViolations = [];
  let discoveredLinks = [];
  let navigationError = null;
  let desktopScreenshotPath = null;
  let mobileScreenshotPath = null;

  try {
    // 1. Desktop audit
    await page.setViewportSize(desktopViewport);
    const response = await page.goto(url, { waitUntil: 'networkidle', timeout: timeoutMs });
    status = response ? response.status() : null;
    headers = response ? await response.allHeaders().catch(() => ({})) : {};
    title = await page.title().catch(() => '');
    html = await page.content().catch(() => '');

    if (status !== null) {
      verifiedLinks.set(stripHash(url), { status, error: null });
    }

    // Collect anchor IDs in live DOM (covers client-rendered sections too)
    anchorIds = await page
      .evaluate(() => Array.from(document.querySelectorAll('[id]')).map((el) => el.id).filter(Boolean))
      .catch(() => []);

    // Collect Navigation Timing, Paint, LCP, CLS & resource transfer sizes
    rawPerformance = await page
      .evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const paint = performance.getEntriesByType('paint').map((e) => ({
          name: e.name,
          startTime: e.startTime,
        }));
        const resEntries = performance.getEntriesByType('resource').map((e) => ({
          name: e.name,
          transferSize: e.transferSize,
          encodedBodySize: e.encodedBodySize,
        }));
        const ft = window.__ftPerf || { lcp: [], layoutShifts: [] };
        return {
          navigation: nav
            ? {
                startTime: nav.startTime,
                activationStart: nav.activationStart ?? 0,
                responseStart: nav.responseStart,
                transferSize: nav.transferSize,
              }
            : null,
          paint,
          lcp: ft.lcp || [],
          layoutShifts: ft.layoutShifts || [],
          resources: resEntries,
        };
      })
      .catch(() => null);

    // Check broken images
    brokenImages = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      return imgs
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.getAttribute('src') || img.outerHTML.slice(0, 120));
    });

    // Check desktop horizontal overflow
    desktopOverflow = await page.evaluate(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      const clientWidth = document.documentElement.clientWidth;
      return {
        scrollWidth,
        clientWidth,
        hasOverflow: scrollWidth > clientWidth + 2,
      };
    });

    // Discover links for crawling
    discoveredLinks = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('a[href]'))
        .map((a) => /** @type {HTMLAnchorElement} */ (a).href)
        .filter(Boolean);
    });

    // Optional WCAG A11y scan
    if (AxeBuilder) {
      try {
        const axeResults = await new AxeBuilder({ page }).analyze();
        a11yViolations = (axeResults.violations || []).map((v) => ({
          id: v.id,
          impact: v.impact || 'unknown',
          description: v.description,
          helpUrl: v.helpUrl,
          nodesCount: Array.isArray(v.nodes) ? v.nodes.length : 0,
          targets: Array.isArray(v.nodes)
            ? v.nodes.slice(0, 3).map((n) => (Array.isArray(n.target) ? n.target.join(' ') : String(n.target ?? '')))
            : [],
        }));
      } catch {
        // Ignore axe runtime failures on restricted pages
      }
    }

    const desktopRel = `screenshots/page-${index + 1}-desktop.png`;
    await page.screenshot({ path: path.join(outDir, desktopRel), fullPage: true });
    desktopScreenshotPath = desktopRel;

    // 2. Mobile audit
    await page.setViewportSize(mobileViewport);
    await page.waitForTimeout(150);

    mobileOverflow = await page.evaluate(() => {
      const scrollWidth = document.documentElement.scrollWidth;
      const clientWidth = document.documentElement.clientWidth;
      return {
        scrollWidth,
        clientWidth,
        hasOverflow: scrollWidth > clientWidth + 2,
      };
    });

    const mobileRel = `screenshots/page-${index + 1}-mobile.png`;
    await page.screenshot({ path: path.join(outDir, mobileRel), fullPage: true });
    mobileScreenshotPath = mobileRel;
  } catch (err) {
    navigationError = err instanceof Error ? err.message : String(err);
  } finally {
    await page.close();
  }

  // Verify href targets discovered in HTML (same-origin by default, external opt-in)
  const linkStatuses = {};
  if (html && !navigationError) {
    const hrefs = linksToVerify({ url, html }, { externalLinks, maxLinks: 50 });
    for (const href of hrefs) {
      if (!verifiedLinks.has(href)) {
        const result = await verifyHrefStatus(context.request, href, timeoutMs);
        verifiedLinks.set(href, result);
      }
      linkStatuses[href] = verifiedLinks.get(href);
    }
  }

  // Exclude the main document navigation response from sub-resources list
  const mainKey = stripHash(url);
  const subResources = resources.filter((r) => !(r.type === 'document' && stripHash(r.url) === mainKey));
  const perfMetrics = extractPerformanceMetrics(rawPerformance);

  const httpOk = status !== null && status < 400 && !navigationError;
  const checks = {
    httpStatus: httpOk,
    pageErrors: pageErrors.length === 0,
    consoleErrors: consoleErrors.length === 0,
    serverErrors: serverErrors.length === 0,
    requestFailed: requestFailed.length === 0,
    brokenImages: brokenImages.length === 0,
    desktopOverflow: !desktopOverflow.hasOverflow,
    mobileOverflow: !mobileOverflow.hasOverflow,
    a11y: a11yViolations.length === 0,
  };

  const ok =
    checks.httpStatus &&
    checks.pageErrors &&
    checks.consoleErrors &&
    checks.serverErrors &&
    checks.requestFailed &&
    checks.brokenImages &&
    checks.desktopOverflow &&
    checks.mobileOverflow &&
    (!failOnA11y || checks.a11y);

  return {
    pageResult: {
      url,
      status,
      title,
      ok,
      durationMs: Date.now() - pageStartedAt,
      navigationError,
      pageErrors,
      consoleErrors,
      serverErrors,
      requestFailed,
      brokenImages,
      overflow: {
        desktop: desktopOverflow,
        mobile: mobileOverflow,
      },
      a11yViolations,
      performance: perfMetrics,
      checks,
      screenshots: {
        desktop: desktopScreenshotPath,
        mobile: mobileScreenshotPath,
      },
    },
    collectedPage: {
      url,
      status,
      viewport: 'desktop',
      headers,
      html,
      resources: subResources,
      linkStatuses,
      performance: rawPerformance,
      anchorIds,
    },
    discoveredLinks,
    screenshots: {
      desktop: desktopScreenshotPath,
      mobile: mobileScreenshotPath,
    },
  };
}

/**
 * Run a zero-config live URL health audit using Playwright Chromium.
 * Screenshots are written ONLY to `<outDir>/screenshots/` and `outDir` must be
 * inside the Front Test workspace (normally the run directory).
 *
 * @param {string} targetUrl - Target http:// or https:// URL.
 * @param {{ outDir: string, maxPages?: number, timeoutMs?: number, failOnA11y?: boolean,
 *   onProgress?: (event: {phase: string, url?: string, index?: number, total?: number}) => void,
 *   signal?: AbortSignal }} options
 */
export async function runUrlAudit(targetUrl, options = {}) {
  const parsedUrl = validateAuditUrl(targetUrl);
  const startUrl = parsedUrl.toString();

  const maxPages = Math.max(1, Number.isFinite(Number(options.maxPages)) ? Math.floor(Number(options.maxPages)) : 3);
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : 20000;
  const failOnA11y = Boolean(options.failOnA11y);
  const externalLinks = Boolean(options.externalLinks);
  const include = Array.isArray(options.include) ? options.include : [];
  const exclude = Array.isArray(options.exclude) ? options.exclude : [];
  const seedUrls = Array.isArray(options.seedUrls) ? options.seedUrls : [];
  const auth = options.auth || {};
  const viewports = Array.isArray(options.viewports) && options.viewports.length > 0 ? options.viewports : null;
  const desktopViewport = viewports?.find((v) => v.name === 'desktop') || viewports?.[0] || DESKTOP_VIEWPORT;
  const mobileViewport = viewports?.find((v) => v.name === 'mobile') || viewports?.[1] || MOBILE_VIEWPORT;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const signal = options.signal;

  if (!options.outDir) {
    const error = new Error('runUrlAudit requires an outDir inside the Front Test workspace');
    error.code = 'EINVALIDARG';
    throw error;
  }
  const outDir = assertInsideHome(path.resolve(options.outDir));
  fs.mkdirSync(path.join(outDir, 'screenshots'), { recursive: true });

  const throwIfAborted = () => {
    if (signal?.aborted) {
      const error = new Error('Run cancelled');
      error.code = 'ECANCELLED';
      throw error;
    }
  };

  const startedAt = Date.now();
  onProgress({ phase: 'launch' });
  const { chromium } = await loadPlaywright();
  const AxeBuilder = await loadAxeBuilder();
  throwIfAborted();

  const browser = await chromium.launch({ headless: true });
  const closeOnAbort = () => {
    browser.close().catch(() => {});
  };
  signal?.addEventListener('abort', closeOnAbort, { once: true });
  const pages = [];
  const collectedPages = [];
  const idsByUrl = {};
  const verifiedLinks = new Map();

  try {
    const contextOptions = {
      viewport: { width: desktopViewport.width, height: desktopViewport.height },
      ignoreHTTPSErrors: true,
    };
    if (auth.storageState) {
      contextOptions.storageState = auth.storageState;
    }
    if (auth.headers && Object.keys(auth.headers).length > 0) {
      contextOptions.extraHTTPHeaders = auth.headers;
    }
    const context = await browser.newContext(contextOptions);

    const queue = [];
    const enqueue = (raw) => {
      const normalized = stripHash(raw);
      if (!normalized || queue.includes(normalized)) return;
      if (!matchesUrlFilter(normalized, { include, exclude })) return;
      queue.push(normalized);
    };
    if (seedUrls.length > 0) {
      for (const seed of seedUrls) enqueue(seed);
      if (queue.length === 0) queue.push(stripHash(startUrl));
    } else {
      queue.push(stripHash(startUrl));
    }

    const visited = new Set();

    while (queue.length > 0 && pages.length < maxPages) {
      throwIfAborted();
      const currentUrl = queue.shift();
      if (!currentUrl || visited.has(currentUrl)) continue;
      visited.add(currentUrl);

      onProgress({ phase: 'page', url: currentUrl, index: pages.length, total: maxPages });
      const result = await auditSinglePage(context, currentUrl, {
        index: pages.length,
        outDir,
        AxeBuilder,
        timeoutMs,
        failOnA11y,
        desktopViewport: { width: desktopViewport.width, height: desktopViewport.height },
        mobileViewport: { width: mobileViewport.width, height: mobileViewport.height },
        externalLinks,
        verifiedLinks,
      });
      throwIfAborted();

      pages.push(result.pageResult);
      collectedPages.push(result.collectedPage);
      idsByUrl[stripHash(currentUrl)] = result.collectedPage.anchorIds || [];

      if (pages.length < maxPages) {
        const crawlLinks = extractCrawlLinks(
          { pageUrl: currentUrl, hrefs: result.discoveredLinks },
          { include, exclude },
        );
        for (const normalized of crawlLinks) {
          if (!visited.has(normalized) && !queue.includes(normalized)) {
            queue.push(normalized);
          }
        }
      }
    }

    await context.close();
  } finally {
    signal?.removeEventListener('abort', closeOnAbort);
    await browser.close().catch(() => {});
  }
  throwIfAborted();

  const durationMs = Date.now() - startedAt;
  const passedPages = pages.filter((p) => p.ok).length;
  const failedPages = pages.length - passedPages;

  const summary = {
    totalPages: pages.length,
    passedPages,
    failedPages,
    totalPageErrors: pages.reduce((acc, p) => acc + p.pageErrors.length, 0),
    totalConsoleErrors: pages.reduce((acc, p) => acc + p.consoleErrors.length, 0),
    totalServerErrors: pages.reduce((acc, p) => acc + p.serverErrors.length, 0),
    totalRequestFailed: pages.reduce((acc, p) => acc + p.requestFailed.length, 0),
    totalBrokenImages: pages.reduce((acc, p) => acc + p.brokenImages.length, 0),
    totalOverflowIssues: pages.reduce(
      (acc, p) =>
        acc +
        (p.overflow.desktop.hasOverflow ? 1 : 0) +
        (p.overflow.mobile.hasOverflow ? 1 : 0),
      0,
    ),
    totalA11yViolations: pages.reduce((acc, p) => acc + p.a11yViolations.length, 0),
    a11yEnabled: Boolean(AxeBuilder),
  };

  const ok = failedPages === 0 && pages.length > 0;
  const home = pages[0]?.screenshots || { desktop: null, mobile: null };

  return {
    ok,
    url: startUrl,
    durationMs,
    summary,
    pages,
    collectedPages,
    idsByUrl,
    screenshots: home,
    outDir,
  };
}
