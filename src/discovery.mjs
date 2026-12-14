/**
 * URL discovery helpers (P0 #3, deterministic 0-token):
 * 1. Parse sitemap.xml (urlset + sitemapindex) with optional find/replace host rewrite
 * 2. Parse `--urls <file>` newline lists (ignoring `#` comments & blank lines)
 * 3. Extract & filter same-origin crawl links from HTML or href arrays
 * 4. Convert `planProject()` routes into concrete URLs for a base URL
 */

import fs from 'node:fs';
import { decodeEntities, parseHtml } from './checks/html.mjs';
import { safeUrl } from './checks/util.mjs';
import { matchesUrlFilter } from './config.mjs';

const ASSET_EXT_RE = /\.(png|jpe?g|gif|svg|webp|avif|ico|pdf|zip|tar|gz|mp4|mp3|wav|webm|css|js|mjs|cjs|json|xml|map|woff2?|ttf|eot|otf)$/i;

function normalizeDiscoveredUrl(rawUrl) {
  const parsed = safeUrl(rawUrl);
  if (!parsed) return null;
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  parsed.hash = '';
  return parsed.toString();
}

/**
 * Apply optional find/replace rewrite to a URL (e.g. rewrite prod sitemap URLs
 * to a staging or preview host). Supports string or `{ find, replace }` entries.
 * @param {string} url
 * @param {{ find?: string|RegExp, replace?: string } | Array<{ find: string|RegExp, replace: string }> | null} [rewrite]
 */
export function rewriteUrl(url, rewrite) {
  if (!rewrite) return url;
  const rules = Array.isArray(rewrite) ? rewrite : [rewrite];
  let current = String(url);
  for (const rule of rules) {
    if (!rule || rule.find === undefined || rule.find === null || rule.find === '') continue;
    const replacement = rule.replace ?? '';
    if (rule.find instanceof RegExp) {
      current = current.replace(rule.find, replacement);
    } else {
      current = current.split(String(rule.find)).join(String(replacement));
    }
  }
  return current;
}

function stripCdata(value) {
  return String(value).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

/**
 * Pure parser for sitemap.xml / sitemapindex XML text.
 * Returns `{ type: 'urlset' | 'sitemapindex' | 'unknown', urls: string[], sitemaps: string[] }`.
 *
 * @param {string} xml
 * @param {{ rewrite?: object|object[]|null, include?: string[], exclude?: string[], maxUrls?: number }} [options]
 */
export function parseSitemapXml(xml, options = {}) {
  const { rewrite = null, include = [], exclude = [], maxUrls = Infinity } = options;
  const clean = String(xml || '').replace(/<!--[\s\S]*?-->/g, '');
  const isIndex = /<\s*(?:[a-z0-9_-]+:)?sitemapindex\b/i.test(clean);
  const isUrlset = /<\s*(?:[a-z0-9_-]+:)?urlset\b/i.test(clean);

  const locs = [];
  const locRe = /<\s*(?:[a-z0-9_-]+:)?loc\b[^>]*>([\s\S]*?)<\s*\/\s*(?:[a-z0-9_-]+:)?loc\s*>/gi;
  let match;
  while ((match = locRe.exec(clean)) !== null) {
    const raw = decodeEntities(stripCdata(match[1])).trim();
    if (raw) locs.push(raw);
  }

  if (isIndex && !isUrlset) {
    const sitemaps = [];
    const seen = new Set();
    for (const loc of locs) {
      const normalized = normalizeDiscoveredUrl(loc);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        sitemaps.push(normalized);
      }
    }
    return { type: 'sitemapindex', urls: [], sitemaps };
  }

  const urls = [];
  const seen = new Set();
  for (const loc of locs) {
    const rewritten = rewriteUrl(loc, rewrite);
    const normalized = normalizeDiscoveredUrl(rewritten);
    if (!normalized || seen.has(normalized)) continue;
    if (!matchesUrlFilter(normalized, { include, exclude })) continue;
    seen.add(normalized);
    urls.push(normalized);
    if (urls.length >= maxUrls) break;
  }

  return {
    type: isUrlset ? 'urlset' : locs.length > 0 ? 'urlset' : 'unknown',
    urls,
    sitemaps: [],
  };
}

/**
 * Load URLs from a sitemap file path or http(s) URL (follows sitemapindex up to `maxDepth`).
 * Pass a custom `fetchImpl` in tests to keep everything deterministic and offline.
 *
 * @param {string} source - Local XML file path or http(s) URL.
 * @param {{ rewrite?: object|object[]|null, include?: string[], exclude?: string[], maxUrls?: number, maxDepth?: number, fetchImpl?: Function }} [options]
 * @returns {Promise<string[]>}
 */
export async function discoverFromSitemap(source, options = {}) {
  const { rewrite = null, include = [], exclude = [], maxUrls = 500, maxDepth = 2, fetchImpl = globalThis.fetch } = options;
  const visitedSitemaps = new Set();
  const collected = [];
  const seenUrls = new Set();

  async function readSource(src) {
    if (/^https?:\/\//i.test(src)) {
      if (typeof fetchImpl !== 'function') {
        throw new Error('fetch is not available to download sitemap URL');
      }
      const res = await fetchImpl(src);
      if (!res.ok) {
        const err = new Error(`Failed to fetch sitemap ${src}: HTTP ${res.status}`);
        err.code = 'ESITEMAPFETCH';
        throw err;
      }
      return await res.text();
    }
    return fs.readFileSync(src, 'utf8');
  }

  async function walk(src, depth) {
    if (visitedSitemaps.has(src) || collected.length >= maxUrls) return;
    visitedSitemaps.add(src);
    const xml = await readSource(src);
    const parsed = parseSitemapXml(xml, { rewrite, include, exclude, maxUrls: maxUrls - collected.length });
    for (const u of parsed.urls) {
      if (!seenUrls.has(u)) {
        seenUrls.add(u);
        collected.push(u);
        if (collected.length >= maxUrls) return;
      }
    }
    if (parsed.type === 'sitemapindex' && depth < maxDepth) {
      for (const child of parsed.sitemaps) {
        if (collected.length >= maxUrls) break;
        await walk(child, depth + 1);
      }
    }
  }

  await walk(source, 0);
  return collected;
}

/**
 * Parse a newline-delimited list of URLs or paths (used by `--urls <file>`).
 * Ignores blank lines and `#` comments. Relative paths require `baseUrl`.
 *
 * @param {string} text
 * @param {{ baseUrl?: string|null, rewrite?: object|object[]|null, include?: string[], exclude?: string[], maxUrls?: number }} [options]
 * @returns {string[]}
 */
export function parseUrlsText(text, options = {}) {
  const { baseUrl = null, rewrite = null, include = [], exclude = [], maxUrls = Infinity } = options;
  const urls = [];
  const seen = new Set();
  const lines = String(text || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const candidate = rewriteUrl(line, rewrite);
    const resolved = baseUrl ? safeUrl(candidate, baseUrl) : safeUrl(candidate);
    if (!resolved || (resolved.protocol !== 'http:' && resolved.protocol !== 'https:')) continue;
    resolved.hash = '';
    const normalized = resolved.toString();
    if (seen.has(normalized)) continue;
    if (!matchesUrlFilter(normalized, { include, exclude })) continue;
    seen.add(normalized);
    urls.push(normalized);
    if (urls.length >= maxUrls) break;
  }
  return urls;
}

/**
 * Read and parse a `--urls <file>` file from disk (read-only).
 * @param {string} filePath
 * @param {{ baseUrl?: string|null, rewrite?: object|object[]|null, include?: string[], exclude?: string[], maxUrls?: number }} [options]
 * @returns {string[]}
 */
export function discoverFromUrlsFile(filePath, options = {}) {
  if (!filePath || !fs.existsSync(filePath)) {
    const err = new Error(`URLs file not found: ${filePath}`);
    err.code = 'EURLSNOTFOUND';
    throw err;
  }
  const content = fs.readFileSync(filePath, 'utf8');
  return parseUrlsText(content, options);
}

/**
 * Extract same-origin crawlable HTML page URLs from either raw HTML or a list of
 * href strings, skipping static assets and applying optional include/exclude rules.
 *
 * @param {{ pageUrl: string, html?: string, hrefs?: string[], baseHref?: string|null }} input
 * @param {{ include?: string[], exclude?: string[], maxLinks?: number }} [options]
 * @returns {string[]}
 */
export function extractCrawlLinks(input, options = {}) {
  const { include = [], exclude = [], maxLinks = Infinity } = options;
  const originUrl = safeUrl(input?.pageUrl);
  if (!originUrl) return [];

  let baseHref = input.baseHref ?? null;
  let rawHrefs = Array.isArray(input.hrefs) ? input.hrefs : null;
  if (!rawHrefs) {
    const dom = parseHtml(input.html || '');
    baseHref = baseHref ?? dom.baseHref;
    rawHrefs = dom.links.map((l) => l.href);
  }

  const base = baseHref ? safeUrl(baseHref, input.pageUrl) || originUrl : originUrl;
  const pageNormalized = new URL(originUrl.toString());
  pageNormalized.hash = '';
  const selfStr = pageNormalized.toString();

  const out = [];
  const seen = new Set([selfStr]);

  for (const href of rawHrefs) {
    if (typeof href !== 'string') continue;
    const trimmed = href.trim();
    if (!trimmed || trimmed.startsWith('#') || /^(?:mailto|tel|javascript|data|blob):/i.test(trimmed)) continue;
    const resolved = safeUrl(trimmed, base);
    if (!resolved) continue;
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
    if (resolved.origin !== originUrl.origin) continue;
    if (ASSET_EXT_RE.test(resolved.pathname)) continue;
    resolved.hash = '';
    const str = resolved.toString();
    if (seen.has(str)) continue;
    if (!matchesUrlFilter(str, { include, exclude })) continue;
    seen.add(str);
    out.push(str);
    if (out.length >= maxLinks) break;
  }

  return out;
}

/**
 * Convert `planProject()` output (or a raw routes array) into concrete URLs
 * resolved against `baseUrl`. Dynamic routes (`:id`, `[id]`, `*`) are skipped
 * unless `paramValues` supplies replacements.
 *
 * @param {string[] | { routes?: string[], testableRoutes?: string[] }} planOrRoutes
 * @param {string} baseUrl
 * @param {{ include?: string[], exclude?: string[], paramValues?: Record<string, string>, maxUrls?: number }} [options]
 * @returns {string[]}
 */
export function routesToUrls(planOrRoutes, baseUrl, options = {}) {
  const { include = [], exclude = [], paramValues = {}, maxUrls = Infinity } = options;
  const base = safeUrl(baseUrl);
  if (!base || (base.protocol !== 'http:' && base.protocol !== 'https:')) {
    const err = new Error(`Invalid baseUrl: ${baseUrl}`);
    err.code = 'EINVALIDURL';
    throw err;
  }

  const rawRoutes = Array.isArray(planOrRoutes)
    ? planOrRoutes
    : Array.isArray(planOrRoutes?.routes)
      ? planOrRoutes.routes
      : Array.isArray(planOrRoutes?.testableRoutes)
        ? planOrRoutes.testableRoutes
        : [];

  const out = [];
  const seen = new Set();

  for (const raw of rawRoutes) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    let route = raw.trim();

    // Substitute optional paramValues for :param or [param]
    if (paramValues && Object.keys(paramValues).length > 0) {
      route = route
        .replace(/:([A-Za-z0-9_]+)/g, (m, name) => (name in paramValues ? encodeURIComponent(String(paramValues[name])) : m))
        .replace(/\[\.\.\.([A-Za-z0-9_]+)\]/g, (m, name) => (name in paramValues ? String(paramValues[name]) : m))
        .replace(/\[([A-Za-z0-9_]+)\]/g, (m, name) => (name in paramValues ? encodeURIComponent(String(paramValues[name])) : m));
    }

    // Skip still-dynamic or wildcard routes
    if (route.includes(':') || route.includes('[') || route.includes('*')) continue;

    // Resolve cleanly against baseUrl preserving any base path prefix (e.g. https://host/app)
    const basePath = base.pathname.replace(/\/+$/, '');
    const normalizedRoute = route.startsWith('/') ? route : `/${route}`;
    const combinedPath = basePath && basePath !== '/' ? `${basePath}${normalizedRoute === '/' ? '/' : normalizedRoute}` : normalizedRoute;
    const resolved = new URL(combinedPath, base.origin);
    resolved.hash = '';
    const str = resolved.toString();

    if (seen.has(str)) continue;
    if (!matchesUrlFilter(str, { include, exclude })) continue;
    seen.add(str);
    out.push(str);
    if (out.length >= maxUrls) break;
  }

  return out;
}
