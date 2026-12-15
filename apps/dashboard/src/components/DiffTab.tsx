import { GitCompareArrows } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/format";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { IssueView, RunDetailResponse, RunDiffResponse } from "@/types";
import { SeverityBadge } from "./Badges";
import { useRuns } from "./RunsContext";

export function DiffTab({ detail }: { detail: RunDetailResponse }) {
  const { t, tOr, lang } = useI18n();
  const { runs } = useRuns();
  const [baseRunId, setBaseRunId] = useState<string>("");
  const [diff, setDiff] = useState<RunDiffResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidates = useMemo(() => {
    return runs
      .filter((r) => r.id !== detail.run.id)
      .sort((a, b) => {
        const aSame = a.target === detail.run.target ? 0 : 1;
        const bSame = b.target === detail.run.target ? 0 : 1;
        return aSame - bSame;
      });
  }, [runs, detail.run.id, detail.run.target]);

  useEffect(() => {
    if (candidates.length === 0) {
      setBaseRunId("");
      return;
    }
    if (!baseRunId || !candidates.some((c) => c.id === baseRunId)) {
      setBaseRunId(candidates[0]!.id);
    }
  }, [candidates, baseRunId]);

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
      <Card className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
        <GitCompareArrows className="h-5 w-5 opacity-60" />
        <p>{t("diff.noOtherRuns")}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="diff-tab">
      <Card className="p-3.5">
        <label className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-foreground">
          <span>{t("diff.compareAgainst")}</span>
          <select
            data-testid="diff-base-select"
            value={baseRunId}
            onChange={(e) => setBaseRunId(e.target.value)}
            className="h-8 max-w-full rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring/35"
          >
            {candidates.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id} · {run.target} ({formatDateTime(run.createdAt, lang)})
              </option>
            ))}
          </select>
        </label>
      </Card>

      {error && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive"
        >
          {error}
        </p>
      )}

      {loading && (
        <p className="py-6 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
      )}

      {diff && !loading && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard
              label={t("diff.new")}
              count={diff.summary.newCount}
              tone="border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-200"
            />
            <StatCard
              label={t("diff.fixed")}
              count={diff.summary.fixedCount}
              tone="border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200"
            />
            <StatCard
              label={t("diff.persisting")}
              count={diff.summary.persistingCount}
              tone="border-border bg-card text-foreground"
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
    <div className={cn("rounded-xl border p-4 shadow-sm", tone)}>
      <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{label}</p>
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
    <Card>
      <CardHeader className="flex flex-row items-center gap-2 space-y-0 pb-3">
        <CardTitle className="text-sm font-semibold">{title}</CardTitle>
        <Badge variant="secondary" className="rounded-full font-mono text-[11px]">
          {issues.length}
        </Badge>
      </CardHeader>
      <CardContent>
        {issues.length === 0 ? (
          <p className="text-xs text-muted-foreground">{emptyText}</p>
        ) : (
          <ul className="space-y-2">
            {issues.map((issue, idx) => (
              <li
                key={`${issue.id}-${idx}`}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-border/80 bg-muted/35 px-3 py-2 text-xs"
              >
                <SeverityBadge severity={issue.severity} />
                <Badge variant="secondary" className="text-[11px] font-normal">
                  {tOr(`category.${issue.category}`, issue.category)}
                </Badge>
                <span className="min-w-0 flex-1 text-foreground">{issue.message}</span>
                {issue.page && (
                  <span className="truncate font-mono text-[11px] text-muted-foreground">
                    {issue.page}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
