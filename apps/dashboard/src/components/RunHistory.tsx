import { Clock, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatDuration } from "@/format";
import { useI18n } from "@/i18n";
import type { Route } from "@/panels/registry";
import type { RunListItem } from "@/types";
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
    <Card aria-labelledby="history-title" className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-border px-5 py-3.5">
        <div className="flex items-center gap-2">
          <CardTitle id="history-title" className="text-sm font-semibold">
            {t("history.title")}
          </CardTitle>
          {runs.length > 0 && (
            <Badge variant="secondary" className="rounded-full font-mono text-[11px]">
              {runs.length}
            </Badge>
          )}
        </div>
        {runs.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="clear-history"
            onClick={() => {
              if (globalThis.confirm(t("history.clearConfirm"))) onClearAll();
            }}
            className="h-7 px-2.5 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            {t("history.clearAll")}
          </Button>
        )}
      </CardHeader>

      {loading && runs.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-muted-foreground">{t("common.loading")}</p>
      ) : runs.length === 0 ? (
        <div data-testid="history-empty" className="px-5 py-10 text-center">
          <p className="text-sm font-medium text-foreground">{t("history.empty.title")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("history.empty.description")}</p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {runs.map((run) => (
            <li
              key={run.id}
              className="group flex flex-wrap items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/40"
            >
              <button
                type="button"
                onClick={() => navigate({ panel: "runs", runId: run.id })}
                className="flex min-w-0 flex-1 flex-col items-start gap-1 text-left focus-visible:outline-none"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={run.status} />
                  <Badge variant="secondary" className="px-1.5 py-0 text-[10px] uppercase">
                    {t(`runType.${run.type}`)}
                  </Badge>
                </span>
                <span className="max-w-full truncate font-mono text-sm font-medium text-foreground group-hover:text-primary">
                  {run.target}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Clock className="h-3 w-3" />
                  {formatDateTime(run.createdAt, lang)} · {formatDuration(run.durationMs)}
                </span>
              </button>

              <SeverityCountsInline counts={run.summary.bySeverity} />

              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("history.delete")}
                title={t("history.delete")}
                onClick={() => onDelete(run.id)}
                className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
