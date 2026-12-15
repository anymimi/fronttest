import { ArrowUp, FolderGit2, Globe, Loader2, X } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { GLOBAL_SCOPE_KEY } from "@/context/AssistantContext";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AssistantBudget, AssistantStatus, RunListItem } from "@/types";

export interface AssistantComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  sending: boolean;
  status: AssistantStatus | null;
  budget: AssistantBudget | null;
  activeRunId: string | null;
  runs: RunListItem[];
  onSelectRun: (runId: string | null) => void;
  onOpenConfig: () => void;
  compact?: boolean;
}

function formatRunShortLabel(run: RunListItem): string {
  const raw = run.target.replace(/^https?:\/\//, "").replace(/\/$/, "");
  if (raw.length <= 24) return raw;
  return `${raw.slice(0, 21)}...`;
}

export function AssistantComposer({
  value,
  onChange,
  onSubmit,
  disabled,
  sending,
  status,
  budget,
  activeRunId,
  runs,
  onSelectRun,
  onOpenConfig,
  compact = false,
}: AssistantComposerProps) {
  const { t } = useI18n();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 180);
    el.style.height = `${nextHeight}px`;
  }, [value]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const isImeComposing = e.nativeEvent.isComposing || e.keyCode === 229;
    if (e.key === "Enter" && !e.shiftKey && !isImeComposing) {
      e.preventDefault();
      if (!disabled && !sending && value.trim() !== "") {
        onSubmit();
      }
    }
  };

  const activeRun = activeRunId ? runs.find((r) => r.id === activeRunId) : undefined;
  const activeRunDisplay = activeRun
    ? formatRunShortLabel(activeRun)
    : activeRunId
      ? activeRunId.slice(0, 12)
      : t("assistant.context.global");

  const maxTokens = budget?.maxSessionTokens ?? status?.limits.maxSessionTokens ?? 0;
  const usedTokens = budget?.sessionTokens ?? 0;
  const maxTools = budget?.maxToolCalls ?? status?.limits.maxToolCalls ?? 0;
  const usedTools = budget?.used ?? 0;
  const showBudget = Boolean(budget || maxTokens > 0);
  const percent = maxTokens > 0 ? Math.min(100, Math.round((usedTokens / maxTokens) * 100)) : 0;

  const canSend = !disabled && !sending && value.trim() !== "";
  const isConnected = Boolean(status?.enabled);
  const modelLabel = isConnected
    ? `${status?.provider ?? ""}${status?.model ? ` / ${status.model}` : ""}`
    : t("assistant.composer.configureModel");

  return (
    <div className="w-full space-y-1.5">
      <div className="rounded-2xl border border-border bg-card shadow-sm transition-all focus-within:border-primary/45 focus-within:ring-2 focus-within:ring-ring/20">
        <Textarea
          ref={textareaRef}
          rows={1}
          data-testid="assistant-chat-input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled || sending}
          placeholder={
            isConnected
              ? t("assistant.chat.placeholder")
              : t("assistant.chat.disabledPlaceholder")
          }
          className="min-h-[44px] max-h-[180px] resize-none border-0 bg-transparent px-4 pt-3 pb-2 text-sm leading-relaxed shadow-none focus-visible:ring-0"
        />

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <div className="inline-flex max-w-full items-center rounded-full border border-border bg-secondary/70 transition-colors hover:bg-secondary">
              <Select
                value={activeRunId ?? GLOBAL_SCOPE_KEY}
                onValueChange={(next) =>
                  onSelectRun(next === GLOBAL_SCOPE_KEY ? null : next)
                }
              >
                <SelectTrigger
                  aria-label={t("assistant.context.selectRun")}
                  className={cn(
                    "h-7 gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-[11px] font-medium text-secondary-foreground shadow-none focus:ring-0",
                    compact ? "max-w-[140px]" : "max-w-[200px]",
                  )}
                >
                  {activeRunId ? (
                    <FolderGit2 className="h-3 w-3 shrink-0 text-primary" />
                  ) : (
                    <Globe className="h-3 w-3 shrink-0 text-muted-foreground" />
                  )}
                  <SelectValue>{activeRunDisplay}</SelectValue>
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectItem value={GLOBAL_SCOPE_KEY}>
                    {t("assistant.context.global")}
                  </SelectItem>
                  {runs.map((run) => (
                    <SelectItem key={run.id} value={run.id}>
                      {formatRunShortLabel(run)}
                    </SelectItem>
                  ))}
                  {activeRunId && !activeRun && (
                    <SelectItem value={activeRunId}>{activeRunId}</SelectItem>
                  )}
                </SelectContent>
              </Select>
              {activeRunId && (
                <button
                  type="button"
                  onClick={() => onSelectRun(null)}
                  aria-label={t("assistant.context.clearRun")}
                  title={t("assistant.context.clearRun")}
                  className="mr-1 rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenConfig}
              className="inline-flex h-7 max-w-[190px] items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span
                className={cn(
                  "h-2 w-2 shrink-0 rounded-full",
                  isConnected ? "bg-emerald-500" : "bg-muted-foreground/45",
                )}
              />
              <span className="truncate font-mono">{modelLabel}</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {showBudget && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <div
                    data-testid="assistant-budget"
                    tabIndex={0}
                    className="flex cursor-default items-center gap-1.5 rounded-full px-1.5 py-1 text-[11px] text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <div className="h-1.5 w-14 overflow-hidden rounded-full bg-secondary">
                      <div
                        className={cn(
                          "h-full rounded-full transition-all duration-300",
                          percent >= 90
                            ? "bg-destructive"
                            : percent >= 70
                              ? "bg-amber-500"
                              : "bg-primary",
                        )}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    {!compact && (
                      <span className="font-mono text-[10px] tabular-nums">
                        {t("assistant.composer.budgetShort", { percent })}
                      </span>
                    )}
                  </div>
                </TooltipTrigger>
                <TooltipContent side="top" className="space-y-1 text-xs">
                  <p className="font-medium text-foreground">
                    {t("assistant.composer.budgetTooltip")}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {t("assistant.budget.tokens", { used: usedTokens, max: maxTokens })}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    {t("assistant.budget.tools", { used: usedTools, max: maxTools })}
                  </p>
                </TooltipContent>
              </Tooltip>
            )}

            <Button
              type="button"
              size="icon"
              disabled={!canSend}
              onClick={onSubmit}
              aria-label={sending ? t("assistant.chat.sending") : t("assistant.chat.send")}
              className="h-8 w-8 rounded-xl"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {!compact && (
        <p className="text-center text-[11px] text-muted-foreground">
          {t("assistant.composer.hint")}
        </p>
      )}
    </div>
  );
}
