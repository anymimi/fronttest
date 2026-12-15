import {
  ArrowLeft,
  Clock,
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAssistant } from "@/context/AssistantContext";
import { formatDateTime, formatDuration } from "@/format";
import { useI18n } from "@/i18n";
import { runDetailTabs, type Route } from "@/panels/registry";
import { isTerminalStatus, type RunDetailResponse, type RunStreamEvent } from "@/types";
import { StatusBadge } from "./Badges";
import { useRuns } from "./RunsContext";

interface ProgressLine {
  at: number;
  message: string;
}

export function RunDetailView({
  runId,
  tab,
  focusIssueId,
  navigate,
}: {
  runId: string;
  tab: string | undefined;
  focusIssueId?: string;
  navigate: (r: Route) => void;
}) {
  const { t, lang } = useI18n();
  const { setActiveDetail, refresh: refreshRuns, deleteRun } = useRuns();
  const { setDrawerOpen, setActiveRunId } = useAssistant();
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
    return () => {
      setActiveDetail(null);
    };
  }, [load, setActiveDetail]);

  // Keep shared RunsContext activeDetail synchronized without mutating parent state inside setDetail updater.
  useEffect(() => {
    setActiveDetail(detail);
  }, [detail, setActiveDetail]);

  // If a legacy #/runs/:id/assistant URL is visited, open the AI drawer automatically.
  useEffect(() => {
    if (tab === "assistant") {
      setActiveRunId(runId);
      setDrawerOpen(true);
    }
  }, [tab, runId, setActiveRunId, setDrawerOpen]);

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
        if (isTerminalStatus(event.run.status)) {
          source.close();
          void load();
          void refreshRuns();
        } else {
          setDetail((prev) => (prev ? { ...prev, run: event.run } : prev));
        }
      } else if (event.type === "end") {
        source.close();
        void load();
        void refreshRuns();
      }
    };
    source.onerror = () => {
      source.close();
      void load();
      void refreshRuns();
    };
    return () => source.close();
  }, [active, runId, load, refreshRuns]);

  if (error && !detail) {
    return (
      <div className="flex flex-col items-start gap-3">
        <BackLink navigate={navigate} />
        <div
          role="alert"
          className="w-full rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>{t("common.loading")}</span>
      </div>
    );
  }

  const { run } = detail;
  const tabs = runDetailTabs.list().filter((d) => !d.isAvailable || d.isAvailable(detail));
  const resolvedTabId =
    focusIssueId && tabs.some((d) => d.id === "issues")
      ? "issues"
      : (tabs.find((d) => d.id === tab)?.id ?? tabs[0]?.id ?? "summary");

  const handleDelete = async () => {
    if (!globalThis.confirm(t("run.deleteConfirm"))) return;
    try {
      await deleteRun(run.id);
      navigate({ panel: "runs" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAskAi = () => {
    setActiveRunId(run.id);
    setDrawerOpen(true);
  };

  return (
    <div className="flex flex-col gap-5">
      <BackLink navigate={navigate} />

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={run.status} />
              <Badge variant="secondary" className="text-[10px] uppercase">
                {t(`runType.${run.type}`)}
              </Badge>
              <span className="font-mono text-[11px] text-muted-foreground">{run.id}</span>
            </div>

            <h1 className="break-all font-mono text-lg font-semibold tracking-tight text-foreground">
              {run.target}
            </h1>

            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {t("run.createdAt")}: {formatDateTime(run.createdAt, lang)}
              </span>
              <span>
                {t("run.duration")}: {formatDuration(run.durationMs)}
              </span>
            </p>

            {run.error && (
              <p
                role="alert"
                className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900 dark:border-orange-800/60 dark:bg-orange-950/40 dark:text-orange-200"
              >
                {t("run.errorPrefix")} {run.error}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!active && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAskAi}
                className="gap-1.5 border-primary/30 text-primary hover:bg-primary/10 hover:text-primary"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t("run.askAi")}</span>
              </Button>
            )}

            {detail.downloads.html && (
              <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs">
                <a href={detail.downloads.html} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{t("run.download.html")}</span>
                </a>
              </Button>
            )}
            {detail.downloads.json && (
              <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs">
                <a href={detail.downloads.json} download>
                  <Download className="h-3.5 w-3.5" />
                  <span>{t("run.download.json")}</span>
                </a>
              </Button>
            )}
            {detail.downloads.junit && (
              <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs">
                <a href={detail.downloads.junit} download>
                  <Download className="h-3.5 w-3.5" />
                  <span>{t("run.download.junit")}</span>
                </a>
              </Button>
            )}
            {detail.downloads.sarif && (
              <Button variant="outline" size="sm" asChild className="gap-1.5 text-xs">
                <a href={detail.downloads.sarif} download>
                  <Download className="h-3.5 w-3.5" />
                  <span>{t("run.download.sarif")}</span>
                </a>
              </Button>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void handleDelete()}
              className="gap-1.5 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{active ? t("run.cancelAndDelete") : t("common.delete")}</span>
            </Button>
          </div>
        </CardHeader>
      </Card>

      {active && (
        <Card
          aria-live="polite"
          className="border-sky-200 bg-sky-50/60 dark:border-sky-800/60 dark:bg-sky-950/30"
        >
          <CardContent className="p-4">
            <p className="flex items-center gap-2 text-sm font-medium text-sky-900 dark:text-sky-200">
              <Loader2 className="h-4 w-4 animate-spin text-sky-600 dark:text-sky-400" />
              <span>{t(`run.live.${run.status}`)}</span>
            </p>
            {progress.length > 0 && (
              <ol className="mt-3 max-h-44 space-y-1 overflow-auto rounded-lg border border-sky-200/80 bg-background/80 p-3 font-mono text-[11px] text-muted-foreground dark:border-sky-800/40">
                {progress.map((line, i) => (
                  <li key={`${line.at}-${i}`}>{line.message}</li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      )}

      {!active && (
        <Tabs
          value={resolvedTabId}
          onValueChange={(nextTab) =>
            navigate({ panel: "runs", runId: run.id, tab: nextTab })
          }
          className="w-full"
        >
          <div className="overflow-x-auto pb-1">
            <TabsList aria-label={t("run.tabsLabel")} className="h-auto flex-wrap justify-start gap-1">
              {tabs.map((d) => {
                const badge = d.badge?.(detail);
                return (
                  <TabsTrigger key={d.id} value={d.id} className="gap-1.5 text-xs sm:text-sm">
                    <span>{t(d.labelKey)}</span>
                    {badge !== undefined && (
                      <span className="rounded-full bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground">
                        {badge}
                      </span>
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </div>

          {tabs.map((d) => (
            <TabsContent key={d.id} value={d.id} className="mt-4">
              {d.id === resolvedTabId
                ? d.render({
                    detail,
                    refresh: () => void load(),
                    navigate,
                    focusIssueId: d.id === "issues" ? focusIssueId : undefined,
                  })
                : null}
            </TabsContent>
          ))}
        </Tabs>
      )}
    </div>
  );
}

function BackLink({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useI18n();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={() => navigate({ panel: "runs" })}
      className="-ml-2 self-start gap-1.5 text-xs text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      <span>{t("run.back")}</span>
    </Button>
  );
}
