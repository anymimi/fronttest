import { useEffect, useState } from "react";
import { api } from "../api";
import { SUPPORTED_LANGS, normalizeLang, useI18n, type Lang } from "../i18n";
import type { SettingsView } from "../types";

export function SettingsPanel() {
  const { t, lang, setLang } = useI18n();
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [keep, setKeep] = useState(50);
  const [olderThanDays, setOlderThanDays] = useState<string>("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then((data) => {
        setSettings(data);
        setKeep(data.retention.keep);
        setOlderThanDays(data.retention.olderThanDays ? String(data.retention.olderThanDays) : "");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  const save = async () => {
    setError(null);
    setStatus(null);
    try {
      const days = Number.parseInt(olderThanDays, 10);
      const next = await api.saveSettings({
        language: lang,
        retention: { keep, olderThanDays: Number.isFinite(days) && days > 0 ? days : null },
      });
      setSettings(next);
      setStatus(t("common.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearHistory = async () => {
    if (!globalThis.confirm(t("history.clearConfirm"))) return;
    setError(null);
    try {
      const { removed } = await api.cleanRuns({ all: true });
      setStatus(t("settings.cleared", { count: removed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const inputClass =
    "rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      <h1 className="text-xl font-bold text-slate-100">{t("settings.title")}</h1>

      <section className="flex flex-col gap-4 rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
          {t("settings.language")}
          <select
            value={lang}
            onChange={(e) => setLang(normalizeLang(e.target.value) ?? "en")}
            className={inputClass}
          >
            {SUPPORTED_LANGS.map((code: Lang) => (
              <option key={code} value={code}>
                {t(`language.${code}`)}
              </option>
            ))}
          </select>
          <span className="font-normal text-slate-500">{t("settings.languageHint")}</span>
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
          {t("settings.retentionKeep")}
          <input
            type="number"
            min={1}
            max={1000}
            value={keep}
            onChange={(e) => setKeep(Math.min(1000, Math.max(1, Number(e.target.value) || 1)))}
            className={`w-32 ${inputClass}`}
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
          {t("settings.retentionDays")}
          <input
            type="number"
            min={0}
            max={3650}
            value={olderThanDays}
            placeholder={t("settings.retentionDaysNone")}
            onChange={(e) => setOlderThanDays(e.target.value)}
            className={`w-32 ${inputClass}`}
          />
        </label>

        <div className="flex flex-col gap-1 text-xs font-semibold text-slate-300">
          {t("settings.dataDir")}
          <code data-testid="data-dir" className="break-all rounded-lg bg-slate-950 px-3 py-2 font-mono text-xs font-normal text-slate-300">
            {settings?.dataDir ?? "—"}
          </code>
          <span className="font-normal text-slate-500">{t("settings.dataDirHint")}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void save()}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
          >
            {t("common.save")}
          </button>
          {status && <span className="text-xs text-emerald-300">{status}</span>}
          {error && (
            <span role="alert" className="text-xs text-rose-300">
              {error}
            </span>
          )}
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-5">
        <div>
          <h2 className="text-sm font-bold text-rose-200">{t("settings.dangerTitle")}</h2>
          <p className="text-xs text-slate-400">{t("settings.dangerDescription")}</p>
        </div>
        <button
          type="button"
          onClick={() => void clearHistory()}
          className="rounded-lg border border-rose-500/60 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/10"
        >
          {t("history.clearAll")}
        </button>
      </section>
    </div>
  );
}
