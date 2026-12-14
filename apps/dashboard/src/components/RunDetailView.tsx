import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime, formatDuration } from "../format";
import { useI18n } from "../i18n";
import { runDetailTabs, type Route } from "../panels/registry";
import { isTerminalStatus, type RunDetailResponse, type RunStreamEvent } from "../types";
import { StatusBadge } from "./Badges";

interface ProgressLine {
  at: number;
  message: string;
}

export function RunDetailView({
  runId,
  tab,
  navigate,
}: {
  runId: string;
  tab: string | undefined;
  navigate: (r: Route) => void;
}) {
  const { t, lang } = useI18n();
  const [detail, setDetail] = useState<RunDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressLine[]>([]);

  const load = useCallback(async () => {
    try {
      const data = await api.getRun(runId);
      setDetail(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [runId]);

  useEffect(() => {
    setDetail(null);
    setProgress([]);
    void load();
  }, [load]);

  const status = detail?.run.status;
  const active = status !== undefined && !isTerminalStatus(status);

  // Live state via Server-Sent Events while the run is active.
  useEffect(() => {
    if (!active || typeof EventSource === "undefined") return undefined;
    const source = new EventSource(api.runEventsUrl(runId));
    source.onmessage = (msg) => {
      let event: RunStreamEvent;
      try {
        event = JSON.parse(msg.data as string) as RunStreamEvent;
      } catch {
        return;
      }
      if (event.type === "progress") {
        setProgress((prev) => [...prev.slice(-49), { at: Date.now(), message: event.message }]);
      } else if (event.type === "state") {
        setDetail((prev) => (prev ? { ...prev, run: event.run } : prev));
      } else if (event.type === "end") {
        source.close();
        void load();
      }
    };
    source.onerror = () => {
      source.close();
      void load();
    };
    return () => source.close();
  }, [active, runId, load]);

  if (error && !detail) {
    return (
      <div className="flex flex-col items-start gap-3">
        <BackLink navigate={navigate} />
        <div role="alert" className="w-full rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      </div>
    );
  }

  if (!detail) {
    return <p className="py-12 text-center text-sm text-slate-400">{t("common.loading")}</p>;
  }

  const { run } = detail;
  const tabs = runDetailTabs.list().filter((d) => !d.isAvailable || d.isAvailable(detail));
  const activeTab = tabs.find((d) => d.id === tab) ?? tabs[0];

  const handleDelete = async () => {
    if (!globalThis.confirm(t("run.deleteConfirm"))) return;
    try {
      await api.deleteRun(run.id);
      navigate({ panel: "runs" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <BackLink navigate={navigate} />

      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={run.status} />
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-400">
              {t(`runType.${run.type}`)}
            </span>
            <span className="font-mono text-[11px] text-slate-500">{run.id}</span>
          </div>
          <h1 className="mt-2 break-all font-mono text-lg font-bold text-slate-100">{run.target}</h1>
          <p className="mt-1 text-xs text-slate-400">
            {t("run.createdAt")}: {formatDateTime(run.createdAt, lang)} · {t("run.duration")}:{" "}
            {formatDuration(run.durationMs)}
          </p>
          {run.error && (
            <p role="alert" className="mt-2 rounded-lg bg-orange-500/10 px-3 py-2 text-xs text-orange-200">
              {t("run.errorPrefix")} {run.error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {detail.downloads.html && (
            <a
              href={detail.downloads.html}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/60"
            >
              {t("run.download.html")}
            </a>
          )}
          {detail.downloads.json && (
            <a
              href={detail.downloads.json}
              download
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/60"
            >
              {t("run.download.json")}
            </a>
          )}
          {detail.downloads.junit && (
            <a
              href={detail.downloads.junit}
              download
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/60"
            >
              {t("run.download.junit")}
            </a>
          )}
          {detail.downloads.sarif && (
            <a
              href={detail.downloads.sarif}
              download
              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/60"
            >
              {t("run.download.sarif")}
            </a>
          )}
          <button
            type="button"
            onClick={() => void handleDelete()}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-400 hover:border-rose-500/60 hover:text-rose-200"
          >
            {active ? t("run.cancelAndDelete") : t("common.delete")}
          </button>
        </div>
      </header>

      {active && (
        <section aria-live="polite" className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4">
          <p className="text-sm font-semibold text-sky-200">{t(`run.live.${run.status}`)}</p>
          {progress.length > 0 && (
            <ol className="mt-2 max-h-40 space-y-0.5 overflow-auto font-mono text-[11px] text-slate-400">
              {progress.map((line, i) => (
                <li key={`${line.at}-${i}`}>{line.message}</li>
              ))}
            </ol>
          )}
        </section>
      )}

      {!active && (
        <>
          <nav aria-label={t("run.tabsLabel")} className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
            {tabs.map((d) => {
              const selected = d.id === activeTab?.id;
              const badge = d.badge?.(detail);
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-current={selected ? "page" : undefined}
                  onClick={() => navigate({ panel: "runs", runId: run.id, tab: d.id })}
                  className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                    selected
                      ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/50"
                      : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                  }`}
                >
                  {t(d.labelKey)}
                  {badge !== undefined && (
                    <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          {activeTab?.render({ detail, refresh: () => void load(), navigate })}
        </>
      )}
    </div>
  );
}

function BackLink({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => navigate({ panel: "runs" })}
      className="self-start text-xs font-semibold text-sky-300 hover:text-sky-200"
    >
      ← {t("run.back")}
    </button>
  );
}
