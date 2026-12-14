/**
 * Front Test — optional, off-by-default, BYOK AI test assistant.
 *
 * STRICTLY READ-ONLY: it explains reports, triages issues, compares runs and
 * proposes extra test cases (as text). It never edits, writes or applies fixes
 * to the user's project, never starts runs or drives a browser, and never
 * changes deterministic pass/fail results. Core testing stays 0-token; the LLM
 * only reads compact report data (no screenshots, no DOM dumps).
 *
 * Public API:
 *   createAssistant(config?, deps?) → { chat, status, summary, sessionUsage, resetSession, tools }
 *   getAssistantStatus(config?, deps?) → Promise<PublicStatus>        (never contains the key)
 *   saveAssistantSettings(patch, deps?) → Promise<PublicStatus>        (provider/model/baseUrl → config.json; key → memory only)
 *   setSessionApiKey(key) / clearSessionApiKey()                       (in-memory BYOK key)
 *   redactKey(key), estimateTokens(text), TOOL_NAMES, toolDefinitions()
 */

import { createWorkspaceAdapter, isValidRunId } from './adapter.mjs';
import {
  clearSessionApiKey,
  DEFAULT_LIMITS,
  normalizeProvider,
  PROVIDER_PRESETS,
  publicStatus,
  redactKey,
  resolveAssistantConfig,
  scrubSecret,
  setSessionApiKey,
} from './config.mjs';
import { diffIssues, issueFingerprint } from './fingerprint.mjs';
import { buildSystemPrompt, normalizeLang } from './prompts.mjs';
import { createProvider, ProviderError } from './providers.mjs';
import { clip, executeTool, toolDefinitions, TOOL_NAMES, TOOL_REGISTRY } from './tools.mjs';

export {
  clearSessionApiKey,
  DEFAULT_LIMITS,
  diffIssues,
  issueFingerprint,
  PROVIDER_PRESETS,
  ProviderError,
  redactKey,
  setSessionApiKey,
  TOOL_NAMES,
  TOOL_REGISTRY,
  toolDefinitions,
};

export class AssistantError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AssistantError';
    this.code = code;
  }
}

const TEXT = {
  en: {
    budget: 'Tool-call budget for this message is exhausted. Answer with the information you already have.',
    empty: 'I could not produce an answer within the tool budget. Try a narrower question (e.g. a specific run or severity).',
    session: 'The token budget for this chat session is used up. Start a new chat or raise the session limit in settings.',
  },
  'zh-TW': {
    budget: '本則訊息的工具呼叫額度已用完，請根據已取得的資訊回答。',
    empty: '在工具額度內無法產生回答，請嘗試更具體的問題（例如指定 run 或嚴重度）。',
    session: '本次對話的 token 額度已用完。請開啟新對話，或在設定中提高單次對話上限。',
  },
};

const CJK_RE = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/g;

/** Rough, provider-agnostic token estimate (≈4 chars/token for Latin text, ≈1 token per CJK char). */
export function estimateTokens(text) {
  const s = typeof text === 'string' ? text : JSON.stringify(text ?? '');
  const cjk = (s.match(CJK_RE) || []).length;
  return Math.ceil((s.length - cjk) / 4) + cjk;
}

/**
 * Sanitize and truncate chat history supplied by a client.
 * Only user/assistant text turns are accepted; clients cannot inject system or tool messages.
 */
export function prepareHistory(messages, limits = DEFAULT_LIMITS) {
  if (!Array.isArray(messages)) throw new AssistantError('messages must be an array', 'EINVALID');
  let list = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: clip(m.content, limits.maxMessageChars) }))
    .slice(-limits.maxHistoryMessages);
  let total = list.reduce((n, m) => n + m.content.length, 0);
  while (list.length > 1 && total > limits.maxInputChars) {
    total -= list[0].content.length;
    list = list.slice(1);
  }
  while (list.length && list[0].role !== 'user') list = list.slice(1);
  if (!list.length || list[list.length - 1].role !== 'user') {
    throw new AssistantError('The last message must be a non-empty user message', 'EINVALID');
  }
  if (total > limits.maxInputChars) {
    const last = list[list.length - 1];
    list[list.length - 1] = { ...last, content: clip(last.content, limits.maxInputChars) };
  }
  return list;
}

function safeArgs(args) {
  try {
    return JSON.parse(clip(JSON.stringify(args ?? {}), 500)) || {};
  } catch {
    return {};
  }
}

/**
 * Create an assistant instance. Session token usage is tracked per instance and `sessionId`.
 * @param {{ provider?: string, apiKey?: string, model?: string, baseUrl?: string, enabled?: boolean, limits?: object }} [config]
 *        overrides; env and workspace config.json fill the rest
 * @param {{ workspace?: object, env?: NodeJS.ProcessEnv }} [deps]
 */
export function createAssistant(config = {}, deps = {}) {
  const adapter = createWorkspaceAdapter(deps);
  const env = deps.env || process.env;
  const sessions = new Map();
  const resolve = async () => resolveAssistantConfig(config, await adapter.readConfig(), env);

  async function status() {
    return publicStatus(await resolve(), [...TOOL_NAMES]);
  }

  /** Deterministic, 0-token run summary (same data as the get_run_summary tool). Null when unavailable. */
  async function summary(runId) {
    if (!isValidRunId(runId)) return null;
    const res = await executeTool('get_run_summary', { runId }, { adapter, maxToolOutputChars: 4000 });
    return res.ok ? res.data : null;
  }

  function sessionUsage(sessionId = 'default') {
    return sessions.get(sessionId) || { totalTokens: 0, turns: 0 };
  }

  function resetSession(sessionId = 'default') {
    sessions.delete(sessionId);
  }

  /**
   * @param {{ messages: Array<{role:'user'|'assistant', content:string}>, runId?: string, lang?: string,
   *           sessionId?: string, signal?: AbortSignal }} req
   */
  async function chat({ messages, runId, lang, sessionId = 'default', signal } = {}) {
    const cfg = await resolve();
    if (!cfg.enabled) throw new AssistantError(`AI assistant is not enabled (${cfg.reason}).`, 'EDISABLED');
    const l = normalizeLang(lang);
    const focusRunId = typeof runId === 'string' && runId.trim() ? runId.trim() : undefined;
    if (focusRunId && !isValidRunId(focusRunId)) throw new AssistantError('Invalid runId', 'EINVALID');
    const working = prepareHistory(messages, cfg.limits);
    const runSummary = focusRunId ? await summary(focusRunId) : null;
    const system = buildSystemPrompt({ lang: l, runId: focusRunId, summary: runSummary });
    const provider = createProvider(cfg);
    const defs = toolDefinitions();
    const defsTokens = estimateTokens(defs);
    const { maxToolCalls, maxSessionTokens } = cfg.limits;
    const session = { ...sessionUsage(sessionId) };
    const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, llmCalls: 0, estimated: false, sessionTokens: session.totalTokens };
    const toolCalls = [];
    const ctx = { adapter, runId: focusRunId, lang: l, maxToolOutputChars: cfg.limits.maxToolOutputChars };
    let used = 0;
    let exhausted = false;
    let sessionExhausted = false;
    let reply = '';
    let lastText = '';
    const maxRounds = maxToolCalls + 2;

    for (let round = 1; ; round += 1) {
      const estimatedInput = estimateTokens(system) + estimateTokens(working) + defsTokens;
      if (session.totalTokens + estimatedInput + cfg.limits.maxOutputTokens > maxSessionTokens) {
        if (usage.llmCalls === 0) {
          throw new AssistantError(TEXT.en.session, 'ESESSIONBUDGET');
        }
        sessionExhausted = true;
        reply = lastText || TEXT[l].session;
        break;
      }
      const forceText = exhausted || round >= maxRounds;
      let res;
      try {
        res = await provider.complete({ system, messages: working, tools: defs, toolChoice: forceText ? 'none' : 'auto', signal });
      } catch (err) {
        if (err instanceof ProviderError) throw err;
        throw new ProviderError(scrubSecret(err?.message || String(err), cfg.apiKey));
      }
      let inTok = Number(res.usage?.inputTokens) || 0;
      let outTok = Number(res.usage?.outputTokens) || 0;
      if (!inTok && !outTok) {
        // Provider did not report usage (some local servers): fall back to an estimate.
        inTok = estimatedInput;
        outTok = estimateTokens(res.text || '') + estimateTokens(res.toolCalls || []);
        usage.estimated = true;
      }
      usage.inputTokens += inTok;
      usage.outputTokens += outTok;
      usage.totalTokens = usage.inputTokens + usage.outputTokens;
      usage.llmCalls += 1;
      session.totalTokens += inTok + outTok;
      lastText = (res.text || '').trim();

      if (!res.toolCalls.length || forceText) {
        reply = lastText;
        break;
      }
      working.push({ role: 'assistant', content: res.text || '', toolCalls: res.toolCalls, raw: res.raw });
      for (const tc of res.toolCalls) {
        if (used >= maxToolCalls) {
          exhausted = true;
          toolCalls.push({ id: tc.id, name: tc.name, args: safeArgs(tc.args), ok: false, skipped: true, error: 'budget_exhausted' });
          working.push({ role: 'tool', toolCallId: tc.id, name: tc.name, content: JSON.stringify({ error: TEXT[l].budget }) });
          continue;
        }
        used += 1;
        const started = Date.now();
        const result = await executeTool(tc.name, tc.args, ctx);
        const entry = { id: tc.id, name: tc.name, args: safeArgs(tc.args), ok: result.ok, durationMs: Date.now() - started };
        if (!result.ok) entry.error = result.error;
        toolCalls.push(entry);
        working.push({ role: 'tool', toolCallId: tc.id, name: tc.name, content: result.output });
      }
      if (used >= maxToolCalls) exhausted = true;
    }

    session.turns += 1;
    sessions.set(sessionId, session);
    usage.sessionTokens = session.totalTokens;

    return {
      summary: runSummary,
      reply: reply || TEXT[l].empty,
      toolCalls,
      usage,
      budget: {
        maxToolCalls,
        used,
        exhausted,
        maxSessionTokens,
        sessionTokens: session.totalTokens,
        sessionExhausted,
      },
      provider: cfg.provider,
      model: cfg.model,
      lang: l,
    };
  }

  return { chat, status, summary, sessionUsage, resetSession, tools: [...TOOL_NAMES] };
}

/**
 * Public, secret-free status:
 * { enabled, reason, provider, model, baseUrl, keySet, keyHint, keySource, source, readOnly, tools, limits }.
 */
export async function getAssistantStatus(config = {}, deps = {}) {
  return createAssistant(config, deps).status();
}

/**
 * Persist non-secret assistant settings to the workspace config.json (`llm` key, file mode 0600).
 * `apiKey` is NEVER written to disk: a non-empty value is kept in process memory only
 * (setSessionApiKey), an empty string clears the in-memory key. Any legacy key on disk is removed.
 * @param {{ enabled?: boolean, provider?: string, apiKey?: string, model?: string, baseUrl?: string,
 *           limits?: { maxSessionTokens?: number, maxToolCalls?: number } }} patch
 */
export async function saveAssistantSettings(patch = {}, deps = {}) {
  const adapter = createWorkspaceAdapter(deps);
  const current = (await adapter.readConfig()) || {};
  const llm = { ...(current.llm || {}) };
  delete llm.apiKey;
  if (patch.provider !== undefined) {
    const p = normalizeProvider(patch.provider);
    if (p && !PROVIDER_PRESETS[p]) throw new AssistantError(`Unknown provider: ${String(patch.provider).slice(0, 40)}`, 'EINVALID');
    llm.provider = p;
  }
  for (const key of ['model', 'baseUrl']) {
    if (patch[key] !== undefined) llm[key] = typeof patch[key] === 'string' ? patch[key].trim() : '';
  }
  if (typeof patch.enabled === 'boolean') llm.enabled = patch.enabled;
  if (patch.limits && typeof patch.limits === 'object') {
    const limits = { ...(llm.limits || {}) };
    for (const key of ['maxSessionTokens', 'maxToolCalls']) {
      const v = patch.limits[key];
      if (Number.isFinite(v) && v > 0) limits[key] = Math.floor(v);
    }
    llm.limits = limits;
  }
  for (const key of Object.keys(llm)) if (llm[key] === '') delete llm[key];
  if (typeof patch.apiKey === 'string') setSessionApiKey(patch.apiKey);
  await adapter.replaceConfigKey('llm', llm);
  return getAssistantStatus({}, deps);
}
