import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { Route } from "../panels/registry";
import { isTerminalStatus, type RunListItem } from "../types";
import { RunHistory } from "./RunHistory";
import { StartRunForm } from "./StartRunForm";

export function HomePanel({ navigate }: { navigate: (r: Route) => void }) {
  const { t } = useI18n();
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.listRuns();
      setRuns(data.runs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Refresh periodically while any run is still active.
  const hasActive = runs.some((r) => !isTerminalStatus(r.status));
  useEffect(() => {
    if (!hasActive) return undefined;
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [hasActive, load]);

  const handleDelete = async (id: string) => {
    try {
      await api.deleteRun(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    void load();
  };

  const handleClearAll = async () => {
    try {
      await api.cleanRuns({ all: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    void load();
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="text-center">
        <h1 className="text-2xl font-bold text-slate-100 sm:text-3xl">{t("home.title")}</h1>
        <p className="mx-auto mt-2 max-w-2xl text-sm text-slate-400">{t("home.subtitle")}</p>
      </section>

      <StartRunForm navigate={navigate} onStarted={() => void load()} />

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      <RunHistory
        runs={runs}
        loading={loading}
        navigate={navigate}
        onDelete={(id) => void handleDelete(id)}
        onClearAll={() => void handleClearAll()}
      />

      <p className="text-center text-[11px] text-slate-500">{t("home.reportOnly")}</p>
    </div>
  );
}
