import { useMemo, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { SEVERITIES, type IssueView, type RunDetailResponse, type Severity } from "../types";
import { SeverityBadge } from "./Badges";

type GroupBy = "severity" | "category";

export function IssuesTab({ detail }: { detail: RunDetailResponse }) {
  const { t, tOr } = useI18n();
  const [severityFilter, setSeverityFilter] = useState<Set<Severity>>(() => new Set(SEVERITIES));
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("severity");

  const categories = useMemo(
    () => [...new Set(detail.issues.map((i) => i.category))].sort(),
    [detail.issues],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return detail.issues.filter(
      (issue) =>
        severityFilter.has(issue.severity) &&
        (category === "all" || issue.category === category) &&
        (q === "" ||
          issue.message.toLowerCase().includes(q) ||
          (issue.page ?? "").toLowerCase().includes(q)),
    );
  }, [detail.issues, severityFilter, category, query]);

  const groups = useMemo(() => {
    const map = new Map<string, IssueView[]>();
    if (groupBy === "severity") {
      for (const s of SEVERITIES) map.set(s, []);
    }
    for (const issue of filtered) {
      const key = groupBy === "severity" ? issue.severity : issue.category;
      const list = map.get(key) ?? [];
      list.push(issue);
      map.set(key, list);
    }
    return [...map.entries()].filter(([, list]) => list.length > 0);
  }, [filtered, groupBy]);

  if (detail.issues.length === 0) {
    return (
      <p data-testid="issues-empty" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 py-10 text-center text-sm text-emerald-200">
        {t("issues.emptyRun")}
      </p>
    );
  }

  const toggleSeverity = (s: Severity) => {
    setSeverityFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  };

  const selectClass =
    "rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/40 p-3">
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">{t("issues.filter.severity")}</legend>
          {SEVERITIES.map((s) => (
            <label key={s} className="flex cursor-pointer items-center gap-1 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={severityFilter.has(s)}
                onChange={() => toggleSeverity(s)}
                className="accent-sky-500"
              />
              {t(`severity.${s}`)}
            </label>
          ))}
        </fieldset>
        <label className="flex items-center gap-1.5 text-xs text-slate-400">
          {t("issues.filter.category")}
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectClass}>
            <option value="all">{t("issues.filter.allCategories")}</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {tOr(`category.${c}`, c)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-slate-400">
          {t("issues.groupBy")}
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className={selectClass}>
            <option value="severity">{t("issues.groupBy.severity")}</option>
            <option value="category">{t("issues.groupBy.category")}</option>
          </select>
        </label>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("issues.search")}
          aria-label={t("issues.search")}
          className={`ml-auto min-w-[12rem] ${selectClass}`}
        />
      </div>

      <p className="text-xs text-slate-500">
        {t("issues.showing", { shown: filtered.length, total: detail.issues.length })}
      </p>

      {groups.map(([key, list]) => (
        <section key={key} className="flex flex-col gap-2">
          <h3 className="text-sm font-bold text-slate-200">
            {groupBy === "severity" ? t(`severity.${key}`) : tOr(`category.${key}`, key)}
            <span className="ml-2 font-mono text-xs text-slate-500">{list.length}</span>
          </h3>
          <ul className="flex flex-col gap-2">
            {list.map((issue) => (
              <IssueCard key={issue.id} runId={detail.run.id} issue={issue} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function IssueCard({ runId, issue }: { runId: string; issue: IssueView }) {
  const { t, tOr } = useI18n();
  const [open, setOpen] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "loading" | "copied" | "error">("idle");

  const copyAsPrompt = async () => {
    setCopyState("loading");
    try {
      const { markdown } = await api.getIssuePrompt(runId, issue.id);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(markdown);
      }
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
      setTimeout(() => setCopyState("idle"), 2500);
    }
  };

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-900/50">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 flex-wrap items-start gap-2 text-left"
        >
          <SeverityBadge severity={issue.severity} />
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-300">
            {tOr(`category.${issue.category}`, issue.category)}
          </span>
          {issue.viewport && (
            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-400">
              {tOr(`viewport.${issue.viewport}`, issue.viewport)}
            </span>
          )}
          <span className="min-w-0 flex-1 basis-full text-sm text-slate-100 sm:basis-auto">{issue.message}</span>
        </button>
        <button
          type="button"
          data-testid="copy-prompt-btn"
          disabled={copyState === "loading"}
          onClick={() => void copyAsPrompt()}
          className="shrink-0 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-sky-500/60 disabled:opacity-60"
        >
          {copyState === "copied"
            ? t("issues.promptCopied")
            : copyState === "error"
              ? t("issues.promptError")
              : t("issues.copyPrompt")}
        </button>
      </div>
      {open && (
        <dl className="grid gap-2 border-t border-slate-800 px-4 py-3 text-xs">
          {issue.page && (
            <div>
              <dt className="font-semibold text-slate-400">{t("issues.page")}</dt>
              <dd className="break-all font-mono text-slate-200">{issue.page}</dd>
            </div>
          )}
          {issue.evidence && (
            <div>
              <dt className="font-semibold text-slate-400">{t("issues.evidence")}</dt>
              <dd>
                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-2 font-mono text-[11px] text-slate-300">
                  {issue.evidence}
                </pre>
              </dd>
            </div>
          )}
          {issue.suggestion && (
            <div>
              <dt className="font-semibold text-slate-400">{t("issues.suggestion")}</dt>
              <dd className="text-slate-300">{issue.suggestion}</dd>
            </div>
          )}
        </dl>
      )}
    </li>
  );
}
