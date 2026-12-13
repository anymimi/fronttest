/**
 * Front Test — 零配置即時網址自動測試引擎
 * Zero-Config Live URL Health Audit Engine (Playwright Chromium + optional axe-core).
 * Pure Node ESM.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('URL is required and must start with http:// or https://');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Only http:// and https:// are allowed.`);
  }
  return parsed;
}

/**
 * Dynamically resolve and load a package from multiple candidate roots:
 * 1. Repo's bundled reference-app web node_modules (for monorepo zero-config use)
 * 2. Current working directory (external project's node_modules)
 * 3. Tool root node_modules
 * 4. Standard ESM import fallback
 *
 * @param {string} packageName
 * @returns {Promise<any>}
 */
async function loadOptionalPackage(packageName) {
  const candidateRoots = [
    path.join(TOOL_ROOT, 'examples', 'reference-app', 'apps', 'web'),
    process.cwd(),
    TOOL_ROOT,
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

/**
 * Normalize an internal link URL for deduplication (strip hash).
 * @param {string} href
 * @param {string} origin
 * @returns {string | null}
 */
function normalizeCrawlUrl(href, origin) {
  try {
    const u = new URL(href);
    if (u.origin !== origin) return null;
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    // Skip obvious non-HTML asset links
    if (/\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|css|js|mjs|json|xml|woff2?)$/i.test(u.pathname)) {
      return null;
    }
    u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * Audit a single page on desktop & mobile viewports.
 */
async function auditSinglePage(context, url, { isHome, screenshotsDir, AxeBuilder, timeoutMs, failOnA11y }) {
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const serverErrors = [];
  const requestFailed = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err?.message || String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });
  page.on('requestfailed', (req) => {
    const failureText = req.failure()?.errorText || 'request failed';
    requestFailed.push(`${req.method()} ${req.url()} (${failureText})`);
  });

  let status = null;
  let title = '';
  let brokenImages = [];
  let desktopOverflow = { scrollWidth: 0, clientWidth: DESKTOP_VIEWPORT.width, hasOverflow: false };
  let mobileOverflow = { scrollWidth: 0, clientWidth: MOBILE_VIEWPORT.width, hasOverflow: false };
  let a11yViolations = [];
  let discoveredLinks = [];
  let navigationError = null;
  let desktopScreenshotPath = null;
  let mobileScreenshotPath = null;

  try {
    // 1. Desktop audit
    await page.setViewportSize(DESKTOP_VIEWPORT);
    const response = await page.goto(url, { waitUntil: 'networkidle', timeout: timeoutMs });
    status = response ? response.status() : null;
    title = await page.title().catch(() => '');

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

    // Discover same-origin links for crawling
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
        }));
      } catch {
        // Ignore axe runtime failures on restricted pages
      }
    }

    if (isHome) {
      desktopScreenshotPath = path.join(screenshotsDir, 'home-desktop.png');
      await page.screenshot({ path: desktopScreenshotPath, fullPage: true });
    }

    // 2. Mobile audit
    await page.setViewportSize(MOBILE_VIEWPORT);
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

    if (isHome) {
      mobileScreenshotPath = path.join(screenshotsDir, 'home-mobile.png');
      await page.screenshot({ path: mobileScreenshotPath, fullPage: true });
    }
  } catch (err) {
    navigationError = err instanceof Error ? err.message : String(err);
  } finally {
    await page.close();
  }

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
      checks,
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
 *
 * @param {string} targetUrl - Target http:// or https:// URL.
 * @param {{ outDir?: string, maxPages?: number, timeoutMs?: number, failOnA11y?: boolean }} [options]
 */
export async function runUrlAudit(targetUrl, options = {}) {
  const parsedUrl = validateAuditUrl(targetUrl);
  const startUrl = parsedUrl.toString();
  const origin = parsedUrl.origin;

  const maxPages = Math.max(1, Number.isFinite(Number(options.maxPages)) ? Number(options.maxPages) : 3);
  const timeoutMs = Number.isFinite(Number(options.timeoutMs)) ? Number(options.timeoutMs) : 20000;
  const failOnA11y = Boolean(options.failOnA11y);

  const outDir = options.outDir
    ? path.resolve(options.outDir)
    : path.resolve(process.cwd(), 'test-results', 'url-audit');
  const screenshotsDir = path.join(outDir, 'screenshots');
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const startedAt = Date.now();
  const { chromium } = await loadPlaywright();
  const AxeBuilder = await loadAxeBuilder();

  const browser = await chromium.launch({ headless: true });
  const pages = [];
  let screenshots = { desktop: null, mobile: null };

  try {
    const context = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      ignoreHTTPSErrors: true,
    });

    const queue = [startUrl];
    const visited = new Set();

    while (queue.length > 0 && pages.length < maxPages) {
      const currentUrl = queue.shift();
      if (!currentUrl || visited.has(currentUrl)) continue;
      visited.add(currentUrl);

      const isHome = pages.length === 0;
      const result = await auditSinglePage(context, currentUrl, {
        isHome,
        screenshotsDir,
        AxeBuilder,
        timeoutMs,
        failOnA11y,
      });

      pages.push(result.pageResult);
      if (isHome) {
        screenshots = result.screenshots;
      }

      if (pages.length < maxPages) {
        for (const href of result.discoveredLinks) {
          const normalized = normalizeCrawlUrl(href, origin);
          if (normalized && !visited.has(normalized) && !queue.includes(normalized)) {
            queue.push(normalized);
          }
        }
      }
    }

    await context.close();
  } finally {
    await browser.close();
  }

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
  const reportPath = path.join(outDir, 'front-test-report.json');

  const reportPayload = {
    ok,
    url: startUrl,
    auditedAt: new Date().toISOString(),
    durationMs,
    summary,
    pages,
    screenshots,
    reportPath,
  };

  fs.writeFileSync(reportPath, `${JSON.stringify(reportPayload, null, 2)}\n`, 'utf8');

  return {
    ok,
    url: startUrl,
    durationMs,
    summary,
    pages,
    screenshots,
    reportPath,
  };
}
