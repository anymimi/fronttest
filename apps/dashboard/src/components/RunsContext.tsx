import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "../api";
import { isTerminalStatus, type RunDetailResponse, type RunListItem } from "../types";

export interface RunsContextValue {
  runs: RunListItem[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  deleteRun: (id: string) => Promise<void>;
  clearAllRuns: () => Promise<number>;
  activeDetail: RunDetailResponse | null;
  setActiveDetail: (detail: RunDetailResponse | null) => void;
}

const RunsContext = createContext<RunsContextValue | null>(null);

export function RunsProvider({ children }: { children: ReactNode }) {
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeDetail, setActiveDetail] = useState<RunDetailResponse | null>(null);

  const refresh = useCallback(async () => {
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
    void refresh();
  }, [refresh]);

  const hasActive = runs.some((r) => !isTerminalStatus(r.status));
  useEffect(() => {
    if (!hasActive) return undefined;
    const timer = setInterval(() => void refresh(), 2000);
    return () => clearInterval(timer);
  }, [hasActive, refresh]);

  const deleteRun = useCallback(
    async (id: string) => {
      try {
        await api.deleteRun(id);
        setRuns((prev) => prev.filter((r) => r.id !== id));
        setActiveDetail((prev) => (prev?.run.id === id ? null : prev));
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      await refresh();
    },
    [refresh],
  );

  const clearAllRuns = useCallback(async () => {
    const res = await api.cleanRuns({ all: true });
    setRuns([]);
    setActiveDetail(null);
    setError(null);
    await refresh();
    return res.removed;
  }, [refresh]);

  const value = useMemo<RunsContextValue>(
    () => ({
      runs,
      loading,
      error,
      refresh,
      deleteRun,
      clearAllRuns,
      activeDetail,
      setActiveDetail,
    }),
    [runs, loading, error, refresh, deleteRun, clearAllRuns, activeDetail],
  );

  return <RunsContext.Provider value={value}>{children}</RunsContext.Provider>;
}

export function useRuns(): RunsContextValue {
  const ctx = useContext(RunsContext);
  if (!ctx) throw new Error("useRuns must be used inside <RunsProvider>");
  return ctx;
}
