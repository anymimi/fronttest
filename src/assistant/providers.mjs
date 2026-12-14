/**
 * Front Test — AI assistant LLM providers (plain fetch, zero dependencies).
 *
 * Three wire formats, each with tool/function calling:
 *   - openai:    OpenAI Chat Completions (also OpenRouter, DeepSeek, Ollama, LM Studio, any compatible baseUrl)
 *   - anthropic: Anthropic Messages API
 *   - gemini:    Google Gemini generateContent
 *
 * Internal, provider-neutral message format:
 *   { role: 'user', content }
 *   { role: 'assistant', content, toolCalls?: [{ id, name, args }], raw? }
 *   { role: 'tool', toolCallId, name, content }
 *
 * complete() → { text, toolCalls: [{ id, name, args }], usage: { inputTokens, outputTokens }, raw }
 */

import { scrubSecret } from './config.mjs';

export class ProviderError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.status = status;
    this.code = code || 'EPROVIDER';
  }
}

function parseArgs(value) {
  if (value && typeof value === 'object') return value;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function combineSignals(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : signal;
}

async function postJson(cfg, url, headers, body, signal) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: combineSignals(signal, cfg.limits?.timeoutMs ?? 60000),
    });
  } catch (err) {
    const msg = err?.name === 'TimeoutError' ? 'LLM request timed out' : `LLM request failed: ${err?.message || err}`;
    throw new ProviderError(scrubSecret(msg, cfg.apiKey), { code: err?.name === 'TimeoutError' ? 'ETIMEOUT' : 'ENETWORK' });
  }
  const text = await res.text();
  if (!res.ok) {
    let detail = text;
    try {
      const j = JSON.parse(text);
      detail = j?.error?.message || j?.message || (typeof j?.error === 'string' ? j.error : text);
    } catch {
      /* non-JSON body */
    }
    throw new ProviderError(scrubSecret(`LLM provider HTTP ${res.status}: ${String(detail).slice(0, 300)}`, cfg.apiKey), {
      status: res.status,
      code: res.status === 401 || res.status === 403 ? 'EAUTH' : res.status === 429 ? 'ERATELIMIT' : 'EPROVIDER',
    });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('LLM provider returned invalid JSON', { status: res.status });
  }
}

/* ------------------------------------------------------------------ OpenAI-compatible */

function toOpenAIMessages(system, messages) {
  const out = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'tool') {
      out.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
    } else if (m.role === 'assistant' && m.toolCalls?.length) {
      out.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
        })),
      });
    } else {
      out.push({ role: m.role, content: m.content });
    }
  }
  return out;
}

async function completeOpenAI(cfg, { system, messages, tools, toolChoice, signal }) {
  const body = {
    model: cfg.model,
    messages: toOpenAIMessages(system, messages),
    max_tokens: cfg.limits.maxOutputTokens,
    temperature: 0.2,
  };
  if (tools.length) {
    body.tools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    body.tool_choice = toolChoice === 'none' ? 'none' : 'auto';
  }
  const headers = cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {};
  const data = await postJson(cfg, `${cfg.baseUrl}/chat/completions`, headers, body, signal);
  const msg = data?.choices?.[0]?.message || {};
  const toolCalls = (Array.isArray(msg.tool_calls) ? msg.tool_calls : [])
    .filter((tc) => tc?.function?.name)
    .map((tc, i) => ({ id: tc.id || `call_${i}`, name: tc.function.name, args: parseArgs(tc.function.arguments) }));
  return {
    text: typeof msg.content === 'string' ? msg.content : '',
    toolCalls,
    usage: { inputTokens: data?.usage?.prompt_tokens || 0, outputTokens: data?.usage?.completion_tokens || 0 },
  };
}

/* ------------------------------------------------------------------ Anthropic Messages */

function toAnthropicMessages(messages) {
  const out = [];
  const push = (role, blocks) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content.push(...blocks);
    else out.push({ role, content: [...blocks] });
  };
  for (const m of messages) {
    if (m.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: m.toolCallId, content: m.content }]);
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls || []) blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args ?? {} });
      if (blocks.length) push('assistant', blocks);
    } else {
      push('user', [{ type: 'text', text: m.content }]);
    }
  }
  return out;
}

async function completeAnthropic(cfg, { system, messages, tools, toolChoice, signal }) {
  const body = {
    model: cfg.model,
    max_tokens: cfg.limits.maxOutputTokens,
    temperature: 0.2,
    system,
    messages: toAnthropicMessages(messages),
  };
  if (tools.length) {
    body.tools = tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters }));
    body.tool_choice = { type: toolChoice === 'none' ? 'none' : 'auto' };
  }
  const base = cfg.baseUrl.replace(/\/v1$/, '');
  const headers = { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' };
  const data = await postJson(cfg, `${base}/v1/messages`, headers, body, signal);
  const content = Array.isArray(data?.content) ? data.content : [];
  return {
    text: content.filter((b) => b?.type === 'text').map((b) => b.text).join(''),
    toolCalls: content
      .filter((b) => b?.type === 'tool_use' && b.name)
      .map((b, i) => ({ id: b.id || `toolu_${i}`, name: b.name, args: parseArgs(b.input) })),
    usage: { inputTokens: data?.usage?.input_tokens || 0, outputTokens: data?.usage?.output_tokens || 0 },
  };
}

/* ------------------------------------------------------------------ Google Gemini */

function toGeminiContents(messages) {
  const out = [];
  const push = (role, parts) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else out.push({ role, parts: [...parts] });
  };
  for (const m of messages) {
    if (m.role === 'tool') {
      let response;
      try {
        response = JSON.parse(m.content);
      } catch {
        response = { result: m.content };
      }
      if (!response || typeof response !== 'object' || Array.isArray(response)) response = { result: response };
      push('user', [{ functionResponse: { name: m.name, response } }]);
    } else if (m.role === 'assistant') {
      // Echo raw model parts when available (preserves thought signatures).
      if (Array.isArray(m.raw?.geminiParts) && m.raw.geminiParts.length) {
        push('model', m.raw.geminiParts);
        continue;
      }
      const parts = [];
      if (m.content) parts.push({ text: m.content });
      for (const tc of m.toolCalls || []) parts.push({ functionCall: { name: tc.name, args: tc.args ?? {} } });
      if (parts.length) push('model', parts);
    } else {
      push('user', [{ text: m.content }]);
    }
  }
  return out;
}

async function completeGemini(cfg, { system, messages, tools, toolChoice, signal }) {
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: toGeminiContents(messages),
    generationConfig: { maxOutputTokens: cfg.limits.maxOutputTokens, temperature: 0.2 },
  };
  if (tools.length) {
    body.tools = [{ functionDeclarations: tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }];
    body.toolConfig = { functionCallingConfig: { mode: toolChoice === 'none' ? 'NONE' : 'AUTO' } };
  }
  const model = encodeURIComponent(cfg.model.replace(/^models\//, ''));
  const data = await postJson(cfg, `${cfg.baseUrl}/models/${model}:generateContent`, { 'x-goog-api-key': cfg.apiKey }, body, signal);
  const parts = Array.isArray(data?.candidates?.[0]?.content?.parts) ? data.candidates[0].content.parts : [];
  return {
    text: parts.filter((p) => typeof p?.text === 'string' && !p.thought).map((p) => p.text).join(''),
    toolCalls: parts
      .filter((p) => p?.functionCall?.name)
      .map((p, i) => ({ id: p.functionCall.id || `gemini_call_${i}`, name: p.functionCall.name, args: parseArgs(p.functionCall.args) })),
    usage: {
      inputTokens: data?.usageMetadata?.promptTokenCount || 0,
      outputTokens: data?.usageMetadata?.candidatesTokenCount || 0,
    },
    raw: { geminiParts: parts },
  };
}

const WIRES = { openai: completeOpenAI, anthropic: completeAnthropic, gemini: completeGemini };

/**
 * Create a provider client for a resolved config.
 * @param {ReturnType<import('./config.mjs').resolveAssistantConfig>} cfg
 */
export function createProvider(cfg) {
  const impl = WIRES[cfg.wire];
  if (!impl) throw new ProviderError(`Unsupported provider: ${cfg.provider}`, { code: 'EUNSUPPORTED' });
  return {
    wire: cfg.wire,
    complete: (req) => impl(cfg, { tools: [], toolChoice: 'auto', ...req }),
  };
}
