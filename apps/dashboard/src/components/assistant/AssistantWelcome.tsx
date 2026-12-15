import {
  Accessibility,
  AlertTriangle,
  GitCompare,
  ListChecks,
  Settings2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AssistantStatus } from "@/types";

export interface AssistantWelcomeProps {
  status: AssistantStatus | null;
  compact?: boolean;
  onSendPrompt: (prompt: string) => void;
  onOpenConfig: () => void;
}

export function AssistantWelcome({
  status,
  compact = false,
  onSendPrompt,
  onOpenConfig,
}: AssistantWelcomeProps) {
  const { t } = useI18n();
  const enabled = Boolean(status?.enabled);

  const suggestions = [
    {
      id: "critical",
      icon: AlertTriangle,
      title: t("assistant.prompt.critical.title"),
      desc: t("assistant.prompt.critical.desc"),
      prompt: t("assistant.prompt.critical.text"),
    },
    {
      id: "diff",
      icon: GitCompare,
      title: t("assistant.prompt.diff.title"),
      desc: t("assistant.prompt.diff.desc"),
      prompt: t("assistant.prompt.diff.text"),
    },
    {
      id: "fixPlan",
      icon: ListChecks,
      title: t("assistant.prompt.fixPlan.title"),
      desc: t("assistant.prompt.fixPlan.desc"),
      prompt: t("assistant.prompt.fixPlan.text"),
    },
    {
      id: "a11yConsole",
      icon: Accessibility,
      title: t("assistant.prompt.a11yConsole.title"),
      desc: t("assistant.prompt.a11yConsole.desc"),
      prompt: t("assistant.prompt.a11yConsole.text"),
    },
  ];

  return (
    <div
      className={cn(
        "mx-auto flex w-full flex-col items-center justify-center",
        compact ? "py-5" : "max-w-2xl py-10 sm:py-14",
      )}
    >
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary shadow-sm">
        <Sparkles className="h-5 w-5" />
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 text-center">
        <h2
          className={cn(
            "font-semibold tracking-tight text-foreground",
            compact ? "text-lg" : "text-2xl",
          )}
        >
          {t("assistant.welcome.title")}
        </h2>
        <Badge
          variant="outline"
          className="gap-1 rounded-full border-primary/25 bg-primary/5 px-2.5 py-0.5 text-[11px] font-medium text-primary"
        >
          <ShieldCheck className="h-3 w-3" />
          {t("assistant.welcome.readOnlyBadge")}
        </Badge>
      </div>

      <p
        className={cn(
          "mt-2 max-w-lg text-center text-muted-foreground",
          compact ? "text-xs leading-5" : "text-sm leading-6",
        )}
      >
        {t("assistant.description")}
      </p>

      {!enabled && (
        <Card className="mt-5 w-full border-primary/25 bg-card p-4 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-semibold text-foreground">
                {t("assistant.welcome.setupTitle")}
              </p>
              <p className="text-xs leading-5 text-muted-foreground">
                {t("assistant.welcome.setupDescription")}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={onOpenConfig}
              className="shrink-0 gap-1.5 self-start sm:self-center"
            >
              <Settings2 className="h-3.5 w-3.5" />
              {t("assistant.welcome.configureBtn")}
            </Button>
          </div>
        </Card>
      )}

      <div
        className={cn(
          "mt-6 grid w-full gap-2.5",
          compact ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1 sm:grid-cols-2 gap-3",
        )}
      >
        {suggestions.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              disabled={!enabled}
              onClick={() => onSendPrompt(item.prompt)}
              className={cn(
                "group text-left rounded-xl border border-border bg-card shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                compact ? "p-3" : "p-4",
                enabled
                  ? "cursor-pointer hover:-translate-y-0.5 hover:border-primary/45 hover:shadow-md"
                  : "cursor-not-allowed opacity-60",
              )}
            >
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary transition-colors group-hover:bg-primary/10">
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-foreground sm:text-sm">{item.title}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {item.desc}
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
