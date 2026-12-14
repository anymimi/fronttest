#!/usr/bin/env node
/**
 * Deterministic 0-token unit tests for Front Test checks, config, discovery,
 * diff, and CI/evidence reporters (`node --test scripts/test-checks.mjs`).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  checkBrokenLinks,
  checkPerformance,
  checkSecurityHeaders,
  checkSeo,
  extractPerformanceMetrics,
  fingerprintIssue,
  linksToVerify,
  normalizeMessage,
  pagePath,
  parseHtml,
  runPageChecks,
} from '../src/checks/index.mjs';
import {
  CONFIG_FILENAME,
  DEFAULT_CONFIG,
  evaluateThresholds,
  filterIssuesByConfig,
  loadConfig,
  matchesUrlFilter,
  validateConfig,
} from '../src/config.mjs';
import { diffReports } from '../src/diff.mjs';
import {
  discoverFromSitemap,
  discoverFromUrlsFile,
  extractCrawlLinks,
  parseSitemapXml,
  parseUrlsText,
  routesToUrls,
} from '../src/discovery.mjs';
import {
  buildSarifReport,
  formatEvidenceBundles,
  formatIssueEvidenceBundle,
  formatJUnit,
  formatMarkdownSummary,
  formatSarif,
  redactSensitiveText,
  SARIF_SCHEMA,
  SARIF_VERSION,
} from '../src/reporters/index.mjs';

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'front-test-checks-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Minimal strict XML tag-balance & escaping validator (0-dep). */
function assertWellFormedXml(xml) {
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'XML declaration missing');
  // Must not contain raw C0 control chars except \t, \n, \r
  for (let i = 0; i < xml.length; i += 1) {
    const code = xml.charCodeAt(i);
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
      assert.fail(`Invalid XML control char 0x${code.toString(16)} at index ${i}`);
    }
  }
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '');
  const stack = [];
  const tokenRe = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"<]*")*)\s*(\/?)>|([^<]+)/g;
  let lastIndex = 0;
  let match;
  while ((match = tokenRe.exec(body)) !== null) {
    assert.equal(match.index, lastIndex, `Malformed XML token near: ${body.slice(lastIndex, lastIndex + 40)}`);
    lastIndex = tokenRe.lastIndex;
    const [, closing, tag, , selfClosing, text] = match;
    if (text !== undefined) {
      assert.ok(!text.includes('>'), `Unescaped '>' in XML text: ${text}`);
      // Ensure no stray unescaped ampersands
      assert.ok(!/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(text), `Unescaped '&' in XML text: ${text}`);
      continue;
    }
    if (closing) {
      const top = stack.pop();
      assert.equal(top, tag, `Mismatched closing tag </${tag}> (expected </${top}>)`);
    } else if (!selfClosing) {
      stack.push(tag);
    }
  }
  assert.equal(lastIndex, body.length, `Trailing unparsed XML near: ${body.slice(lastIndex, lastIndex + 40)}`);
  assert.deepEqual(stack, [], `Unclosed XML tags: ${stack.join(', ')}`);
}

// ---------------------------------------------------------------------------
// 1. Broken Links
// ---------------------------------------------------------------------------
describe('checkBrokenLinks', () => {
  it('flags 4xx sub-resources, broken same-origin hrefs, and missing #anchors', () => {
    const html = `<!doctype html>
      <html lang="en"><body>
        <h1 id="intro">Intro</h1>
        <a href="#intro">Valid anchor</a>
        <a href="#missing-section">Broken anchor</a>
        <a href="/about">About</a>
        <a href="/gone">Gone</a>
        <a href="https://ext.example/404">External</a>
      </body></html>`;
    const page = {
      url: 'https://app.example.com/',
      status: 200,
      html,
      resources: [
        { url: 'https://app.example.com/static/app.js', status: 404, type: 'script' },
        { url: 'https://app.example.com/favicon.ico', status: 404, type: 'image' },
        { url: 'https://app.example.com/api/me', status: 401, type: 'fetch' },
        { url: 'https://app.example.com/api/crash', status: 500, type: 'fetch' },
      ],
      linkStatuses: {
        'https://app.example.com/about': 200,
        'https://app.example.com/gone': 404,
        'https://ext.example/404': 404,
      },
    };

    const issues = checkBrokenLinks(page);
    const rules = issues.map((i) => `${i.rule}:${i.severity}`);
    assert.ok(rules.includes('links/broken-resource:serious'), '404 script should be serious');
    assert.ok(rules.includes('links/broken-resource:minor'), '404 favicon should be minor');
    assert.ok(rules.includes('links/missing-anchor:moderate'), 'missing #anchor should be moderate');
    assert.ok(rules.includes('links/broken-href:serious'), 'same-origin 404 href should be serious');
    // False-positive guards:
    assert.ok(!issues.some((i) => i.evidence?.includes('/api/me')), '401 fetch should be ignored');
    assert.ok(!issues.some((i) => i.evidence?.includes('/api/crash')), '500 resource skipped unless includeServerErrors');
    assert.ok(!issues.some((i) => i.evidence?.includes('ext.example')), 'external links skipped when externalLinks=false');
    assert.ok(!issues.some((i) => i.evidence?.includes('#intro')), 'valid #intro anchor must not be flagged');
  });

  it('respects externalLinks opt-in and ignores external bot-wall statuses (403/429/999)', () => {
    const html = `<html><body>
      <a href="https://ext.example/missing">Missing</a>
      <a href="https://linkedin.example/profile">Bot wall</a>
      <a href="https://rate.example/page">Rate limited</a>
    </body></html>`;
    const page = {
      url: 'https://app.example.com/',
      html,
      linkStatuses: {
        'https://ext.example/missing': 404,
        'https://linkedin.example/profile': 999,
        'https://rate.example/page': 429,
      },
    };
    assert.deepEqual(linksToVerify(page, { externalLinks: false }), []);
    assert.equal(linksToVerify(page, { externalLinks: true }).length, 3);

    const issues = checkBrokenLinks(page, { externalLinks: true });
    assert.equal(issues.length, 1);
    assert.equal(issues[0].rule, 'links/broken-external-href');
    assert.equal(issues[0].severity, 'moderate');
  });

  it('ignores non-navigation schemes, SPA hash routes, #top, and validates cross-page anchors', () => {
    const html = `<html><body>
      <a href="mailto:test@example.com">Mail</a>
      <a href="tel:+1234567890">Phone</a>
      <a href="javascript:void(0)">JS</a>
      <a href="#top">Top</a>
      <a href="#/dashboard/settings">Hash Router</a>
      <a href="#!/legacy">Hashbang</a>
      <a href="#:~:text=hello">Text fragment</a>
      <a name="legacy-anchor">Legacy</a>
      <a href="#legacy-anchor">Jump to legacy</a>
      <a href="/docs#missing">Cross-page missing</a>
      <a href="/docs#install">Cross-page valid</a>
    </body></html>`;
    const issues = checkBrokenLinks(
      { url: 'https://app.example.com/', html },
      { idsByUrl: { 'https://app.example.com/docs': ['install'] } },
    );
    assert.equal(issues.length, 1);
    assert.equal(issues[0].rule, 'links/missing-anchor');
    assert.ok(issues[0].target.endsWith('/docs#missing'));
  });
});

// ---------------------------------------------------------------------------
// 2. SEO
// ---------------------------------------------------------------------------
describe('checkSeo', () => {
  const CLEAN_HTML = `<!doctype html>
    <html lang="en-US">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Front Test — Deterministic Web Auditor</title>
        <meta name="description" content="Zero-token frontend health checks for CI pipelines." />
        <link rel="canonical" href="https://example.com/" />
      </head>
      <body>
        <main>
          <h1>Front Test</h1>
          <svg><title>Logo Icon</title></svg>
          <!-- <h1>Commented out heading</h1> -->
          <script>const html = '<h1>Not real</h1>';</script>
        </main>
      </body>
    </html>`;

  it('produces zero issues on a clean HTML document (with SVG title and script/comment guards)', () => {
    const issues = checkSeo({ url: 'https://example.com/', status: 200, html: CLEAN_HTML });
    assert.deepEqual(issues, []);
  });

  it('detects missing title, description, lang, h1, canonical, and viewport', () => {
    const issues = checkSeo({ url: 'https://example.com/', status: 200, html: '<html><head></head><body><p>Bare</p></body></html>' });
    const rules = new Set(issues.map((i) => i.rule));
    for (const expected of [
      'seo/missing-title',
      'seo/missing-description',
      'seo/missing-lang',
      'seo/missing-h1',
      'seo/missing-canonical',
      'seo/missing-viewport',
    ]) {
      assert.ok(rules.has(expected), `Expected ${expected}`);
    }
  });

  it('detects long title/description, multiple h1s, invalid lang, conflicting canonicals, and zoom-disabled viewport', () => {
    const longTitle = 'A'.repeat(85);
    const longDesc = 'D'.repeat(180);
    const html = `<!doctype html>
      <html lang="not_a_valid_lang_tag!">
        <head>
          <title>${longTitle}</title>
          <meta name="description" content="${longDesc}" />
          <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
          <link rel="canonical" href="https://example.com/a" />
          <link rel="canonical" href="https://example.com/b" />
        </head>
        <body><h1>One</h1><h1>Two</h1></body>
      </html>`;
    const issues = checkSeo({ url: 'https://example.com/', status: 200, html });
    const rules = new Set(issues.map((i) => i.rule));
    assert.ok(rules.has('seo/long-title'));
    assert.ok(rules.has('seo/long-description'));
    assert.ok(rules.has('seo/invalid-lang'));
    assert.ok(rules.has('seo/multiple-h1'));
    assert.ok(rules.has('seo/multiple-canonicals'));
    assert.ok(rules.has('seo/viewport-zoom-disabled'));
  });

  it('skips non-HTML, 4xx/5xx error pages, and relaxes description/canonical on noindex pages', () => {
    assert.deepEqual(
      checkSeo({ url: 'https://example.com/api', status: 200, contentType: 'application/json', html: '{}' }),
      [],
    );
    assert.deepEqual(
      checkSeo({ url: 'https://example.com/404', status: 404, html: '<html><body>Not found</body></html>' }),
      [],
    );
    const noindexHtml = `<html lang="en"><head>
      <title>Admin Login</title>
      <meta name="robots" content="noindex, nofollow" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
    </head><body><h1>Sign in</h1></body></html>`;
    assert.deepEqual(checkSeo({ url: 'https://example.com/login', status: 200, html: noindexHtml }), []);
  });
});

// ---------------------------------------------------------------------------
// 3. Security Headers + Mixed Content
// ---------------------------------------------------------------------------
describe('checkSecurityHeaders', () => {
  const SECURE_HEADERS = {
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self'",
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };

  it('produces zero issues for a properly hardened HTTPS response', () => {
    const issues = checkSecurityHeaders({
      url: 'https://secure.example.com/',
      status: 200,
      headers: SECURE_HEADERS,
      html: '<html><body><img src="https://cdn.example.com/a.png"></body></html>',
      resources: [{ url: 'https://secure.example.com/app.js', type: 'script' }],
    });
    assert.deepEqual(issues, []);
  });

  it('flags missing CSP, HSTS, nosniff, Referrer-Policy, frame protection, and active/passive mixed content', () => {
    const issues = checkSecurityHeaders({
      url: 'https://app.example.com/',
      status: 200,
      headers: { 'content-type': 'text/html' },
      html: '<html><body><img src="http://cdn.example.com/pic.jpg"></body></html>',
      resources: [{ url: 'http://cdn.example.com/evil.js', type: 'script' }],
    });
    const byRule = Object.fromEntries(issues.map((i) => [i.rule, i]));
    assert.equal(byRule['security/missing-csp']?.severity, 'moderate');
    assert.equal(byRule['security/missing-hsts']?.severity, 'moderate');
    assert.equal(byRule['security/missing-nosniff']?.severity, 'minor');
    assert.equal(byRule['security/missing-referrer-policy']?.severity, 'minor');
    assert.equal(byRule['security/missing-frame-protection']?.severity, 'moderate');
    assert.equal(byRule['security/mixed-content-active']?.severity, 'serious');
    assert.equal(byRule['security/mixed-content-passive']?.severity, 'moderate');
  });

  it('applies false-positive guards for localhost, plain HTTP HSTS, report-only CSP, and X-Frame-Options', () => {
    // Localhost skipped by default
    const localIssues = checkSecurityHeaders({
      url: 'http://127.0.0.1:3000/',
      status: 200,
      headers: { 'content-type': 'text/html' },
    });
    assert.deepEqual(localIssues, []);

    // Plain HTTP does not require HSTS
    const httpIssues = checkSecurityHeaders({
      url: 'http://staging.example.com/',
      status: 200,
      headers: {
        'content-security-policy-report-only': "default-src 'self'",
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'same-origin',
        'x-frame-options': 'DENY',
      },
    });
    assert.equal(httpIssues.length, 1);
    assert.equal(httpIssues[0].rule, 'security/csp-report-only');
    assert.equal(httpIssues[0].severity, 'minor');

    // Weak HSTS and unsafe-url referrer
    const weakIssues = checkSecurityHeaders({
      url: 'https://app.example.com/',
      status: 200,
      headers: {
        ...SECURE_HEADERS,
        'Strict-Transport-Security': 'max-age=3600',
        'Referrer-Policy': 'unsafe-url',
      },
    });
    const rules = new Set(weakIssues.map((i) => i.rule));
    assert.ok(rules.has('security/weak-hsts'));
    assert.ok(rules.has('security/weak-referrer-policy'));
  });
});

// ---------------------------------------------------------------------------
// 4. Performance
// ---------------------------------------------------------------------------
describe('checkPerformance', () => {
  it('produces zero issues when Web Vitals and transfer weight are healthy', () => {
    const page = {
      url: 'https://app.example.com/',
      status: 200,
      viewport: 'desktop',
      performance: {
        navigation: { startTime: 0, responseStart: 220, transferSize: 45_000 },
        paint: [{ name: 'first-contentful-paint', startTime: 650 }],
        lcp: [{ startTime: 1100 }, { startTime: 1650 }],
        layoutShifts: [
          { value: 0.04, hadRecentInput: false },
          { value: 0.5, hadRecentInput: true }, // ignored per CLS spec
        ],
        resources: [{ transferSize: 200_000 }, { transferSize: 150_000 }],
      },
    };
    const metrics = extractPerformanceMetrics(page.performance);
    assert.equal(metrics.ttfbMs, 220);
    assert.equal(metrics.lcpMs, 1650);
    assert.equal(metrics.fcpMs, 650);
    assert.equal(metrics.cls, 0.04);
    assert.equal(metrics.transferBytes, 395_000);
    assert.deepEqual(checkPerformance(page), []);
  });

  it('flags moderate and serious thresholds for LCP, CLS, TTFB, and page weight', () => {
    const moderateIssues = checkPerformance({
      url: 'https://app.example.com/heavy',
      status: 200,
      performance: { lcpMs: 3100, cls: 0.15, ttfbMs: 1000, transferBytes: 2_000_000 },
    });
    assert.equal(moderateIssues.length, 4);
    assert.ok(moderateIssues.every((i) => i.severity === 'moderate'));

    const seriousIssues = checkPerformance({
      url: 'https://app.example.com/slow',
      status: 200,
      performance: { lcpMs: 5200, cls: 0.42, ttfbMs: 2400, transferBytes: 4_500_000 },
    });
    assert.equal(seriousIssues.length, 4);
    assert.ok(seriousIssues.every((i) => i.severity === 'serious'));
  });

  it('skips 4xx/5xx error pages and supports custom threshold overrides', () => {
    assert.deepEqual(
      checkPerformance({ url: 'https://app.example.com/500', status: 500, performance: { lcpMs: 9000 } }),
      [],
    );
    const custom = checkPerformance(
      { url: 'https://app.example.com/', status: 200, performance: { lcpMs: 1200 } },
      { thresholds: { lcpMs: { moderate: 1000, serious: 1500 } } },
    );
    assert.equal(custom.length, 1);
    assert.equal(custom[0].rule, 'perf/lcp');
    assert.equal(custom[0].severity, 'moderate');
  });
});

// ---------------------------------------------------------------------------
// 5. runPageChecks orchestrator & Fingerprints
// ---------------------------------------------------------------------------
describe('runPageChecks & fingerprint stability', () => {
  it('runs enabled checks, respects category toggles, and sorts by severity', () => {
    const page = {
      url: 'https://example.com/',
      status: 200,
      headers: { 'content-type': 'text/html' },
      html: '<html><body><a href="#nope">Broken</a></body></html>',
      performance: { lcpMs: 5000 },
    };
    const all = runPageChecks(page);
    assert.ok(all.some((i) => i.category === 'seo'));
    assert.ok(all.some((i) => i.category === 'security'));
    assert.ok(all.some((i) => i.category === 'performance'));
    assert.ok(all.some((i) => i.category === 'broken-link'));
    assert.equal(all[0].id, 'iss-001');

    const onlySeo = runPageChecks(page, {
      categories: { security: false, performance: false, 'broken-link': false },
    });
    assert.ok(onlySeo.length > 0);
    assert.ok(onlySeo.every((i) => i.category === 'seo'));
  });

  it('produces stable fingerprints across hosts, build hashes, numbers, and languages', () => {
    assert.equal(pagePath('https://staging.example.com/blog/post/?utm=1#top'), '/blog/post');
    assert.equal(pagePath('https://prod.example.com/blog/post'), '/blog/post');
    assert.equal(
      normalizeMessage('Failed req 550e8400-e29b-41d4-a716-446655440000 in 1234ms for chunk a1b2c3d4e5.js'),
      normalizeMessage('Failed req 11111111-2222-3333-4444-555555555555 in 987ms for chunk 9f8e7d6c5b.js'),
    );

    const fpStagingEn = fingerprintIssue({
      category: 'seo',
      page: 'https://staging.example.com/pricing/',
      viewport: 'desktop',
      rule: 'seo/missing-title',
      message: 'Page has no <title>',
    });
    const fpProdZh = fingerprintIssue({
      category: 'seo',
      page: 'https://example.com/pricing?ref=nav',
      viewport: 'desktop',
      rule: 'seo/missing-title',
      message: '頁面缺少 <title>',
    });
    assert.equal(fpStagingEn, fpProdZh);
    assert.match(fpStagingEn, /^[0-9a-f]{16}$/);

    // Legacy issues without `rule` still stabilize numbers & hashes
    const fpLegacyA = fingerprintIssue({
      category: 'console',
      page: 'https://staging.example.com/app',
      viewport: null,
      message: 'Console error',
      evidence: 'TypeError at bundle.a1b2c3d4.js:42:10',
    });
    const fpLegacyB = fingerprintIssue({
      category: 'console',
      page: 'https://prod.example.com/app',
      viewport: null,
      message: 'Console error',
      evidence: 'TypeError at bundle.9f8e7d6c.js:99:3',
    });
    assert.equal(fpLegacyA, fpLegacyB);

    // Different viewport or target yields distinct fingerprint
    const fpMobile = fingerprintIssue({
      category: 'seo',
      page: 'https://example.com/pricing',
      viewport: 'mobile',
      rule: 'seo/missing-title',
    });
    assert.notEqual(fpStagingEn, fpMobile);
  });
});

// ---------------------------------------------------------------------------
// 6. Config Loader & Schema Validation
// ---------------------------------------------------------------------------
describe('config.mjs', () => {
  it('returns defaults without writing when front-test.config.json is absent', () => {
    withTempDir((dir) => {
      const loaded = loadConfig({ cwd: dir });
      assert.equal(loaded.found, false);
      assert.equal(loaded.path, null);
      assert.equal(loaded.config.maxPages, DEFAULT_CONFIG.maxPages);
      assert.equal(fs.existsSync(path.join(dir, CONFIG_FILENAME)), false, 'Must NEVER write config file');
    });
  });

  it('loads and validates a full front-test.config.json', () => {
    withTempDir((dir) => {
      const cfgPath = path.join(dir, CONFIG_FILENAME);
      fs.writeFileSync(
        cfgPath,
        JSON.stringify({
          maxPages: 25,
          include: ['/docs/**', '/^\\/blog\\/[0-9]+$/'],
          exclude: ['/admin/**'],
          viewports: [{ name: 'tablet', width: 768, height: 1024 }],
          thresholds: {
            severity: 'moderate',
            categories: { seo: true, security: false },
            performance: { lcpMs: { moderate: 2000, serious: 3500 } },
          },
          a11y: { minImpact: 'serious' },
          ignore: { console: ['ResizeObserver loop', '/third-party/i'], issues: ['deadbeef12345678'] },
          externalLinks: true,
          auth: { storageState: './auth.json', headers: { 'X-Test': '1' } },
          failOn: 'new',
        }),
      );
      const { config, found, path: loadedPath } = loadConfig({ cwd: dir });
      assert.equal(found, true);
      assert.equal(loadedPath, cfgPath);
      assert.equal(config.maxPages, 25);
      assert.equal(config.externalLinks, true);
      assert.equal(config.failOn, 'new');
      assert.equal(config.thresholds.categories.security, false);
      assert.equal(config.a11y.minImpact, 'serious');
    });
  });

  it('rejects invalid config fields with clear ECONFIGINVALID errors', () => {
    assert.throws(
      () => validateConfig({ unknownKey: 1, maxPages: 0, failOn: 'always', externalLinks: 'yes' }),
      (err) => {
        assert.equal(err.code, 'ECONFIGINVALID');
        assert.ok(err.errors.some((e) => e.includes('unknownKey')));
        assert.ok(err.errors.some((e) => e.includes('maxPages')));
        assert.ok(err.errors.some((e) => e.includes('failOn')));
        assert.ok(err.errors.some((e) => e.includes('externalLinks')));
        return true;
      },
    );

    assert.throws(
      () =>
        validateConfig({
          ignore: { console: ['[unclosed-regex'] },
          a11y: { minImpact: 'extreme' },
          viewports: [
            { name: 'dup', width: 100, height: 800 },
            { name: 'dup', width: 800, height: 800 },
          ],
          thresholds: {
            severity: 'fatal',
            categories: { seo: 'on' },
            performance: { lcpMs: { moderate: 3000, serious: 2000 } },
          },
          auth: { headers: { Authorization: 123 } },
        }),
      (err) => {
        assert.equal(err.code, 'ECONFIGINVALID');
        assert.ok(err.errors.length >= 7, `Expected multiple clear errors, got: ${err.errors.join('; ')}`);
        return true;
      },
    );

    withTempDir((dir) => {
      assert.throws(
        () => loadConfig({ configPath: 'does-not-exist.json', cwd: dir }),
        (err) => err.code === 'ECONFIGNOTFOUND',
      );
      const badJson = path.join(dir, 'bad.json');
      fs.writeFileSync(badJson, '{ broken json');
      assert.throws(
        () => loadConfig({ configPath: badJson, cwd: dir }),
        (err) => err.code === 'ECONFIGINVALID',
      );
    });
  });

  it('filters URLs, issues, and evaluates thresholds for failOn any vs new', () => {
    assert.equal(matchesUrlFilter('https://example.com/docs/intro', { include: ['/docs/**'], exclude: ['/docs/draft*'] }), true);
    assert.equal(matchesUrlFilter('https://example.com/docs/draft-1', { include: ['/docs/**'], exclude: ['/docs/draft*'] }), false);
    assert.equal(matchesUrlFilter('https://example.com/blog/2026', { include: ['/\\/blog\\/\\d{4}$/'] }), true);

    const config = validateConfig({
      thresholds: { severity: 'serious', categories: { seo: false } },
      a11y: { minImpact: 'serious' },
      ignore: { console: ['ResizeObserver'], issues: ['fp-ignored'] },
      failOn: 'new',
    });

    const filtered = filterIssuesByConfig(
      [
        { category: 'seo', severity: 'serious', fingerprint: 'fp-1' },
        { category: 'a11y', severity: 'moderate', fingerprint: 'fp-2' },
        { category: 'a11y', severity: 'serious', fingerprint: 'fp-3' },
        { category: 'console', severity: 'serious', evidence: 'ResizeObserver loop completed', fingerprint: 'fp-4' },
        { category: 'http', severity: 'critical', fingerprint: 'fp-ignored' },
      ],
      config,
    );
    assert.deepEqual(filtered.map((i) => i.fingerprint), ['fp-3']);

    // failOn: 'new' passes when the only serious issue is persisting (not in diff.new)
    const evalPass = evaluateThresholds(filtered, config, { diff: { new: [] } });
    assert.equal(evalPass.ok, true);
    const evalFail = evaluateThresholds(filtered, config, { diff: { new: filtered } });
    assert.equal(evalFail.ok, false);
  });
});

// ---------------------------------------------------------------------------
// 7. Discovery (Sitemap, --urls, Crawl links, Plan routes)
// ---------------------------------------------------------------------------
describe('discovery.mjs', () => {
  it('parses sitemap.xml with CDATA, entities, find/replace host rewrite, and include/exclude', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <!-- comment -->
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://prod.example.com/</loc></url>
        <url><loc><![CDATA[https://prod.example.com/search?a=1&b=2]]></loc></url>
        <url><loc>https://prod.example.com/docs?x=1&amp;y=2</loc></url>
        <url><loc>https://prod.example.com/admin/secret</loc></url>
        <url><loc>https://prod.example.com/#ignored-hash</loc></url>
      </urlset>`;
    const parsed = parseSitemapXml(xml, {
      rewrite: { find: 'https://prod.example.com', replace: 'http://127.0.0.1:4173' },
      exclude: ['/admin/**'],
    });
    assert.equal(parsed.type, 'urlset');
    assert.deepEqual(parsed.urls, [
      'http://127.0.0.1:4173/',
      'http://127.0.0.1:4173/search?a=1&b=2',
      'http://127.0.0.1:4173/docs?x=1&y=2',
    ]);
  });

  it('follows sitemapindex recursively via fetchImpl', async () => {
    const fixtures = {
      'https://example.com/sitemap.xml': `<sitemapindex>
        <sitemap><loc>https://example.com/sitemap-pages.xml</loc></sitemap>
        <sitemap><loc>https://example.com/sitemap-blog.xml</loc></sitemap>
      </sitemapindex>`,
      'https://example.com/sitemap-pages.xml': '<urlset><url><loc>https://example.com/about</loc></url></urlset>',
      'https://example.com/sitemap-blog.xml': '<urlset><url><loc>https://example.com/blog/1</loc></url></urlset>',
    };
    const fetchImpl = async (url) => ({
      ok: Boolean(fixtures[url]),
      status: fixtures[url] ? 200 : 404,
      text: async () => fixtures[url] || '',
    });

    const urls = await discoverFromSitemap('https://example.com/sitemap.xml', { fetchImpl });
    assert.deepEqual(urls, ['https://example.com/about', 'https://example.com/blog/1']);
  });

  it('parses --urls file ignoring comments & blanks and extracts same-origin crawl links', () => {
    withTempDir((dir) => {
      const file = path.join(dir, 'urls.txt');
      fs.writeFileSync(file, '# comment\n\n/pricing\nhttps://example.com/about#team\n/pricing\n');
      const urls = discoverFromUrlsFile(file, { baseUrl: 'https://example.com' });
      assert.deepEqual(urls, ['https://example.com/pricing', 'https://example.com/about']);
    });

    assert.deepEqual(parseUrlsText('/a\n/b\n', { baseUrl: 'https://example.com', exclude: ['/b'] }), [
      'https://example.com/a',
    ]);

    const crawlHtml = `<html><body>
      <a href="/docs">Docs</a>
      <a href="/docs#section">Docs dup</a>
      <a href="/logo.png">Image</a>
      <a href="https://other.com/page">External</a>
      <a href="mailto:a@b.c">Mail</a>
      <a href="/admin">Admin</a>
    </body></html>`;
    const links = extractCrawlLinks(
      { pageUrl: 'https://example.com/', html: crawlHtml },
      { exclude: ['/admin'] },
    );
    assert.deepEqual(links, ['https://example.com/docs']);
  });

  it('converts planProject routes into concrete URLs with base path & optional paramValues', () => {
    const plan = { routes: ['/', '/login', '/users/:id', '/posts/[slug]', '/files/*', '/about'] };
    assert.deepEqual(routesToUrls(plan, 'https://preview.example.com/app'), [
      'https://preview.example.com/app/',
      'https://preview.example.com/app/login',
      'https://preview.example.com/app/about',
    ]);
    assert.deepEqual(
      routesToUrls(plan, 'https://example.com', { paramValues: { id: '42', slug: 'hello-world' } }),
      [
        'https://example.com/',
        'https://example.com/login',
        'https://example.com/users/42',
        'https://example.com/posts/hello-world',
        'https://example.com/about',
      ],
    );
  });
});

// ---------------------------------------------------------------------------
// 8. Diff
// ---------------------------------------------------------------------------
describe('diffReports', () => {
  it('classifies new, fixed, and persisting findings by stable fingerprint', () => {
    const base = {
      issues: [
        { id: 'iss-001', category: 'seo', rule: 'seo/missing-title', page: 'https://staging.example.com/', severity: 'serious', message: 'Missing title' },
        { id: 'iss-002', category: 'seo', rule: 'seo/missing-h1', page: 'https://staging.example.com/old', severity: 'moderate', message: 'Missing h1' },
      ],
    };
    const head = {
      issues: [
        { id: 'iss-001', category: 'seo', rule: 'seo/missing-title', page: 'https://prod.example.com/', severity: 'serious', message: 'Missing title' },
        { id: 'iss-002', category: 'security', rule: 'security/missing-csp', page: 'https://prod.example.com/', severity: 'moderate', message: 'Missing CSP' },
      ],
    };
    const diff = diffReports(base, head);
    assert.equal(diff.summary.persistingCount, 1);
    assert.equal(diff.summary.fixedCount, 1);
    assert.equal(diff.summary.newCount, 1);
    assert.equal(diff.persisting[0].rule, 'seo/missing-title');
    assert.equal(diff.fixed[0].rule, 'seo/missing-h1');
    assert.equal(diff.new[0].rule, 'security/missing-csp');
  });
});

// ---------------------------------------------------------------------------
// 9. Reporters (JUnit, SARIF, Markdown, Evidence Bundle)
// ---------------------------------------------------------------------------
describe('reporters', () => {
  const sampleReport = {
    run: { id: 'run-001', target: 'https://example.com/', durationMs: 2450, createdAt: '2026-12-14T00:00:00Z', status: 'failed' },
    summary: { ok: false, totalIssues: 2, pagesTotal: 2, pagesPassed: 1 },
    pages: [{ url: 'https://example.com/', durationMs: 1200 }, { url: 'https://example.com/ok', durationMs: 800 }],
    issues: [
      {
        id: 'iss-001',
        severity: 'serious',
        category: 'seo',
        rule: 'seo/missing-title',
        page: 'https://example.com/',
        viewport: 'desktop',
        message: 'Page has no <title> & "quotes" \u0007control',
        evidence: 'no <title> element',
        suggestion: 'Add a <title> tag.',
      },
      {
        id: 'iss-002',
        severity: 'moderate',
        category: 'test-integrity',
        rule: 'integrity/weak-assertion',
        page: 'src/app.test.ts:42',
        viewport: null,
        message: 'Found weak test assertion',
        evidence: 'expect(true).toEqual(true)',
        suggestion: 'Replace with a real assertion.',
      },
    ],
  };

  it('emits well-formed JUnit XML with proper escaping and clean-run passing testcase', () => {
    const xml = formatJUnit(sampleReport);
    assertWellFormedXml(xml);
    assert.ok(xml.includes('tests="3" failures="2"'));
    assert.ok(xml.includes('&lt;title&gt; &amp; &quot;quotes&quot;'));
    assert.ok(!xml.includes('\u0007'), 'Invalid XML control chars must be stripped');

    const cleanXml = formatJUnit({ run: { target: 'https://example.com/' }, issues: [], pages: [{ url: 'https://example.com/' }] });
    assertWellFormedXml(cleanXml);
    assert.ok(cleanXml.includes('tests="1" failures="0"'));
  });

  it('emits valid SARIF 2.1.0 with deduplicated rules, levels, fingerprints, and line regions', () => {
    const sarif = buildSarifReport(sampleReport);
    assert.equal(sarif.$schema, SARIF_SCHEMA);
    assert.equal(sarif.version, SARIF_VERSION);
    assert.equal(sarif.runs.length, 1);

    const run = sarif.runs[0];
    assert.equal(run.tool.driver.name, 'front-test');
    assert.equal(run.tool.driver.rules.length, 2);
    assert.equal(run.results.length, 2);

    const ruleIds = new Set(run.tool.driver.rules.map((r) => r.id));
    for (const res of run.results) {
      assert.ok(ruleIds.has(res.ruleId), `Result ruleId ${res.ruleId} must exist in driver.rules`);
      assert.ok(['error', 'warning', 'note'].includes(res.level));
      assert.match(res.partialFingerprints.primaryLocationLineHash, /^[0-9a-f]{16}$/);
    }
    assert.equal(run.results[0].level, 'error');
    assert.equal(run.results[1].level, 'warning');
    assert.equal(run.results[1].locations[0].physicalLocation.artifactLocation.uri, 'src/app.test.ts');
    assert.equal(run.results[1].locations[0].physicalLocation.region.startLine, 42);

    // JSON round-trip check
    const raw = formatSarif(sampleReport);
    assert.deepEqual(JSON.parse(raw), sarif);
  });

  it('emits CI Markdown summary supporting custom t() and diff counts', () => {
    const t = (key) => (key === 'report.md.heading' ? '前端檢測摘要' : key);
    const md = formatMarkdownSummary(
      { ...sampleReport, diff: { new: [sampleReport.issues[0]], fixed: [], persisting: [sampleReport.issues[1]] } },
      { t, maxIssues: 1 },
    );
    assert.ok(md.includes('## 前端檢測摘要 — FAILED'));
    assert.ok(md.includes('Comparison vs Baseline'));
    assert.ok(md.includes('| 1 | 0 | 1 |'));
    assert.ok(md.includes('1 more finding(s) omitted'));
  });

  it('caps evidence bundles strictly and redacts secrets/tokens/cookies', () => {
    const secretText =
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret\nCookie: sid=abc123\nhttps://user:hunter2@api.example.com/v1?token=supersecret';
    const redacted = redactSensitiveText(secretText);
    assert.ok(!redacted.includes('eyJhbGciOiJIUzI1NiJ9'));
    assert.ok(!redacted.includes('sid=abc123'));
    assert.ok(!redacted.includes('hunter2'));
    assert.ok(!redacted.includes('supersecret'));

    const hugeIssue = {
      ...sampleReport.issues[0],
      evidence: `${secretText}\n${'X'.repeat(5000)}`,
    };
    const bundle = formatIssueEvidenceBundle(hugeIssue, { maxChars: 600, runId: 'run-001' });
    assert.ok(bundle.length <= 600, `Bundle length ${bundle.length} exceeded maxChars 600`);
    assert.ok(!bundle.includes('hunter2'));
    assert.ok(bundle.includes('iss-001'));

    const batch = formatEvidenceBundles([hugeIssue, hugeIssue, hugeIssue, hugeIssue], {
      maxTotalChars: 900,
      maxPerIssueChars: 350,
    });
    assert.ok(batch.markdown.length <= 900);
    assert.ok(batch.included >= 1);
    assert.ok(batch.omitted >= 1);
    assert.equal(batch.truncated, true);
  });
});

// Sanity test for HTML parser helper directly
describe('parseHtml helper', () => {
  it('extracts baseHref, links, resources, and ignores comments/scripts', () => {
    const dom = parseHtml(
      '<html lang="zh-TW"><head><base href="/sub/"><title>Hi &amp; Bye</title></head><body><!-- <a href="/fake"> --><a href="page">P</a><img srcset="/a.png 1x, /b.png 2x"></body></html>',
    );
    assert.equal(dom.lang, 'zh-TW');
    assert.equal(dom.baseHref, '/sub/');
    assert.equal(dom.title, 'Hi & Bye');
    assert.deepEqual(dom.links.map((l) => l.href), ['page']);
    assert.deepEqual(dom.resources.map((r) => r.url), ['/a.png', '/b.png']);
  });
});
