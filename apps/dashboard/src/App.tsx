import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiContractTab } from "./components/ApiContractTab";
import { OverviewRunTab } from "./components/OverviewRunTab";
import { QuickTestTab } from "./components/QuickTestTab";
import { SignoffTab } from "./components/SignoffTab";
import { TopBar } from "./components/TopBar";
import { VisualAcceptanceTab } from "./components/VisualAcceptanceTab";
import type { OverviewResponse } from "./types";

type TabId = "quick" | "overview" | "visual" | "signoff" | "openapi";

function countOpenApiEndpoints(openapi: Record<string, unknown> | null): number {
  if (!openapi) return 0;
  const paths = openapi["paths"];
  if (typeof paths !== "object" || paths === null || Array.isArray(paths)) return 0;
  const methods = new Set(["get", "post", "put", "patch", "delete", "options", "head"]);
  let count = 0;
  for (const item of Object.values(paths as Record<string, unknown>)) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) continue;
    for (const key of Object.keys(item as Record<string, unknown>)) {
      if (methods.has(key.toLowerCase())) count += 1;
    }
  }
  return count;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("quick");
  const [projectDir, setProjectDir] = useState<string>("");
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = useCallback(async (targetDir: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = targetDir ? `?projectDir=${encodeURIComponent(targetDir)}` : "";
      const res = await fetch(`/api/overview${qs}`);
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(errBody.message ?? errBody.error ?? `讀取總覽失敗（HTTP ${res.status}）`);
      }
      const data = (await res.json()) as OverviewResponse;
      setOverview(data);
      setProjectDir(data.projectDir);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOverview("");
  }, [fetchOverview]);

  const handleApplyProjectDir = (nextDir: string) => {
    setProjectDir(nextDir);
    void fetchOverview(nextDir);
  };

  const handleRefresh = () => {
    void fetchOverview(projectDir);
  };

  const endpointCount = useMemo(
    () => countOpenApiEndpoints(overview?.openapi ?? null),
    [overview?.openapi],
  );

  const tabs: ReadonlyArray<{ id: TabId; label: string; badge?: string }> = [
    { id: "quick", label: "立即測試（Quick Test）" },
    { id: "overview", label: "總覽與一鍵執行" },
    {
      id: "visual",
      label: "視覺驗收",
      badge: overview ? String(overview.media.length) : undefined,
    },
    {
      id: "signoff",
      label: "選用簽核（可跳過）",
      badge: overview ? String(overview.docs.length) : undefined,
    },
    {
      id: "openapi",
      label: "API 契約",
      badge: overview && endpointCount > 0 ? String(endpointCount) : undefined,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopBar
        overview={overview}
        projectDirInput={projectDir}
        loading={loading}
        onApplyProjectDir={handleApplyProjectDir}
        onRefresh={handleRefresh}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* Error Banner */}
        {error && (
          <div
            role="alert"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={handleRefresh}
              className="rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 py-1 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              重試
            </button>
          </div>
        )}

        {/* Primary Tabs */}
        <nav
          aria-label="中控台分頁導覽"
          className="mb-6 flex flex-wrap gap-2 border-b border-slate-800 pb-3"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/50"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] ${
                      active
                        ? "bg-sky-500/30 text-sky-100"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Tab Content */}
        {activeTab === "quick" ? (
          <QuickTestTab
            projectDir={projectDir}
            onRefreshOverview={handleRefresh}
          />
        ) : !overview && loading ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-12 text-center text-sm text-slate-400">
            正在載入專案測試與驗收資料...
          </div>
        ) : overview ? (
          <>
            {activeTab === "overview" && (
              <OverviewRunTab overview={overview} onRefreshOverview={handleRefresh} />
            )}
            {activeTab === "visual" && <VisualAcceptanceTab media={overview.media} />}
            {activeTab === "signoff" && (
              <SignoffTab
                projectDir={overview.projectDir}
                docs={overview.docs}
                defaultChecklist={overview.defaultChecklist}
              />
            )}
            {activeTab === "openapi" && <ApiContractTab openapi={overview.openapi} />}
          </>
        ) : null}
      </main>
    </div>
  );
}
