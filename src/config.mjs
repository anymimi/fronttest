/**
 * Read-only configuration loader & schema validator for `front-test.config.json`
 * (or an explicit `--config <file>`). NEVER writes to the user's project.
 */

import fs from 'node:fs';
import path from 'node:path';
import { SEVERITY_ORDER } from './checks/util.mjs';

export const CONFIG_FILENAME = 'front-test.config.json';

export const VALID_SEVERITIES = Object.freeze([...SEVERITY_ORDER]);
export const VALID_THRESHOLD_SEVERITIES = Object.freeze([...SEVERITY_ORDER, 'none']);
export const VALID_FAIL_ON = Object.freeze(['any', 'new']);

export const DEFAULT_VIEWPORTS = Object.freeze([
  Object.freeze({ name: 'desktop', width: 1280, height: 800 }),
  Object.freeze({ name: 'mobile', width: 390, height: 844 }),
]);

export const DEFAULT_CONFIG = Object.freeze({
  maxPages: 10,
  include: Object.freeze([]),
  exclude: Object.freeze([]),
  viewports: DEFAULT_VIEWPORTS,
  thresholds: Object.freeze({
    severity: 'serious',
    categories: Object.freeze({}),
    performance: Object.freeze({}),
  }),
  a11y: Object.freeze({
    minImpact: 'minor',
  }),
  ignore: Object.freeze({
    console: Object.freeze([]),
    issues: Object.freeze([]),
  }),
  externalLinks: false,
  auth: Object.freeze({
    storageState: null,
    headers: Object.freeze({}),
  }),
  failOn: 'any',
});

const ALLOWED_TOP_KEYS = new Set([
  'maxPages',
  'include',
  'exclude',
  'viewports',
  'thresholds',
  'a11y',
  'ignore',
  'externalLinks',
  'auth',
  'failOn',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Compile a URL glob or `/regex/flags` pattern string into a RegExp.
 * Globs support `**` (any chars incl. `/`), `*` (any chars except `/`), and `?`.
 * @param {string} pattern
 * @returns {RegExp}
 */
export function compileUrlPattern(pattern) {
  if (typeof pattern !== 'string' || pattern.trim() === '') {
    throw new Error('Pattern must be a non-empty string');
  }
  const trimmed = pattern.trim();
  // Explicit /regex/flags form
  if (trimmed.startsWith('/') && trimmed.length > 2) {
    const lastSlash = trimmed.lastIndexOf('/');
    if (lastSlash > 0) {
      const body = trimmed.slice(1, lastSlash);
      const flags = trimmed.slice(lastSlash + 1);
      if (/^[gimsuvy]*$/.test(flags)) {
        return new RegExp(body, flags);
      }
    }
  }
  // Glob -> RegExp
  let regexStr = '^';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '*') {
      if (trimmed[i + 1] === '*') {
        regexStr += '.*';
        i += 1;
      } else {
        regexStr += '[^/]*';
      }
    } else if (ch === '?') {
      regexStr += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      regexStr += `\\${ch}`;
    } else {
      regexStr += ch;
    }
  }
  regexStr += '$';
  return new RegExp(regexStr);
}

/**
 * Parse a regex string (either `/body/flags` or raw pattern).
 * @param {string} pattern
 * @returns {RegExp}
 */
export function compileRegex(pattern) {
  if (typeof pattern !== 'string' || pattern.trim() === '') {
    throw new Error('Regex pattern must be a non-empty string');
  }
  const trimmed = pattern.trim();
  if (trimmed.startsWith('/') && trimmed.length > 2) {
    const lastSlash = trimmed.lastIndexOf('/');
    if (lastSlash > 0) {
      const body = trimmed.slice(1, lastSlash);
      const flags = trimmed.slice(lastSlash + 1);
      if (/^[gimsuvy]*$/.test(flags)) {
        return new RegExp(body, flags);
      }
    }
  }
  return new RegExp(trimmed);
}

function validateStringArray(val, field, errors, validator) {
  if (!Array.isArray(val)) {
    errors.push(`"${field}" must be an array of strings`);
    return [];
  }
  const out = [];
  for (let i = 0; i < val.length; i += 1) {
    const item = val[i];
    if (typeof item !== 'string' || item.trim() === '') {
      errors.push(`"${field}[${i}]" must be a non-empty string`);
      continue;
    }
    if (validator) {
      try {
        validator(item);
      } catch (err) {
        errors.push(`"${field}[${i}]" is invalid (${err.message})`);
        continue;
      }
    }
    out.push(item);
  }
  return out;
}

function validatePerfBand(band, pathPrefix, errors) {
  if (!isPlainObject(band)) {
    errors.push(`"${pathPrefix}" must be an object with optional numeric "moderate" and "serious" thresholds`);
    return null;
  }
  const out = {};
  for (const key of Object.keys(band)) {
    if (key !== 'moderate' && key !== 'serious') {
      errors.push(`Unknown key "${pathPrefix}.${key}" (expected "moderate" or "serious")`);
      continue;
    }
    const num = band[key];
    if (typeof num !== 'number' || !Number.isFinite(num) || num < 0) {
      errors.push(`"${pathPrefix}.${key}" must be a non-negative number`);
    } else {
      out[key] = num;
    }
  }
  if (out.moderate !== undefined && out.serious !== undefined && out.serious < out.moderate) {
    errors.push(`"${pathPrefix}.serious" (${out.serious}) must be >= "${pathPrefix}.moderate" (${out.moderate})`);
  }
  return out;
}

/**
 * Validate and normalize a raw config object.
 * Throws an Error with `.code = 'ECONFIGINVALID'` and `.errors: string[]` on any invalid field.
 * @param {unknown} raw
 */
export function validateConfig(raw) {
  const errors = [];
  if (raw === undefined || raw === null) {
    return structuredClone(DEFAULT_CONFIG);
  }
  if (!isPlainObject(raw)) {
    const err = new Error('Invalid front-test config: root must be a JSON object');
    err.code = 'ECONFIGINVALID';
    err.errors = ['Config root must be a JSON object'];
    throw err;
  }

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      errors.push(`Unknown config key "${key}"`);
    }
  }

  const out = structuredClone(DEFAULT_CONFIG);

  // maxPages
  if (raw.maxPages !== undefined) {
    if (typeof raw.maxPages !== 'number' || !Number.isInteger(raw.maxPages) || raw.maxPages < 1) {
      errors.push('"maxPages" must be a positive integer (>= 1)');
    } else {
      out.maxPages = raw.maxPages;
    }
  }

  // include / exclude
  if (raw.include !== undefined) {
    out.include = validateStringArray(raw.include, 'include', errors, compileUrlPattern);
  }
  if (raw.exclude !== undefined) {
    out.exclude = validateStringArray(raw.exclude, 'exclude', errors, compileUrlPattern);
  }

  // viewports
  if (raw.viewports !== undefined) {
    if (!Array.isArray(raw.viewports) || raw.viewports.length === 0) {
      errors.push('"viewports" must be a non-empty array of { name, width, height }');
    } else {
      const seenNames = new Set();
      const parsed = [];
      for (let i = 0; i < raw.viewports.length; i += 1) {
        const vp = raw.viewports[i];
        if (!isPlainObject(vp)) {
          errors.push(`"viewports[${i}]" must be an object { name, width, height }`);
          continue;
        }
        const name = typeof vp.name === 'string' ? vp.name.trim() : '';
        if (!name) errors.push(`"viewports[${i}].name" must be a non-empty string`);
        else if (seenNames.has(name)) errors.push(`Duplicate viewport name "${name}"`);
        else seenNames.add(name);

        if (typeof vp.width !== 'number' || !Number.isInteger(vp.width) || vp.width < 200 || vp.width > 7680) {
          errors.push(`"viewports[${i}].width" must be an integer between 200 and 7680`);
        }
        if (typeof vp.height !== 'number' || !Number.isInteger(vp.height) || vp.height < 200 || vp.height > 4320) {
          errors.push(`"viewports[${i}].height" must be an integer between 200 and 4320`);
        }
        parsed.push({ name, width: vp.width, height: vp.height });
      }
      out.viewports = parsed;
    }
  }

  // thresholds
  if (raw.thresholds !== undefined) {
    if (!isPlainObject(raw.thresholds)) {
      errors.push('"thresholds" must be an object');
    } else {
      const allowedThresholdKeys = new Set(['severity', 'categories', 'performance']);
      for (const k of Object.keys(raw.thresholds)) {
        if (!allowedThresholdKeys.has(k)) {
          errors.push(`Unknown key "thresholds.${k}"`);
        }
      }
      if (raw.thresholds.severity !== undefined) {
        if (!VALID_THRESHOLD_SEVERITIES.includes(raw.thresholds.severity)) {
          errors.push(`"thresholds.severity" must be one of: ${VALID_THRESHOLD_SEVERITIES.join(', ')}`);
        } else {
          out.thresholds.severity = raw.thresholds.severity;
        }
      }
      if (raw.thresholds.categories !== undefined) {
        if (!isPlainObject(raw.thresholds.categories)) {
          errors.push('"thresholds.categories" must be an object mapping category names to booleans');
        } else {
          const cats = {};
          for (const [cat, flag] of Object.entries(raw.thresholds.categories)) {
            if (typeof flag !== 'boolean') {
              errors.push(`"thresholds.categories.${cat}" must be a boolean (true or false)`);
            } else {
              cats[cat] = flag;
            }
          }
          out.thresholds.categories = cats;
        }
      }
      if (raw.thresholds.performance !== undefined) {
        if (!isPlainObject(raw.thresholds.performance)) {
          errors.push('"thresholds.performance" must be an object');
        } else {
          const validMetrics = new Set(['lcpMs', 'cls', 'ttfbMs', 'transferBytes']);
          const perf = {};
          for (const [metric, band] of Object.entries(raw.thresholds.performance)) {
            if (!validMetrics.has(metric)) {
              errors.push(`Unknown performance metric "thresholds.performance.${metric}"`);
              continue;
            }
            const validated = validatePerfBand(band, `thresholds.performance.${metric}`, errors);
            if (validated) perf[metric] = validated;
          }
          out.thresholds.performance = perf;
        }
      }
    }
  }

  // a11y
  if (raw.a11y !== undefined) {
    if (!isPlainObject(raw.a11y)) {
      errors.push('"a11y" must be an object');
    } else {
      for (const k of Object.keys(raw.a11y)) {
        if (k !== 'minImpact') errors.push(`Unknown key "a11y.${k}"`);
      }
      if (raw.a11y.minImpact !== undefined) {
        if (!VALID_SEVERITIES.includes(raw.a11y.minImpact)) {
          errors.push(`"a11y.minImpact" must be one of: ${VALID_SEVERITIES.join(', ')}`);
        } else {
          out.a11y.minImpact = raw.a11y.minImpact;
        }
      }
    }
  }

  // ignore
  if (raw.ignore !== undefined) {
    if (!isPlainObject(raw.ignore)) {
      errors.push('"ignore" must be an object');
    } else {
      for (const k of Object.keys(raw.ignore)) {
        if (k !== 'console' && k !== 'issues') errors.push(`Unknown key "ignore.${k}"`);
      }
      if (raw.ignore.console !== undefined) {
        out.ignore.console = validateStringArray(raw.ignore.console, 'ignore.console', errors, compileRegex);
      }
      if (raw.ignore.issues !== undefined) {
        out.ignore.issues = validateStringArray(raw.ignore.issues, 'ignore.issues', errors);
      }
    }
  }

  // externalLinks
  if (raw.externalLinks !== undefined) {
    if (typeof raw.externalLinks !== 'boolean') {
      errors.push('"externalLinks" must be a boolean');
    } else {
      out.externalLinks = raw.externalLinks;
    }
  }

  // auth
  if (raw.auth !== undefined) {
    if (!isPlainObject(raw.auth)) {
      errors.push('"auth" must be an object');
    } else {
      for (const k of Object.keys(raw.auth)) {
        if (k !== 'storageState' && k !== 'headers') errors.push(`Unknown key "auth.${k}"`);
      }
      if (raw.auth.storageState !== undefined && raw.auth.storageState !== null) {
        if (typeof raw.auth.storageState !== 'string' || raw.auth.storageState.trim() === '') {
          errors.push('"auth.storageState" must be a non-empty string path or null');
        } else {
          out.auth.storageState = raw.auth.storageState.trim();
        }
      }
      if (raw.auth.headers !== undefined) {
        if (!isPlainObject(raw.auth.headers)) {
          errors.push('"auth.headers" must be an object mapping header names to string values');
        } else {
          const hdrs = {};
          for (const [name, val] of Object.entries(raw.auth.headers)) {
            if (typeof val !== 'string') {
              errors.push(`"auth.headers.${name}" must be a string`);
            } else {
              hdrs[name] = val;
            }
          }
          out.auth.headers = hdrs;
        }
      }
    }
  }

  // failOn
  if (raw.failOn !== undefined) {
    if (!VALID_FAIL_ON.includes(raw.failOn)) {
      errors.push(`"failOn" must be one of: ${VALID_FAIL_ON.join(', ')}`);
    } else {
      out.failOn = raw.failOn;
    }
  }

  if (errors.length > 0) {
    const err = new Error(`Invalid front-test config:\n- ${errors.join('\n- ')}`);
    err.code = 'ECONFIGINVALID';
    err.errors = errors;
    throw err;
  }

  return out;
}

/**
 * Load config from an explicit file path or `<cwd>/front-test.config.json`.
 * Strictly read-only: never creates or modifies files.
 *
 * @param {{ configPath?: string|null, cwd?: string }} [options]
 * @returns {{ config: object, path: string|null, found: boolean }}
 */
export function loadConfig({ configPath = null, cwd = process.cwd() } = {}) {
  const explicit = typeof configPath === 'string' && configPath.trim() !== '';
  const targetPath = explicit ? path.resolve(cwd, configPath.trim()) : path.resolve(cwd, CONFIG_FILENAME);

  if (!fs.existsSync(targetPath)) {
    if (explicit) {
      const err = new Error(`Config file not found: ${targetPath}`);
      err.code = 'ECONFIGNOTFOUND';
      throw err;
    }
    return { config: structuredClone(DEFAULT_CONFIG), path: null, found: false };
  }

  let text;
  try {
    text = fs.readFileSync(targetPath, 'utf8');
  } catch (cause) {
    const err = new Error(`Unable to read config file "${targetPath}": ${cause.message}`);
    err.code = 'ECONFIGREAD';
    throw err;
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    const err = new Error(`Invalid JSON in config file "${targetPath}": ${cause.message}`);
    err.code = 'ECONFIGINVALID';
    err.errors = [`JSON parse error: ${cause.message}`];
    throw err;
  }

  const config = validateConfig(parsed);
  return { config, path: targetPath, found: true };
}

/**
 * Check whether a URL passes `include` and `exclude` filters (matched against
 * both the pathname+search and the full URL string).
 * @param {string} rawUrl
 * @param {{ include?: string[], exclude?: string[] }} [filters]
 */
export function matchesUrlFilter(rawUrl, { include = [], exclude = [] } = {}) {
  let pathname = rawUrl;
  let pathWithSearch = rawUrl;
  try {
    const u = new URL(rawUrl);
    pathname = u.pathname;
    pathWithSearch = `${u.pathname}${u.search}`;
  } catch {
    // allow relative paths too
  }
  const candidates = [rawUrl, pathname, pathWithSearch];
  const matchesAny = (patterns) =>
    patterns.some((pat) => {
      const re = compileUrlPattern(pat);
      return candidates.some((c) => re.test(c));
    });

  if (include.length > 0 && !matchesAny(include)) return false;
  if (exclude.length > 0 && matchesAny(exclude)) return false;
  return true;
}

/** True when a console error message matches any regex in `config.ignore.console`. */
export function isConsoleIgnored(text, config) {
  const patterns = config?.ignore?.console || [];
  if (patterns.length === 0) return false;
  const str = String(text ?? '');
  return patterns.some((pat) => compileRegex(pat).test(str));
}

function severityRank(severity) {
  const idx = SEVERITY_ORDER.indexOf(severity);
  return idx === -1 ? SEVERITY_ORDER.length : idx;
}

/**
 * Filter a list of normalized issues according to config:
 * - Drops disabled categories (`thresholds.categories[cat] === false`)
 * - Drops a11y issues below `a11y.minImpact`
 * - Drops console issues matching `ignore.console`
 * - Drops issues whose `fingerprint` is listed in `ignore.issues`
 */
export function filterIssuesByConfig(issues, config = DEFAULT_CONFIG) {
  const cats = config?.thresholds?.categories || {};
  const minA11yRank = severityRank(config?.a11y?.minImpact || 'minor');
  const ignoredFingerprints = new Set(config?.ignore?.issues || []);

  return (issues || []).filter((issue) => {
    if (!issue) return false;
    if (cats[issue.category] === false) return false;
    if (issue.fingerprint && ignoredFingerprints.has(issue.fingerprint)) return false;
    if (issue.category === 'a11y' && severityRank(issue.severity) > minA11yRank) return false;
    if (issue.category === 'console' && isConsoleIgnored(issue.evidence || issue.message, config)) return false;
    return true;
  });
}

/**
 * Determine pass/fail against `config.thresholds.severity` and `config.failOn`.
 * @param {object[]} issues - Filtered issues for the run.
 * @param {object} [config]
 * @param {{ diff?: { new: object[] } | null }} [context]
 * @returns {{ ok: boolean, threshold: string, failOn: string, failingIssues: object[] }}
 */
export function evaluateThresholds(issues, config = DEFAULT_CONFIG, context = {}) {
  const threshold = config?.thresholds?.severity || 'serious';
  const failOn = config?.failOn || 'any';
  const pool = failOn === 'new' && context?.diff && Array.isArray(context.diff.new) ? context.diff.new : issues || [];

  if (threshold === 'none') {
    return { ok: true, threshold, failOn, failingIssues: [] };
  }
  const maxRank = severityRank(threshold);
  const failingIssues = pool.filter((issue) => severityRank(issue.severity) <= maxRank);
  return {
    ok: failingIssues.length === 0,
    threshold,
    failOn,
    failingIssues,
  };
}
