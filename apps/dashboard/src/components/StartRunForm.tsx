import { useState, type FormEvent } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { Route } from "../panels/registry";
import type { RunType } from "../types";

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function StartRunForm({
  navigate,
  onStarted,
}: {
  navigate: (r: Route) => void;
  onStarted?: () => void;
}) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(3);
  const [projectPath, setProjectPath] = useState("");
  const [busy, setBusy] = useState<RunType | null>(null);
  const [error, setError] = useState<{ type: RunType; message: string } | null>(null);

  async function start(type: RunType, target: string) {
    setError(null);
    if (type === "url" && !isHttpUrl(target)) {
      setError({ type, message: t("start.url.invalid") });
      return;
    }
    if (type === "project" && target.trim() === "") {
      setError({ type, message: t("start.project.required") });
      return;
    }
    setBusy(type);
    try {
      const { run } = await api.createRun({
        type,
        target: target.trim(),
        options: type === "url" ? { maxPages } : {},
        lang,
      });
      onStarted?.();
      navigate({ panel: "runs", runId: run.id });
    } catch (err) {
      setError({ type, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }

  const onUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    void start("url", url);
  };
  const onProjectSubmit = (e: FormEvent) => {
    e.preventDefault();
    void start("project", projectPath);
  };

  const inputClass =
    "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none";

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form
        onSubmit={onUrlSubmit}
        className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
        aria-labelledby="start-url-title"
      >
        <div>
          <h2 id="start-url-title" className="text-base font-bold text-slate-100">
            {t("start.url.title")}
          </h2>
          <p className="mt-1 text-xs text-slate-400">{t("start.url.description")}</p>
        </div>
        <label className="text-xs font-semibold text-slate-300">
          {t("start.url.label")}
          <input
            data-testid="start-url-input"
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://localhost:3000"
            className={`mt-1 ${inputClass}`}
          />
        </label>
        <label className="text-xs font-semibold text-slate-300">
          {t("start.url.maxPages")}
          <input
            type="number"
            min={1}
            max={50}
            value={maxPages}
            onChange={(e) => setMaxPages(Math.min(50, Math.max(1, Number(e.target.value) || 1)))}
            className={`mt-1 w-24 ${inputClass}`}
          />
        </label>
        {error?.type === "url" && (
          <p role="alert" className="text-xs text-rose-300">
            {error.message}
          </p>
        )}
        <button
          type="submit"
          disabled={busy !== null}
          className="mt-auto rounded-lg bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy === "url" ? t("start.starting") : t("start.url.submit")}
        </button>
      </form>

      <form
        onSubmit={onProjectSubmit}
        className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
        aria-labelledby="start-project-title"
      >
        <div>
          <h2 id="start-project-title" className="text-base font-bold text-slate-100">
            {t("start.project.title")}
          </h2>
          <p className="mt-1 text-xs text-slate-400">{t("start.project.description")}</p>
        </div>
        <label className="text-xs font-semibold text-slate-300">
          {t("start.project.label")}
          <input
            data-testid="start-project-input"
            type="text"
            value={projectPath}
            onChange={(e) => setProjectPath(e.target.value)}
            placeholder={t("start.project.placeholder")}
            className={`mt-1 font-mono ${inputClass}`}
          />
        </label>
        <p className="text-[11px] text-slate-500">{t("start.project.readonly")}</p>
        {error?.type === "project" && (
          <p role="alert" className="text-xs text-rose-300">
            {error.message}
          </p>
        )}
        <button
          type="submit"
          disabled={busy !== null}
          className="mt-auto rounded-lg border border-sky-500/60 bg-sky-500/10 px-4 py-2 text-sm font-bold text-sky-200 transition hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy === "project" ? t("start.starting") : t("start.project.submit")}
        </button>
      </form>
    </div>
  );
}
