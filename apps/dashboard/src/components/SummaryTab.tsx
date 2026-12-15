import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { SEVERITIES, type RunDetailResponse } from "@/types";
import { SEVERITY_STYLES } from "./Badges";

export function SummaryTab({ detail }: { detail: RunDetailResponse }) {
  const { t, tOr } = useI18n();
  const { summary } = detail.run;
  const categories = new Map<string, number>();
  for (const issue of detail.issues) {
    categories.set(issue.category, (categories.get(issue.category) ?? 0) + 1);
  }

  const isPassed = detail.run.status === "passed";
  const isFailed = detail.run.status === "failed";

  return (
    <div className="flex flex-col gap-5">
      <div
        data-testid="summary-verdict"
        className={cn(
          "flex items-start gap-3.5 rounded-xl border p-5",
          isPassed
            ? "border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-100"
            : isFailed
              ? "border-rose-200 bg-rose-50/70 text-rose-950 dark:border-rose-800/60 dark:bg-rose-950/35 dark:text-rose-100"
              : "border-border bg-card text-foreground",
        )}
      >
        {isPassed ? (
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : isFailed ? (
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
        ) : (
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0">
          <p className="text-base font-semibold">
            {isPassed
              ? t("summary.verdict.passed")
              : isFailed
                ? t("summary.verdict.failed", { count: summary.totalIssues })
                : t(`status.${detail.run.status}`)}
          </p>
          {detail.run.type === "url" && (
            <p className="mt-1 text-xs opacity-80">
              {t("summary.pages", {
                total: summary.pages,
                passed: summary.passedPages,
                failed: summary.failedPages,
              })}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SEVERITIES.map((s) => (
          <div key={s} className={cn("rounded-xl border p-4 shadow-sm", SEVERITY_STYLES[s])}>
            <p className="text-[11px] font-semibold uppercase tracking-wide opacity-85">
              {t(`severity.${s}`)}
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold">{summary.bySeverity[s]}</p>
          </div>
        ))}
      </div>

      {categories.size > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">{t("summary.byCategory")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2">
              {[...categories.entries()]
                .sort((a, b) => b[1] - a[1])
                .map(([category, count]) => (
                  <li
                    key={category}
                    className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-sm"
                  >
                    <span className="text-foreground">{tOr(`category.${category}`, category)}</span>
                    <Badge variant="secondary" className="font-mono text-xs">
                      {count}
                    </Badge>
                  </li>
                ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function PagesTab({ detail }: { detail: RunDetailResponse }) {
  const { t } = useI18n();
  if (detail.pages.length === 0) {
    return (
      <Card className="py-10 text-center text-sm text-muted-foreground">{t("pages.empty")}</Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-border text-sm">
          <thead className="bg-muted/50 text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5">{t("pages.url")}</th>
              <th className="px-4 py-2.5">{t("pages.status")}</th>
              <th className="px-4 py-2.5">{t("pages.result")}</th>
              <th className="px-4 py-2.5 text-right">{t("pages.issues")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {detail.pages.map((page) => (
              <tr key={page.url} className="transition-colors hover:bg-muted/30">
                <td className="max-w-md truncate px-4 py-2.5 font-mono text-xs text-foreground">
                  {page.url}
                </td>
                <td className="px-4 py-2.5 font-mono text-xs text-muted-foreground">
                  {page.status ?? "—"}
                </td>
                <td className="px-4 py-2.5">
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      page.ok
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                        : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300",
                    )}
                  >
                    {page.ok ? t("pages.ok") : t("pages.fail")}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-xs text-foreground">
                  {page.issueCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
