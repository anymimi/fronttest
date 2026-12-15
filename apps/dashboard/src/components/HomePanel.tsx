import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n";
import type { Route } from "@/panels/registry";
import { RunHistory } from "./RunHistory";
import { useRuns } from "./RunsContext";
import { StartRunForm } from "./StartRunForm";

export function HomePanel({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useI18n();
  const { runs, loading, error, refresh, deleteRun, clearAllRuns } = useRuns();

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-4 sm:py-8">
      <section className="flex flex-col items-center text-center">
        <Badge
          variant="secondary"
          className="mb-3 gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium text-muted-foreground"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-primary" />
          {t("home.badge")}
        </Badge>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {t("home.title")}
        </h1>
        <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-muted-foreground">
          {t("home.subtitle")}
        </p>
      </section>

      <StartRunForm navigate={navigate} onStarted={() => void refresh()} />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      <RunHistory
        runs={runs}
        loading={loading}
        navigate={navigate}
        onDelete={(id) => void deleteRun(id)}
        onClearAll={() => void clearAllRuns()}
      />

      <p className="text-center text-xs text-muted-foreground">{t("home.reportOnly")}</p>
    </div>
  );
}
