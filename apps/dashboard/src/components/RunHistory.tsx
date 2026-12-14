import { useI18n } from "../i18n";
import { formatDateTime, formatDuration } from "../format";
import type { Route } from "../panels/registry";
import type { RunListItem } from "../types";
import { SeverityCountsInline, StatusBadge } from "./Badges";

export function RunHistory({
  runs,
  loading,
  navigate,
  onDelete,
  onClearAll,
}: {
  runs: RunListItem[];
  loading: boolean;
  navigate: (r: Route) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
}) {
  const { t, lang } = useI18n();

  return (
    <section aria-labelledby="history-title" className="rounded-2xl border border-slate-800 bg-slate-900/40">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-3">
        <h2 id="history-title" className="text-sm font-bold text-slate-100">
          {t("history.title")}
          {runs.length > 0 && (
            <span className="ml-2 rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-400">
              {runs.length}
            </span>
          )}
        </h2>
        {runs.length > 0 && (
          <button
            type="button"
            data-testid="clear-history"
            onClick={() => {
              if (globalThis.confirm(t("history.clearConfirm"))) onClearAll();
            }}
            className="rounded-lg border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-300 hover:border-rose-500/60 hover:text-rose-200"
          >
            {t("history.clearAll")}
          </button>
        )}
      </div>

      {loading && runs.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-400">{t("common.loading")}</p>
      ) : runs.length === 0 ? (
        <div data-testid="history-empty" className="px-5 py-10 text-center">
          <p className="text-sm font-semibold text-slate-300">{t("history.empty.title")}</p>
          <p className="mt-1 text-xs text-slate-500">{t("history.empty.description")}</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-800">
          {runs.map((run) => (
            <li key={run.id} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-slate-900/70">
              <button
                type="button"
                onClick={() => navigate({ panel: "runs", runId: run.id })}
                className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left"
              >
                <span className="flex items-center gap-2">
                  <StatusBadge status={run.status} />
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-400">
                    {t(`runType.${run.type}`)}
                  </span>
                </span>
                <span className="max-w-full truncate font-mono text-sm text-slate-200">{run.target}</span>
                <span className="text-[11px] text-slate-500">
                  {formatDateTime(run.createdAt, lang)} · {formatDuration(run.durationMs)}
                </span>
              </button>
              <SeverityCountsInline counts={run.summary.bySeverity} />
              <button
                type="button"
                aria-label={t("history.delete")}
                title={t("history.delete")}
                onClick={() => onDelete(run.id)}
                className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-rose-500/10 hover:text-rose-300"
              >
                {t("common.delete")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
