/**
 * Front Test — AI assistant configuration (BYOK, off by default).
 *
 * Sources, highest priority first:
 *   1. explicit overrides passed to createAssistant()/getAssistantStatus()
 *   2. env: FRONT_TEST_LLM_PROVIDER, FRONT_TEST_LLM_MODEL, FRONT_TEST_LLM_BASE_URL
 *   3. workspace config.json (0600) → `llm: { enabled, provider, model, baseUrl, limits }`
 *
 * The API key is NEVER persisted: it comes from an override, the in-memory
 * session key (setSessionApiKey) or env FRONT_TEST_LLM_API_KEY. Any `apiKey`
 * found in config.json is ignored. Keys are never logged or returned; use
 * redactKey() for display.
 */

let sessionApiKey = '';

/** Keep an API key in process memory only (e.g. entered in the local UI). Empty clears it. */
export function setSessionApiKey(key) {
  sessionApiKey = typeof key === 'string' ? key.trim() : '';
}

export function clearSessionApiKey() {
  sessionApiKey = '';
}

/** Provider presets. `wire` selects the HTTP wire format implementation. */
export const PROVIDER_PRESETS = Object.freeze({
  openai: { wire: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keyRequired: true },
  openrouter: { wire: 'openai', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini', keyRequired: true },
  deepseek: { wire: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', keyRequired: true },
  ollama: { wire: 'openai', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.1', keyRequired: false },
  lmstudio: { wire: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model', keyRequired: false },
  'openai-compatible': { wire: 'openai', baseUrl: '', model: '', keyRequired: false },
  anthropic: { wire: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-3-5-haiku-latest', keyRequired: true },
  gemini: { wire: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.0-flash', keyRequired: true },
});

const PROVIDER_ALIASES = { google: 'gemini', claude: 'anthropic', 'lm-studio': 'lmstudio', compatible: 'openai-compatible' };

export const DEFAULT_LIMITS = Object.freeze({
  maxToolCalls: 6,
  maxHistoryMessages: 12,
  maxMessageChars: 4000,
  maxInputChars: 24000,
  maxToolOutputChars: 6000,
  maxOutputTokens: 1024,
  maxSessionTokens: 50000,
  timeoutMs: 60000,
});

export function normalizeProvider(name) {
  if (typeof name !== 'string') return '';
  const key = name.trim().toLowerCase();
  return PROVIDER_ALIASES[key] || key;
}

/**
 * Redact an API key for display: `sk-…abcd`. Short keys are fully masked.
 * @param {unknown} key
 */
export function redactKey(key) {
  if (typeof key !== 'string' || !key) return '';
  if (key.length < 12) return '****';
  const prefix = (key.match(/^[A-Za-z]{2,6}-/) || [''])[0];
  return `${prefix}…${key.slice(-4)}`;
}

/** Remove every occurrence of the secret from a string (error bodies, logs). */
export function scrubSecret(text, secret) {
  let out = String(text ?? '');
  if (typeof secret === 'string' && secret.length >= 4) out = out.split(secret).join(redactKey(secret));
  return out.replace(/\b(sk-[A-Za-z0-9_-]{6,}|AIza[0-9A-Za-z_-]{20,})\b/g, (m) => redactKey(m));
}

/** Drop credentials/query from a base URL before showing it. */
export function displayBaseUrl(raw) {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    u.username = '';
    u.password = '';
    u.search = '';
    u.hash = '';
    return u.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

function pick(...values) {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

/**
 * Merge config sources into a resolved, validated config (may contain the key; keep internal).
 * @param {object} [overrides]
 * @param {object} [fileConfig] parsed workspace config.json
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveAssistantConfig(overrides = {}, fileConfig = {}, env = process.env) {
  const file = (fileConfig && typeof fileConfig === 'object' && (fileConfig.llm || fileConfig.assistant)) || {};
  const ov = overrides || {};
  const envProvider = pick(env.FRONT_TEST_LLM_PROVIDER);
  const provider = normalizeProvider(pick(ov.provider, envProvider, file.provider));
  const source = pick(ov.provider) ? 'override' : envProvider ? 'env' : pick(file.provider) ? 'config' : 'none';
  const preset = PROVIDER_PRESETS[provider];
  const keySource = pick(ov.apiKey) ? 'override' : sessionApiKey ? 'memory' : pick(env.FRONT_TEST_LLM_API_KEY) ? 'env' : null;
  const apiKey = pick(ov.apiKey, sessionApiKey, env.FRONT_TEST_LLM_API_KEY);
  const baseUrl = pick(ov.baseUrl, env.FRONT_TEST_LLM_BASE_URL, file.baseUrl, preset?.baseUrl).replace(/\/+$/, '');
  const model = pick(ov.model, env.FRONT_TEST_LLM_MODEL, file.model, preset?.model);
  const explicitlyDisabled = ov.enabled === false || (source === 'config' && file.enabled === false);

  const limits = { ...DEFAULT_LIMITS };
  for (const k of Object.keys(DEFAULT_LIMITS)) {
    const v = ov.limits?.[k] ?? file.limits?.[k];
    if (Number.isFinite(v) && v > 0) limits[k] = Math.floor(v);
  }
  // Hard ceiling: the per-turn tool-call budget can be lowered, never raised above the default.
  limits.maxToolCalls = Math.min(limits.maxToolCalls, DEFAULT_LIMITS.maxToolCalls);

  let reason = '';
  if (!provider) reason = 'not_configured';
  else if (!preset) reason = 'unknown_provider';
  else if (explicitlyDisabled) reason = 'disabled';
  else if (!baseUrl || !displayBaseUrl(baseUrl)) reason = 'missing_base_url';
  else if (!model) reason = 'missing_model';
  else if (preset.keyRequired && !apiKey) reason = 'missing_api_key';

  return {
    enabled: !reason,
    reason,
    provider,
    wire: preset?.wire || '',
    model,
    baseUrl,
    apiKey,
    keySource,
    source,
    limits,
  };
}

/** Public, secret-free view of a resolved config. */
export function publicStatus(resolved, toolNames = []) {
  return {
    enabled: resolved.enabled,
    reason: resolved.reason || null,
    provider: resolved.provider || null,
    model: resolved.model || null,
    baseUrl: displayBaseUrl(resolved.baseUrl) || null,
    keySet: Boolean(resolved.apiKey),
    keyHint: redactKey(resolved.apiKey) || null,
    keySource: resolved.keySource || null,
    source: resolved.source,
    readOnly: true,
    tools: toolNames,
    limits: { maxToolCalls: resolved.limits.maxToolCalls, maxSessionTokens: resolved.limits.maxSessionTokens },
  };
}
