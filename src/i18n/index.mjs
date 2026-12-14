/**
 * Minimal i18n for the Front Test CLI and reports.
 * Dictionaries: ./en.json, ./zh-TW.json (nested objects, `{var}` placeholders).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const SUPPORTED_LANGS = Object.freeze(['en', 'zh-TW']);
export const DEFAULT_LANG = 'en';

const cache = new Map();

export function loadDictionary(lang) {
  const code = normalizeLang(lang) || DEFAULT_LANG;
  if (!cache.has(code)) {
    cache.set(code, JSON.parse(fs.readFileSync(path.join(__dirname, `${code}.json`), 'utf8')));
  }
  return cache.get(code);
}

/** Map arbitrary locale strings (zh_TW.UTF-8, zh-Hant, en-US, ...) to a supported code or null. */
export function normalizeLang(value) {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const raw = value.trim().split('.')[0].replace('_', '-').toLowerCase();
  if (raw === 'c' || raw === 'posix') return null;
  if (raw.startsWith('zh')) {
    // Traditional Chinese is the only Chinese variant shipped.
    return 'zh-TW';
  }
  if (raw.startsWith('en')) return 'en';
  return null;
}

/**
 * Resolve the language: explicit flag → FRONT_TEST_LANG → config → LANG/LC_ALL → Intl → en.
 * @param {{flag?: string|null, config?: {lang?: string|null}|null, env?: NodeJS.ProcessEnv}} [input]
 */
export function detectLang({ flag, config, env = process.env } = {}) {
  const candidates = [
    flag,
    env.FRONT_TEST_LANG,
    config?.lang,
    env.LC_ALL,
    env.LC_MESSAGES,
    env.LANG,
  ];
  for (const candidate of candidates) {
    const lang = normalizeLang(candidate);
    if (lang) return lang;
  }
  try {
    const intl = normalizeLang(Intl.DateTimeFormat().resolvedOptions().locale);
    if (intl) return intl;
  } catch {
    // ignore
  }
  return DEFAULT_LANG;
}

function lookup(dict, key) {
  let node = dict;
  for (const part of key.split('.')) {
    if (node === null || typeof node !== 'object' || !(part in node)) return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function interpolate(template, vars) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars && vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match));
}

/** Translate `key` for `lang`, falling back to English, then to the key itself. */
export function translate(lang, key, vars) {
  const value = lookup(loadDictionary(lang), key) ?? lookup(loadDictionary(DEFAULT_LANG), key) ?? key;
  return interpolate(value, vars);
}

/** Returns a bound `t(key, vars)` for `lang`. */
export function createT(lang) {
  const code = normalizeLang(lang) || DEFAULT_LANG;
  const t = (key, vars) => translate(code, key, vars);
  t.lang = code;
  return t;
}

/** Flatten a nested dictionary to dotted keys (used for parity checks). */
export function flattenKeys(dict, prefix = '') {
  const keys = [];
  for (const [key, value] of Object.entries(dict)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object') keys.push(...flattenKeys(value, full));
    else keys.push(full);
  }
  return keys.sort();
}
