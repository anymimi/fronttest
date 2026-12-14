import { useEffect, useState } from "react";
import { api } from "../api";
import { formatDateTime } from "../format";
import { useI18n } from "../i18n";
import type { IssueView, RunDetailResponse, RunDiffResponse, RunListItem } from "../types";
import { SeverityBadge } from "./Badges";

export function DiffTab({ detail }: { detail: RunDetailResponse }) {
  const { t, tOr, lang } = useI18n();
  const [candidates, setCandidates] = useState<RunListItem[]>([]);
  const [baseRunId, setBaseRunId] = useState<string>("");
  const [diff, setDiff] = useState<RunDiffResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .listRuns()
      .then(({ runs }) => {
        const others = runs
          .filter((r) => r.id !== detail.run.id)
          .sort((a, b) => {
            const aSame = a.target === detail.run.target ? 0 : 1;
            const bSame = b.target === detail.run.target ? 0 : 1;
            return aSame - bSame;
          });
        setCandidates(others);
        if (others.length > 0 && !baseRunId) {
          setBaseRunId(others[0]!.id);
        }
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [detail.run.id, detail.run.target, baseRunId]);

  useEffect(() => {
    if (!baseRunId) {
      setDiff(null);
      return;
    }
    setLoading(true);
    setError(null);
    api
      .getRunDiff(detail.run.id, baseRunId)
      .then((res) => setDiff(res))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [detail.run.id, baseRunId]);

  if (candidates.length === 0) {
    return (
      <p className="rounded-2xl border border-slate-800 bg-slate-900/40 py-10 text-center text-sm text-slate-400">
        {t("diff.noOtherRuns")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="diff-tab">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/40 p-3">
        <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-300">
          {t("diff.compareAgainst")}
          <select
            data-testid="diff-base-select"
            value={baseRunId}
            onChange={(e) => setBaseRunId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
          >
            {candidates.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id} · {run.target} ({formatDateTime(run.createdAt, lang)})
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {error}
        </p>
      )}

      {loading && <p className="py-6 text-center text-sm text-slate-400">{t("common.loading")}</p>}

      {diff && !loading && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <StatCard
              label={t("diff.new")}
              count={diff.summary.newCount}
              tone="border-rose-500/40 bg-rose-500/5 text-rose-200"
            />
            <StatCard
              label={t("diff.fixed")}
              count={diff.summary.fixedCount}
              tone="border-emerald-500/40 bg-emerald-500/5 text-emerald-200"
            />
            <StatCard
              label={t("diff.persisting")}
              count={diff.summary.persistingCount}
              tone="border-slate-700 bg-slate-900/50 text-slate-200"
            />
          </div>

          <DiffSection
            title={t("diff.new")}
            emptyText={t("diff.noneInGroup")}
            issues={diff.new}
            tOr={tOr}
          />
          <DiffSection
            title={t("diff.fixed")}
            emptyText={t("diff.noneInGroup")}
            issues={diff.fixed}
            tOr={tOr}
          />
          <DiffSection
            title={t("diff.persisting")}
            emptyText={t("diff.noneInGroup")}
            issues={diff.persisting}
            tOr={tOr}
          />
        </>
      )}
    </div>
  );
}

function StatCard({ label, count, tone }: { label: string; count: number; tone: string }) {
  return (
    <div className={`rounded-xl border p-4 ${tone}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wide">{label}</p>
      <p className="mt-1 font-mono text-2xl font-bold">{count}</p>
    </div>
  );
}

function DiffSection({
  title,
  emptyText,
  issues,
  tOr,
}: {
  title: string;
  emptyText: string;
  issues: IssueView[];
  tOr: (key: string, fallback: string) => string;
}) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
      <h3 className="text-sm font-bold text-slate-200">
        {title}
        <span className="ml-2 font-mono text-xs text-slate-500">{issues.length}</span>
      </h3>
      {issues.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">{emptyText}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {issues.map((issue, idx) => (
            <li
              key={`${issue.id}-${idx}`}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
            >
              <SeverityBadge severity={issue.severity} />
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-300">
                {tOr(`category.${issue.category}`, issue.category)}
              </span>
              <span className="min-w-0 flex-1 text-slate-200">{issue.message}</span>
              {issue.page && <span className="truncate font-mono text-[11px] text-slate-500">{issue.page}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
