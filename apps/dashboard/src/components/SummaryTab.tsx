import { useI18n } from "../i18n";
import { SEVERITIES, type RunDetailResponse } from "../types";
import { SEVERITY_STYLES } from "./Badges";

export function SummaryTab({ detail }: { detail: RunDetailResponse }) {
  const { t, tOr } = useI18n();
  const { summary } = detail.run;
  const categories = new Map<string, number>();
  for (const issue of detail.issues) {
    categories.set(issue.category, (categories.get(issue.category) ?? 0) + 1);
  }

  return (
    <div className="flex flex-col gap-5">
      <div
        data-testid="summary-verdict"
        className={`rounded-2xl border p-5 ${
          detail.run.status === "passed"
            ? "border-emerald-500/40 bg-emerald-500/5"
            : "border-rose-500/40 bg-rose-500/5"
        }`}
      >
        <p className="text-lg font-bold text-slate-100">
          {detail.run.status === "passed"
            ? t("summary.verdict.passed")
            : detail.run.status === "failed"
              ? t("summary.verdict.failed", { count: summary.totalIssues })
              : t(`status.${detail.run.status}`)}
        </p>
        {detail.run.type === "url" && (
          <p className="mt-1 text-xs text-slate-400">
            {t("summary.pages", {
              total: summary.pages,
              passed: summary.passedPages,
              failed: summary.failedPages,
            })}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SEVERITIES.map((s) => (
          <div key={s} className={`rounded-xl p-4 ring-1 ${SEVERITY_STYLES[s]}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wide">{t(`severity.${s}`)}</p>
            <p className="mt-1 font-mono text-2xl font-bold">{summary.bySeverity[s]}</p>
          </div>
        ))}
      </div>

      {categories.size > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
          <h3 className="text-sm font-bold text-slate-200">{t("summary.byCategory")}</h3>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {[...categories.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([category, count]) => (
                <li key={category} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-3 py-2 text-sm">
                  <span className="text-slate-300">{tOr(`category.${category}`, category)}</span>
                  <span className="font-mono text-slate-400">{count}</span>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function PagesTab({ detail }: { detail: RunDetailResponse }) {
  const { t } = useI18n();
  if (detail.pages.length === 0) {
    return <p className="py-8 text-center text-sm text-slate-400">{t("pages.empty")}</p>;
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-800">
      <table className="min-w-full divide-y divide-slate-800 text-sm">
        <thead className="bg-slate-900/80 text-left text-[11px] uppercase tracking-wide text-slate-400">
          <tr>
            <th className="px-4 py-2">{t("pages.url")}</th>
            <th className="px-4 py-2">{t("pages.status")}</th>
            <th className="px-4 py-2">{t("pages.result")}</th>
            <th className="px-4 py-2">{t("pages.issues")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {detail.pages.map((page) => (
            <tr key={page.url} className="hover:bg-slate-900/50">
              <td className="max-w-md truncate px-4 py-2 font-mono text-xs text-slate-200">{page.url}</td>
              <td className="px-4 py-2 font-mono text-xs text-slate-300">{page.status ?? "—"}</td>
              <td className="px-4 py-2">
                <span className={page.ok ? "text-emerald-300" : "text-rose-300"}>
                  {page.ok ? t("pages.ok") : t("pages.fail")}
                </span>
              </td>
              <td className="px-4 py-2 font-mono text-xs text-slate-300">{page.issueCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
