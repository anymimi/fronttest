import { Check, CheckCircle2, ChevronDown, ChevronRight, Copy, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { SEVERITIES, type IssueView, type RunDetailResponse, type Severity } from "@/types";
import { SEVERITY_STYLES, SeverityBadge } from "./Badges";

type GroupBy = "severity" | "category";

export function IssuesTab({
  detail,
  focusIssueId,
}: {
  detail: RunDetailResponse;
  focusIssueId?: string;
}) {
  const { t, tOr } = useI18n();
  const [severityFilter, setSeverityFilter] = useState<Set<Severity>>(() => new Set(SEVERITIES));
  const [category, setCategory] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [groupBy, setGroupBy] = useState<GroupBy>("severity");
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const categories = useMemo(
    () => [...new Set(detail.issues.map((i) => i.category))].sort(),
    [detail.issues],
  );

  // Ensure focused issue is visible when jumping from AI Assistant or URL query.
  useEffect(() => {
    if (!focusIssueId) return undefined;
    const match = detail.issues.find((i) => i.id === focusIssueId);
    if (!match) return undefined;

    setSeverityFilter((prev) => {
      if (prev.has(match.severity)) return prev;
      const next = new Set(prev);
      next.add(match.severity);
      return next;
    });
    setCategory((prev) => (prev !== "all" && prev !== match.category ? "all" : prev));
    setQuery((prev) => (prev.trim() !== "" ? "" : prev));
    setHighlightedId(focusIssueId);
    const timer = setTimeout(() => setHighlightedId(null), 2600);
    return () => clearTimeout(timer);
  }, [focusIssueId, detail.run.id, detail.issues]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return detail.issues.filter(
      (issue) =>
        severityFilter.has(issue.severity) &&
        (category === "all" || issue.category === category) &&
        (q === "" ||
          issue.id.toLowerCase().includes(q) ||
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
      <div
        data-testid="issues-empty"
        className="flex flex-col items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 py-10 text-center text-sm text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/35 dark:text-emerald-200"
      >
        <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
        <p className="font-medium">{t("issues.emptyRun")}</p>
      </div>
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

  const resetFilters = () => {
    setSeverityFilter(new Set(SEVERITIES));
    setCategory("all");
    setQuery("");
  };

  const selectClass =
    "h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring/35";

  return (
    <div className="flex flex-col gap-4">
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-3">
          <fieldset className="flex flex-wrap items-center gap-1.5">
            <legend className="sr-only">{t("issues.filter.severity")}</legend>
            {SEVERITIES.map((s) => {
              const active = severityFilter.has(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleSeverity(s)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-all",
                    active
                      ? SEVERITY_STYLES[s]
                      : "border-border bg-transparent text-muted-foreground opacity-60 hover:opacity-100",
                  )}
                >
                  {t(`severity.${s}`)}
                </button>
              );
            })}
          </fieldset>

          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>{t("issues.filter.category")}</span>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={selectClass}
            >
              <option value="all">{t("issues.filter.allCategories")}</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {tOr(`category.${c}`, c)}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>{t("issues.groupBy")}</span>
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupBy)}
              className={selectClass}
            >
              <option value="severity">{t("issues.groupBy.severity")}</option>
              <option value="category">{t("issues.groupBy.category")}</option>
            </select>
          </label>

          <div className="relative ml-auto min-w-[12rem] flex-1 sm:max-w-xs sm:flex-initial">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("issues.search")}
              aria-label={t("issues.search")}
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
      </Card>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{t("issues.showing", { shown: filtered.length, total: detail.issues.length })}</span>
        {filtered.length !== detail.issues.length && (
          <Button type="button" variant="link" size="sm" onClick={resetFilters} className="h-auto p-0 text-xs">
            {t("issues.clearFilters")}
          </Button>
        )}
      </div>

      {groups.length === 0 ? (
        <Card className="flex flex-col items-center gap-2 py-10 text-center">
          <p className="text-sm text-muted-foreground">{t("issues.noMatches")}</p>
          <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
            {t("issues.clearFilters")}
          </Button>
        </Card>
      ) : (
        groups.map(([key, list]) => (
          <section key={key} className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-foreground">
                {groupBy === "severity" ? t(`severity.${key}`) : tOr(`category.${key}`, key)}
              </h3>
              <Badge variant="secondary" className="rounded-full font-mono text-[11px]">
                {list.length}
              </Badge>
            </div>
            <ul className="flex flex-col gap-2">
              {list.map((issue) => (
                <IssueCard
                  key={issue.id}
                  runId={detail.run.id}
                  issue={issue}
                  focused={focusIssueId === issue.id}
                  highlighted={highlightedId === issue.id}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function IssueCard({
  runId,
  issue,
  focused,
  highlighted,
}: {
  runId: string;
  issue: IssueView;
  focused: boolean;
  highlighted: boolean;
}) {
  const { t, tOr } = useI18n();
  const [open, setOpen] = useState(focused);
  const [copyState, setCopyState] = useState<"idle" | "loading" | "copied" | "error">("idle");
  const itemRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    if (!focused) return;
    setOpen(true);
    const frame = requestAnimationFrame(() => {
      itemRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focused]);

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
    <li
      ref={itemRef}
      id={`issue-${issue.id}`}
      className={cn(
        "rounded-xl border border-border bg-card text-card-foreground shadow-sm transition-all duration-300",
        highlighted && "border-primary/60 bg-primary/5 ring-2 ring-primary/40",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? t("issues.collapse") : t("issues.expand")}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left focus-visible:outline-none"
        >
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <SeverityBadge severity={issue.severity} />
          <Badge variant="secondary" className="text-[11px] font-normal">
            {tOr(`category.${issue.category}`, issue.category)}
          </Badge>
          {issue.viewport && (
            <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
              {tOr(`viewport.${issue.viewport}`, issue.viewport)}
            </Badge>
          )}
          <span className="font-mono text-[11px] text-muted-foreground">{issue.id}</span>
          <span className="min-w-0 flex-1 basis-full text-sm font-medium text-foreground sm:basis-auto">
            {issue.message}
          </span>
        </button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="copy-prompt-btn"
          disabled={copyState === "loading"}
          onClick={() => void copyAsPrompt()}
          className="h-7 shrink-0 gap-1.5 px-2.5 text-[11px]"
        >
          {copyState === "copied" ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t("issues.promptCopied")}</span>
            </>
          ) : copyState === "error" ? (
            <span className="text-destructive">{t("issues.promptError")}</span>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>{t("issues.copyPrompt")}</span>
            </>
          )}
        </Button>
      </div>

      {open && (
        <dl className="grid gap-3 border-t border-border bg-muted/25 px-4 py-3.5 text-xs">
          {issue.page && (
            <div>
              <dt className="font-semibold text-muted-foreground">{t("issues.page")}</dt>
              <dd className="mt-0.5 break-all font-mono text-foreground">{issue.page}</dd>
            </div>
          )}
          {issue.evidence && (
            <div>
              <dt className="font-semibold text-muted-foreground">{t("issues.evidence")}</dt>
              <dd>
                <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/60 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                  {issue.evidence}
                </pre>
              </dd>
            </div>
          )}
          {issue.suggestion && (
            <div>
              <dt className="font-semibold text-muted-foreground">{t("issues.suggestion")}</dt>
              <dd className="mt-0.5 leading-relaxed text-foreground">{issue.suggestion}</dd>
            </div>
          )}
        </dl>
      )}
    </li>
  );
}
