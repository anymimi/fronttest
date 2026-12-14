import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  ASSISTANT_PROVIDERS,
  type AssistantBudget,
  type AssistantStatus,
  type AssistantToolCall,
  type AssistantUsage,
  type ChatMessage,
} from "../types";

interface ProviderDefaults {
  model: string;
  baseUrl: string;
  keyRequired: boolean;
}

const PROVIDER_DEFAULTS: Record<string, ProviderDefaults> = {
  openai: { model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1", keyRequired: true },
  anthropic: { model: "claude-3-5-haiku-latest", baseUrl: "https://api.anthropic.com", keyRequired: true },
  gemini: { model: "gemini-2.0-flash", baseUrl: "https://generativelanguage.googleapis.com/v1beta", keyRequired: true },
  openrouter: { model: "openai/gpt-4o-mini", baseUrl: "https://openrouter.ai/api/v1", keyRequired: true },
  deepseek: { model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1", keyRequired: true },
  ollama: { model: "llama3.1", baseUrl: "http://127.0.0.1:11434/v1", keyRequired: false },
  lmstudio: { model: "local-model", baseUrl: "http://127.0.0.1:1234/v1", keyRequired: false },
  "openai-compatible": { model: "", baseUrl: "", keyRequired: false },
};

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: AssistantToolCall[];
  usage?: AssistantUsage;
}

export function AssistantPanel({ runId }: { runId?: string }) {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [showConfig, setShowConfig] = useState(false);

  // Config form state (API key stays in component state only while typing, then memory-only on server).
  const [provider, setProvider] = useState("openai");
  const [model, setModel] = useState("gpt-4o-mini");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  // Chat state
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [budget, setBudget] = useState<AssistantBudget | null>(null);
  const sessionIdRef = useRef(`session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const loadStatus = useCallback(async () => {
    try {
      const s = await api.getAssistantStatus();
      setStatus(s);
      const nextProvider = s.provider || "openai";
      setProvider(nextProvider);
      setModel(s.model || PROVIDER_DEFAULTS[nextProvider]?.model || "");
      setBaseUrl(s.baseUrl || PROVIDER_DEFAULTS[nextProvider]?.baseUrl || "");
      setEnabled(s.enabled || !s.provider);
      if (!s.enabled) setShowConfig(true);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleProviderChange = (next: string) => {
    setProvider(next);
    const defaults = PROVIDER_DEFAULTS[next];
    if (defaults) {
      setModel(defaults.model);
      setBaseUrl(defaults.baseUrl);
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigError(null);
    setConfigMsg(null);
    try {
      const next = await api.saveAssistantConfig({
        enabled,
        provider,
        model: model.trim(),
        baseUrl: baseUrl.trim(),
        ...(apiKey.trim() !== "" ? { apiKey: apiKey.trim() } : {}),
      });
      setStatus(next);
      setApiKey("");
      setConfigMsg(t("common.saved"));
      if (next.enabled) setShowConfig(false);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleClearKey = async () => {
    setSavingConfig(true);
    setConfigError(null);
    setConfigMsg(null);
    try {
      const next = await api.saveAssistantConfig({ clearKey: true });
      setStatus(next);
      setApiKey("");
      setConfigMsg(t("assistant.config.keyCleared"));
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const content = input.trim();
    if (!content || sending || !status?.enabled) return;

    const userEntry: ChatEntry = { id: `u-${Date.now()}`, role: "user", content };
    const nextEntries = [...entries, userEntry];
    setEntries(nextEntries);
    setInput("");
    setChatError(null);
    setSending(true);

    try {
      const messages: ChatMessage[] = nextEntries.map((m) => ({ role: m.role, content: m.content }));
      const res = await api.chatAssistant({
        messages,
        ...(runId ? { runId } : {}),
        lang,
        sessionId: sessionIdRef.current,
      });
      if (res.summary) setSummary(res.summary);
      setBudget(res.budget);
      setEntries((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.reply,
          toolCalls: res.toolCalls,
          usage: res.usage,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  const handleReset = () => {
    setEntries([]);
    setBudget(null);
    setChatError(null);
    sessionIdRef.current = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  };

  const inputClass =
    "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none";

  if (loadingStatus) {
    return <p className="py-8 text-center text-sm text-slate-400">{t("common.loading")}</p>;
  }

  return (
    <div className="flex flex-col gap-4" data-testid="assistant-panel">
      <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-100">{t("assistant.title")}</h2>
            <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200 ring-1 ring-sky-500/40">
              {t("assistant.badge")}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">{t("assistant.description")}</p>
          {status && (
            <p className="mt-2 font-mono text-[11px] text-slate-400">
              {status.enabled
                ? t("assistant.status.ready", {
                    provider: status.provider,
                    model: status.model || "—",
                  })
                : t("assistant.status.disabled")}
              {status.keySet && status.keyHint ? ` · ${t("assistant.config.keySet", { hint: status.keyHint })}` : ""}
              {runId ? ` · ${t("assistant.focusRun", { runId })}` : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/60"
          >
            {showConfig ? t("assistant.config.hide") : t("assistant.config.show")}
          </button>
          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleReset}
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-400 hover:border-rose-500/60 hover:text-rose-200"
            >
              {t("assistant.chat.reset")}
            </button>
          )}
        </div>
      </header>

      {showConfig && (
        <form
          onSubmit={(e) => void handleSaveConfig(e)}
          className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 sm:grid-cols-2"
          data-testid="assistant-config-form"
        >
          <div className="sm:col-span-2">
            <h3 className="text-sm font-bold text-slate-200">{t("assistant.config.title")}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{t("assistant.config.memoryNotice")}</p>
          </div>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
            {t("assistant.config.provider")}
            <select
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value)}
              className={inputClass}
            >
              {ASSISTANT_PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {t(`assistant.provider.${p}`)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
            {t("assistant.config.model")}
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={PROVIDER_DEFAULTS[provider]?.model || "gpt-4o-mini"}
              className={`font-mono ${inputClass}`}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
            {t("assistant.config.baseUrl")}
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={PROVIDER_DEFAULTS[provider]?.baseUrl || "https://api.openai.com/v1"}
              className={`font-mono ${inputClass}`}
            />
          </label>

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
            {t("assistant.config.apiKey")}
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                status?.keySet && status.keyHint
                  ? t("assistant.config.apiKeyKeep", { hint: status.keyHint })
                  : t("assistant.config.apiKeyPlaceholder")
              }
              className={`font-mono ${inputClass}`}
            />
            <span className="font-normal text-[11px] text-slate-500">{t("assistant.config.apiKeyHint")}</span>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-300 sm:col-span-2">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-sky-500"
            />
            {t("assistant.config.enable")}
          </label>

          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button
              type="submit"
              disabled={savingConfig}
              className="rounded-lg bg-sky-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
            >
              {savingConfig ? t("common.saving") : t("common.save")}
            </button>
            {status?.keySet && (
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => void handleClearKey()}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-rose-500/60 hover:text-rose-200"
              >
                {t("assistant.config.clearKey")}
              </button>
            )}
            {configMsg && <span className="text-xs text-emerald-300">{configMsg}</span>}
            {configError && (
              <span role="alert" className="text-xs text-rose-300">
                {configError}
              </span>
            )}
          </div>
        </form>
      )}

      {summary && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4" data-testid="assistant-summary">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">
            {t("assistant.summary.title")}
          </h3>
          <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 font-mono text-[11px] text-slate-300">
            {JSON.stringify(summary, null, 2)}
          </pre>
        </section>
      )}

      {budget && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/30 px-4 py-2 text-[11px] text-slate-400"
          data-testid="assistant-budget"
        >
          <span>
            {t("assistant.budget.tokens", {
              used: budget.sessionTokens,
              max: budget.maxSessionTokens,
            })}
          </span>
          <span>
            {t("assistant.budget.tools", {
              used: budget.used,
              max: budget.maxToolCalls,
            })}
          </span>
        </div>
      )}

      <section className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
        {entries.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            {status?.enabled ? t("assistant.chat.empty") : t("assistant.chat.needsConfig")}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className={`rounded-xl p-3 text-sm ${
                  entry.role === "user"
                    ? "ml-8 border border-sky-500/30 bg-sky-500/10 text-slate-100"
                    : "mr-8 border border-slate-800 bg-slate-950/70 text-slate-200"
                }`}
              >
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {entry.role === "user" ? t("assistant.role.user") : t("assistant.role.assistant")}
                </p>
                <div className="whitespace-pre-wrap break-words leading-relaxed">{entry.content}</div>
                {entry.toolCalls && entry.toolCalls.length > 0 && (
                  <details className="mt-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-slate-400">
                      {t("assistant.toolCalls.title", { count: entry.toolCalls.length })}
                    </summary>
                    <ul className="mt-2 space-y-1 font-mono text-[11px] text-slate-300">
                      {entry.toolCalls.map((tc) => (
                        <li key={tc.id} className="flex flex-wrap items-center gap-2">
                          <span className={tc.ok ? "text-emerald-300" : "text-rose-300"}>
                            {tc.ok ? "✓" : "✗"}
                          </span>
                          <span>{tc.name}</span>
                          <span className="truncate text-slate-500">{JSON.stringify(tc.args)}</span>
                          {tc.durationMs !== undefined && (
                            <span className="ml-auto text-slate-500">{tc.durationMs}ms</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {entry.usage && (
                  <p className="mt-2 font-mono text-[10px] text-slate-500">
                    {t("assistant.usage.line", {
                      tokens: entry.usage.totalTokens,
                      calls: entry.usage.llmCalls,
                    })}
                    {entry.usage.estimated ? ` (${t("assistant.usage.estimated")})` : ""}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}

        {chatError && (
          <p role="alert" className="rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {chatError}
          </p>
        )}

        <form onSubmit={(e) => void handleSend(e)} className="flex gap-2">
          <input
            type="text"
            data-testid="assistant-chat-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={!status?.enabled || sending}
            placeholder={
              status?.enabled ? t("assistant.chat.placeholder") : t("assistant.chat.disabledPlaceholder")
            }
            className={inputClass}
          />
          <button
            type="submit"
            disabled={!status?.enabled || sending || input.trim() === ""}
            className="shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {sending ? t("assistant.chat.sending") : t("assistant.chat.send")}
          </button>
        </form>
      </section>
    </div>
  );
}
