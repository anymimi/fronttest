import { useI18n } from "../i18n";
import { SEVERITIES, type RunStatus, type Severity, type SeverityCounts } from "../types";

const STATUS_STYLES: Record<RunStatus, string> = {
  queued: "bg-slate-700/40 text-slate-200 ring-slate-500/40",
  running: "bg-sky-500/15 text-sky-200 ring-sky-500/40",
  passed: "bg-emerald-500/15 text-emerald-200 ring-emerald-500/40",
  failed: "bg-rose-500/15 text-rose-200 ring-rose-500/40",
  error: "bg-orange-500/15 text-orange-200 ring-orange-500/40",
  cancelled: "bg-slate-700/40 text-slate-400 ring-slate-600/40",
};

export const SEVERITY_STYLES: Record<Severity, string> = {
  critical: "bg-rose-500/15 text-rose-200 ring-rose-500/40",
  serious: "bg-orange-500/15 text-orange-200 ring-orange-500/40",
  moderate: "bg-amber-500/15 text-amber-200 ring-amber-500/40",
  minor: "bg-sky-500/15 text-sky-200 ring-sky-500/40",
};

export function StatusBadge({ status }: { status: RunStatus }) {
  const { t } = useI18n();
  return (
    <span
      data-testid="run-status"
      data-status={status}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLES[status]}`}
    >
      {status === "running" && (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-300" aria-hidden="true" />
      )}
      {t(`status.${status}`)}
    </span>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const { t } = useI18n();
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ring-1 ${SEVERITY_STYLES[severity]}`}
    >
      {t(`severity.${severity}`)}
    </span>
  );
}

export function SeverityCountsInline({ counts }: { counts: SeverityCounts }) {
  const { t } = useI18n();
  const total = SEVERITIES.reduce((sum, s) => sum + counts[s], 0);
  if (total === 0) {
    return <span className="text-xs text-emerald-300">{t("issues.none")}</span>;
  }
  return (
    <span className="inline-flex flex-wrap gap-1">
      {SEVERITIES.filter((s) => counts[s] > 0).map((s) => (
        <span
          key={s}
          title={t(`severity.${s}`)}
          className={`rounded px-1.5 py-0.5 font-mono text-[11px] ring-1 ${SEVERITY_STYLES[s]}`}
        >
          {t(`severity.short.${s}`)} {counts[s]}
        </span>
      ))}
    </span>
  );
}
