import {
  AlertCircle,
  Check,
  ChevronRight,
  Copy,
  Loader2,
  Maximize2,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/api";
import { AssistantComposer } from "@/components/assistant/AssistantComposer";
import { AssistantConfigDialog } from "@/components/assistant/AssistantConfigDialog";
import { AssistantWelcome } from "@/components/assistant/AssistantWelcome";
import { SafeMarkdown } from "@/components/assistant/SafeMarkdown";
import { ToolCallStrip } from "@/components/assistant/ToolCallStrip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAssistant, type ChatEntry } from "@/context/AssistantContext";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { RunListItem } from "@/types";

export interface AssistantChatProps {
  variant?: "page" | "drawer";
  runId?: string;
  runs?: RunListItem[];
  knownIssueIds?: string[];
  onSelectIssue?: (issueId: string) => void;
  onExpandPage?: () => void;
  onCloseDrawer?: () => void;
  className?: string;
}

function CopyReplyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={t("assistant.markdown.copyReply")}
      title={t("assistant.markdown.copyReply")}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors",
        copied
          ? "text-emerald-700 dark:text-emerald-400"
          : "text-muted-foreground opacity-70 hover:bg-accent hover:text-accent-foreground hover:opacity-100",
      )}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      <span>{copied ? t("common.copied") : t("common.copy")}</span>
    </button>
  );
}

function MessageRow({
  entry,
  knownIssueIds,
  onSelectIssue,
}: {
  entry: ChatEntry;
  knownIssueIds?: string[];
  onSelectIssue?: (issueId: string) => void;
}) {
  const { t } = useI18n();

  if (entry.role === "user") {
    return (
      <li className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-sm leading-relaxed text-secondary-foreground whitespace-pre-wrap break-words shadow-sm">
          {entry.content}
        </div>
      </li>
    );
  }

  return (
    <li className="group flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <span className="text-xs font-semibold text-foreground">
            {t("assistant.role.assistant")}
          </span>
        </div>
        <CopyReplyButton text={entry.content} />
      </div>

      {entry.toolCalls && entry.toolCalls.length > 0 && (
        <ToolCallStrip toolCalls={entry.toolCalls} className="pl-8" />
      )}

      <div className="pl-8">
        <SafeMarkdown
          content={entry.content}
          knownIssueIds={knownIssueIds}
          onSelectIssue={onSelectIssue}
        />

        {entry.usage && (
          <p className="mt-2 font-mono text-[11px] text-muted-foreground">
            {t("assistant.usage.line", {
              tokens: entry.usage.totalTokens,
              calls: entry.usage.llmCalls,
            })}
            {entry.usage.estimated ? ` (${t("assistant.usage.estimated")})` : ""}
          </p>
        )}
      </div>
    </li>
  );
}

export function AssistantChat({
  variant = "page",
  runId,
  runs,
  knownIssueIds,
  onSelectIssue,
  onExpandPage,
  onCloseDrawer,
  className,
}: AssistantChatProps) {
  const { t } = useI18n();
  const {
    status,
    loadingStatus,
    statusError,
    configDialogOpen,
    setConfigDialogOpen,
    activeRunId,
    setActiveRunId,
    getScope,
    sendMessage,
    clearConversation,
  } = useAssistant();

  const [input, setInput] = useState("");
  const [fetchedRuns, setFetchedRuns] = useState<RunListItem[]>([]);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const lastPropRunIdRef = useRef<string | undefined>(undefined);

  // Sync route runId into activeRunId whenever the prop changes.
  useEffect(() => {
    if (runId !== lastPropRunIdRef.current) {
      lastPropRunIdRef.current = runId;
      if (runId !== undefined) {
        setActiveRunId(runId || null);
      }
    }
  }, [runId, setActiveRunId]);

  // Load runs list automatically when parent does not provide one.
  useEffect(() => {
    if (runs !== undefined) return;
    let cancelled = false;
    api
      .listRuns()
      .then((res) => {
        if (!cancelled) setFetchedRuns(res.runs);
      })
      .catch(() => {
        // Non-fatal: selector still displays active run or global scope.
      });
    return () => {
      cancelled = true;
    };
  }, [runs]);

  const effectiveRuns = runs ?? fetchedRuns;
  const effectiveRunId = activeRunId;
  const scope = getScope(effectiveRunId);
  const isDrawer = variant === "drawer";

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [scope.entries.length, scope.sending]);

  const handleSend = useCallback(
    (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text || scope.sending || !status?.enabled) return;
      if (overrideText === undefined) {
        setInput("");
      }
      void sendMessage(text, { runId: effectiveRunId });
    },
    [effectiveRunId, input, scope.sending, sendMessage, status?.enabled],
  );

  const handleReset = useCallback(() => {
    clearConversation(effectiveRunId);
    setInput("");
  }, [clearConversation, effectiveRunId]);

  return (
    <div
      data-testid="assistant-panel"
      className={cn(
        "flex h-full min-h-0 flex-col bg-background text-foreground",
        className,
      )}
    >
      <header
        className={cn(
          "shrink-0 border-b border-border/80 bg-background/95 backdrop-blur-sm",
          isDrawer ? "px-4 py-2.5" : "px-4 py-3 sm:px-6",
        )}
      >
        <div
          className={cn(
            "mx-auto flex items-center justify-between gap-2",
            !isDrawer && "max-w-3xl",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <h2 className="truncate text-sm font-semibold text-foreground">
              {isDrawer ? t("assistant.drawer.title") : t("assistant.title")}
            </h2>
            <Badge
              variant="outline"
              className="hidden gap-1 rounded-full border-border bg-secondary/60 px-2 py-0 text-[10px] font-medium text-muted-foreground sm:inline-flex"
            >
              <ShieldCheck className="h-3 w-3 text-primary" />
              {t("assistant.welcome.readOnlyBadge")}
            </Badge>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {scope.entries.length > 0 && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size={isDrawer ? "icon" : "sm"}
                    onClick={handleReset}
                    aria-label={t("assistant.chat.reset")}
                    className={cn(isDrawer ? "h-8 w-8" : "h-8 gap-1.5 text-xs")}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {!isDrawer && <span>{t("assistant.chat.reset")}</span>}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("assistant.chat.reset")}</TooltipContent>
              </Tooltip>
            )}

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size={isDrawer ? "icon" : "sm"}
                  onClick={() => setConfigDialogOpen(true)}
                  aria-label={t("assistant.config.show")}
                  className={cn(isDrawer ? "h-8 w-8" : "h-8 gap-1.5 text-xs")}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {!isDrawer && <span>{t("assistant.config.show")}</span>}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("assistant.config.show")}</TooltipContent>
            </Tooltip>

            {isDrawer && onExpandPage && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={onExpandPage}
                    aria-label={t("assistant.drawer.expand")}
                    className="h-8 w-8"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("assistant.drawer.expand")}</TooltipContent>
              </Tooltip>
            )}

            {isDrawer && onCloseDrawer && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={onCloseDrawer}
                    aria-label={t("assistant.drawer.collapse")}
                    className="h-8 w-8"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("assistant.drawer.collapse")}</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            "mx-auto flex w-full flex-col gap-5",
            isDrawer ? "px-4 py-4" : "max-w-3xl px-4 py-6 sm:px-6",
          )}
        >
          {loadingStatus ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span>{t("common.loading")}</span>
            </div>
          ) : scope.entries.length === 0 ? (
            <AssistantWelcome
              status={status}
              compact={isDrawer}
              onSendPrompt={(prompt) => handleSend(prompt)}
              onOpenConfig={() => setConfigDialogOpen(true)}
            />
          ) : (
            <ul className="flex flex-col gap-6">
              {scope.entries.map((entry) => (
                <MessageRow
                  key={entry.id}
                  entry={entry}
                  knownIssueIds={knownIssueIds}
                  onSelectIssue={onSelectIssue}
                />
              ))}
            </ul>
          )}

          {scope.sending && (
            <div className="flex items-center gap-2.5 pl-1 text-xs text-muted-foreground">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-primary">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              </span>
              <span>{t("assistant.chat.sending")}</span>
            </div>
          )}

          {statusError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{statusError}</span>
            </div>
          )}

          {scope.error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{scope.error}</span>
            </div>
          )}

          {scope.summary && (
            <details
              data-testid="assistant-summary"
              className="group rounded-xl border border-border bg-card/70 px-3.5 py-2.5 text-xs"
            >
              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground">
                <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" />
                <span>{t("assistant.summary.title")}</span>
              </summary>
              <pre className="mt-2.5 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                {JSON.stringify(scope.summary, null, 2)}
              </pre>
            </details>
          )}

          <div ref={scrollEndRef} />
        </div>
      </div>

      <div
        className={cn(
          "shrink-0 bg-gradient-to-t from-background via-background/95 to-transparent pt-2",
          isDrawer ? "px-3 pb-3" : "px-4 pb-4 sm:px-6",
        )}
      >
        <div className={cn("mx-auto w-full", !isDrawer && "max-w-3xl")}>
          <AssistantComposer
            value={input}
            onChange={setInput}
            onSubmit={() => handleSend()}
            disabled={!status?.enabled}
            sending={scope.sending}
            status={status}
            budget={scope.budget}
            activeRunId={effectiveRunId}
            runs={effectiveRuns}
            onSelectRun={setActiveRunId}
            onOpenConfig={() => setConfigDialogOpen(true)}
            compact={isDrawer}
          />
        </div>
      </div>

      <AssistantConfigDialog open={configDialogOpen} onOpenChange={setConfigDialogOpen} />
    </div>
  );
}
