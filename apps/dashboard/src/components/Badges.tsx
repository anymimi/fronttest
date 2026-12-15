import { useI18n } from "../i18n";
import { cn } from "@/lib/utils";
import { SEVERITIES, type RunStatus, type Severity, type SeverityCounts } from "../types";

export const STATUS_STYLES: Record<RunStatus, string> = {
  queued: "border-border bg-secondary text-secondary-foreground",
  running:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300",
  passed:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300",
  failed:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300",
  error:
    "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/60 dark:bg-orange-950/50 dark:text-orange-300",
  cancelled: "border-border bg-muted text-muted-foreground",
};

export const STATUS_DOT_STYLES: Record<RunStatus, string> = {
  queued: "bg-muted-foreground/60",
  running: "bg-sky-500 animate-pulse",
  passed: "bg-emerald-500",
  failed: "bg-rose-500",
  error: "bg-orange-500",
  cancelled: "bg-muted-foreground/40",
};

export const SEVERITY_STYLES: Record<Severity, string> = {
  critical:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300",
  serious:
    "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/60 dark:bg-orange-950/50 dark:text-orange-300",
  moderate:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/50 dark:text-amber-300",
  minor:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300",
};

export function StatusDot({
  status,
  className,
}: {
  status: RunStatus;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-block h-2 w-2 shrink-0 rounded-full", STATUS_DOT_STYLES[status], className)}
      aria-hidden="true"
    />
  );
}

export function StatusBadge({
  status,
  showTestId = true,
  className,
}: {
  status: RunStatus;
  showTestId?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <span
      data-testid={showTestId ? "run-status" : undefined}
      data-status={status}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        STATUS_STYLES[status],
        className,
      )}
    >
      <StatusDot status={status} className="h-1.5 w-1.5" />
      {t(`status.${status}`)}
    </span>
  );
}

export function SeverityBadge({
  severity,
  className,
}: {
  severity: Severity;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        SEVERITY_STYLES[severity],
        className,
      )}
    >
      {t(`severity.${severity}`)}
    </span>
  );
}

export function SeverityCountsInline({ counts }: { counts: SeverityCounts }) {
  const { t } = useI18n();
  const total = SEVERITIES.reduce((sum, s) => sum + counts[s], 0);
  if (total === 0) {
    return (
      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-300">
        {t("issues.none")}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {SEVERITIES.filter((s) => counts[s] > 0).map((s) => (
        <span
          key={s}
          title={t(`severity.${s}`)}
          className={cn(
            "rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium",
            SEVERITY_STYLES[s],
          )}
        >
          {t(`severity.short.${s}`)} {counts[s]}
        </span>
      ))}
    </span>
  );
}
