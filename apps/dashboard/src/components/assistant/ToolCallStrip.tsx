import { CheckCircle2, ChevronDown, Wrench, XCircle } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AssistantToolCall } from "@/types";

export interface ToolCallStripProps {
  toolCalls: AssistantToolCall[];
  className?: string;
}

function formatCompactArgs(args: Record<string, unknown>): string {
  const entries = Object.entries(args);
  if (entries.length === 0) return "{}";
  try {
    const serialized = JSON.stringify(args);
    return serialized.length > 110 ? `${serialized.slice(0, 107)}...` : serialized;
  } catch {
    return "{}";
  }
}

export function ToolCallStrip({ toolCalls, className }: ToolCallStripProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);

  if (toolCalls.length === 0) return null;

  const totalDuration = toolCalls.reduce((sum, tc) => sum + (tc.durationMs ?? 0), 0);
  const hasDuration = toolCalls.some((tc) => tc.durationMs !== undefined);
  const failedCount = toolCalls.filter((tc) => !tc.ok).length;

  return (
    <div className={cn("w-full", className)}>
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="inline-flex max-w-full items-center gap-2 rounded-full border border-border bg-muted/50 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        <Wrench className="h-3.5 w-3.5 shrink-0 text-primary/80" />
        <span className="truncate font-medium">
          {t("assistant.toolCalls.title", { count: toolCalls.length })}
        </span>
        {hasDuration && (
          <span className="shrink-0 font-mono text-[11px] opacity-80">
            · {t("assistant.toolCalls.duration", { ms: totalDuration })}
          </span>
        )}
        {failedCount > 0 && (
          <span className="shrink-0 rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
            {failedCount} {t("assistant.toolCalls.failed")}
          </span>
        )}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-150",
            expanded && "rotate-180",
          )}
        />
      </button>

      {expanded && (
        <div className="mt-2 rounded-xl border border-border bg-muted/35 p-2.5">
          <ul className="space-y-1.5">
            {toolCalls.map((tc) => {
              const compactArgs = formatCompactArgs(tc.args);
              return (
                <li
                  key={tc.id}
                  className="rounded-lg bg-card/80 px-2.5 py-1.5 text-xs border border-border/60"
                >
                  <div className="flex items-center gap-2">
                    {tc.ok ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                    )}
                    <span className="shrink-0 font-mono font-semibold text-foreground">
                      {tc.name}
                    </span>
                    <span
                      title={compactArgs}
                      className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground"
                    >
                      {compactArgs}
                    </span>
                    {tc.durationMs !== undefined && (
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {t("assistant.toolCalls.duration", { ms: tc.durationMs })}
                      </span>
                    )}
                  </div>
                  {tc.error && (
                    <p className="mt-1 pl-5 font-mono text-[11px] text-destructive">{tc.error}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
