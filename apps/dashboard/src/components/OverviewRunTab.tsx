import { useEffect, useRef, useState } from "react";
import type {
  AllowedScript,
  CoveragePackageSummary,
  OverviewResponse,
  RunEvent,
  RunStartResponse,
} from "../types";

interface OverviewRunTabProps {
  overview: OverviewResponse;
  onRefreshOverview: () => void;
}

interface LogLine {
  id: number;
  type: RunEvent["type"];
  text: string;
  timestamp: string;
}

interface ScriptRunRecord {
  status: "passed" | "failed";
  durationMs: number;
  finishedAt: string;
}

const QUICK_RUN_BUTTONS: ReadonlyArray<{
  script: AllowedScript;
  label: string;
  primary?: boolean;
}> = [
  { script: "verify", label: "全量驗證 pnpm verify", primary: true },
  { script: "check:integrity", label: "防作弊" },
  { script: "test:unit", label: "單元測試" },
  { script: "test:db", label: "DB RLS" },
  { script: "test:ui", label: "Storybook UI" },
  { script: "test:e2e", label: "Playwright E2E" },
  { script: "test:coverage", label: "覆蓋率" },
];

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(1)} s`;
  const mins = Math.floor(secs / 60);
  const rem = (secs % 60).toFixed(0);
  return `${mins}m ${rem}s`;
}

function CoverageBar({
  label,
  pct,
}: {
  label: string;
  pct: number;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const pass = pct >= 70;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className={`font-mono font-semibold ${pass ? "text-emerald-300" : "text-rose-300"}`}>
          {pct.toFixed(1)}%
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
        <div
          className={`h-full rounded-full transition-all ${pass ? "bg-emerald-500" : "bg-rose-500"}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function CoveragePackageCard({ pkg }: { pkg: CoveragePackageSummary }) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-mono text-xs font-semibold text-slate-200">{pkg.packageName}</span>
        <span
          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
            pkg.meetsThreshold
              ? "bg-emerald-500/15 text-emerald-300"
              : "bg-rose-500/15 text-rose-300"
          }`}
        >
          {pkg.meetsThreshold ? "≥ 70% 達標" : "未達 70%"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        <CoverageBar label="Lines" pct={pkg.lines.pct} />
        <CoverageBar label="Stmts" pct={pkg.statements.pct} />
        <CoverageBar label="Funcs" pct={pkg.functions.pct} />
        <CoverageBar label="Branches" pct={pkg.branches.pct} />
      </div>
    </div>
  );
}

export function OverviewRunTab({ overview, onRefreshOverview }: OverviewRunTabProps) {
  const [runState, setRunState] = useState<"idle" | "running" | "passed" | "failed">("idle");
  const [activeScript, setActiveScript] = useState<AllowedScript | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [runError, setRunError] = useState<string | null>(null);
  const [scriptHistory, setScriptHistory] = useState<Partial<Record<AllowedScript, ScriptRunRecord>>>(
    {},
  );
  const [showE2ESpecs, setShowE2ESpecs] = useState(false);

  const eventSourceRef = useRef<EventSource | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const lineIdRef = useRef(0);
  const startTimeRef = useRef<number>(0);

  // Auto-scroll terminal log
  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  // Live timer while running
  useEffect(() => {
    if (runState !== "running") return;
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startTimeRef.current);
    }, 100);
    return () => window.clearInterval(timer);
  }, [runState]);

  // Cleanup SSE on unmount
  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const appendLog = (type: RunEvent["type"], text: string, timestamp: string) => {
    lineIdRef.current += 1;
    const id = lineIdRef.current;
    setLogs((prev) => [...prev, { id, type, text, timestamp }]);
  };

  const handleRunScript = async (script: AllowedScript) => {
    if (runState === "running") return;

    eventSourceRef.current?.close();
    setRunError(null);
    setActiveScript(script);
    setRunState("running");
    setElapsedMs(0);
    startTimeRef.current = Date.now();
    setLogs([
      {
        id: ++lineIdRef.current,
        type: "start",
        text: `▶ 準備執行 pnpm run ${script}（專案：${overview.projectDir}）...`,
        timestamp: new Date().toISOString(),
      },
    ]);

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, projectDir: overview.projectDir }),
      });

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(errBody.message ?? errBody.error ?? `啟動失敗（HTTP ${res.status}）`);
      }

      const data = (await res.json()) as RunStartResponse;
      const es = new EventSource(`/api/run/${encodeURIComponent(data.runId)}/stream`);
      eventSourceRef.current = es;

      const handleEvent = (ev: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(ev.data) as RunEvent;
          if (parsed.data) {
            appendLog(parsed.type, parsed.data, parsed.timestamp);
          }

          if (parsed.type === "exit") {
            es.close();
            eventSourceRef.current = null;
            const finalMs = parsed.durationMs ?? Date.now() - startTimeRef.current;
            setElapsedMs(finalMs);
            const ok = parsed.exitCode === 0;
            setRunState(ok ? "passed" : "failed");
            setScriptHistory((prev) => ({
              ...prev,
              [script]: {
                status: ok ? "passed" : "failed",
                durationMs: finalMs,
                finishedAt: parsed.timestamp,
              },
            }));
            onRefreshOverview();
          } else if (parsed.type === "error") {
            es.close();
            eventSourceRef.current = null;
            setElapsedMs(Date.now() - startTimeRef.current);
            setRunState("failed");
            setRunError(parsed.data || "執行過程發生錯誤");
          }
        } catch {
          appendLog("stdout", ev.data, new Date().toISOString());
        }
      };

      es.addEventListener("start", handleEvent);
      es.addEventListener("stdout", handleEvent);
      es.addEventListener("stderr", handleEvent);
      es.addEventListener("exit", handleEvent);
      es.addEventListener("error", (ev) => {
        if (ev instanceof MessageEvent && typeof ev.data === "string") {
          handleEvent(ev);
          return;
        }
        // Native EventSource disconnect error
        if (es.readyState === EventSource.CLOSED) return;
        es.close();
        eventSourceRef.current = null;
        setRunState((prev) => (prev === "running" ? "failed" : prev));
        appendLog("error", "SSE 連線中斷", new Date().toISOString());
      });
      es.onmessage = handleEvent;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setRunError(msg);
      setRunState("failed");
      appendLog("error", `✖ ${msg}`, new Date().toISOString());
    }
  };

  const allCoveragePassed =
    overview.coverage.length > 0 && overview.coverage.every((c) => c.meetsThreshold);
  const dbRecord = scriptHistory["test:db"] ?? scriptHistory["verify"];
  const uiRecord = scriptHistory["test:ui"] ?? scriptHistory["verify"];
  const e2ePassed = overview.e2e.available && overview.e2e.failed === 0 && overview.e2e.total > 0;

  return (
    <div className="space-y-6">
      {/* Five Defense Lines Grid */}
      <section aria-label="五道防線狀態">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            五道防線狀態總覽
          </h2>
          <span className="text-xs text-slate-400">覆蓋率門檻：70%（V8）</span>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {/* 1. 防作弊 Integrity */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">1. 防作弊 Integrity</h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    !overview.integrity.available
                      ? "bg-slate-800 text-slate-400"
                      : overview.integrity.passed
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {!overview.integrity.available
                    ? "未設定"
                    : overview.integrity.passed
                      ? "通過"
                      : "違規"}
                </span>
              </div>
              <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-400">
                {overview.integrity.summary || "尚無防作弊檢查摘要"}
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-500">
              <span>check:integrity</span>
              <button
                type="button"
                disabled={runState === "running"}
                onClick={() => void handleRunScript("check:integrity")}
                className="font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40"
              >
                立即檢查 →
              </button>
            </div>
          </div>

          {/* 2. Unit + 覆蓋率 */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/80 p-4 md:col-span-2 xl:col-span-2">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">2. Unit + V8 覆蓋率</h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    overview.coverage.length === 0
                      ? "bg-slate-800 text-slate-400"
                      : allCoveragePassed
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {overview.coverage.length === 0
                    ? "尚無報告"
                    : allCoveragePassed
                      ? `${overview.coverage.length} 套件全達標`
                      : "部分未達 70%"}
                </span>
              </div>

              {overview.coverage.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">
                  尚未偵測到 coverage-summary.json，請點擊下方「覆蓋率」執行 V8 掃描。
                </p>
              ) : (
                <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                  {overview.coverage.map((pkg) => (
                    <CoveragePackageCard key={pkg.packageName} pkg={pkg} />
                  ))}
                </div>
              )}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-500">
              <span>Vitest + @vitest/coverage-v8</span>
              <button
                type="button"
                disabled={runState === "running"}
                onClick={() => void handleRunScript("test:coverage")}
                className="font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40"
              >
                重跑覆蓋率 →
              </button>
            </div>
          </div>

          {/* 3. DB RLS */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">3. DB RLS</h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    !dbRecord
                      ? "bg-slate-800 text-slate-300"
                      : dbRecord.status === "passed"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {!dbRecord ? "待執行" : dbRecord.status === "passed" ? "通過" : "失敗"}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                PostgreSQL 行級安全隔離（Row-Level Security）多租戶權限驗證。
              </p>
              {dbRecord && (
                <p className="mt-2 font-mono text-[11px] text-slate-300">
                  本次耗時：{formatDuration(dbRecord.durationMs)}
                </p>
              )}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-500">
              <span>test:db</span>
              <button
                type="button"
                disabled={runState === "running"}
                onClick={() => void handleRunScript("test:db")}
                className="font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40"
              >
                執行 DB RLS →
              </button>
            </div>
          </div>

          {/* 4. Storybook UI & A11y */}
          <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/80 p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">4. Storybook UI &amp; A11y</h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    !uiRecord
                      ? "bg-slate-800 text-slate-300"
                      : uiRecord.status === "passed"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/15 text-rose-300"
                  }`}
                >
                  {!uiRecord ? "待執行" : uiRecord.status === "passed" ? "通過" : "失敗"}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                元件互動測試與 axe-core WCAG 無障礙合規檢查。
              </p>
              {uiRecord && (
                <p className="mt-2 font-mono text-[11px] text-slate-300">
                  本次耗時：{formatDuration(uiRecord.durationMs)}
                </p>
              )}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-500">
              <span>test:ui</span>
              <button
                type="button"
                disabled={runState === "running"}
                onClick={() => void handleRunScript("test:ui")}
                className="font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40"
              >
                執行 UI 測試 →
              </button>
            </div>
          </div>
        </div>

        {/* 5. Playwright E2E full-width summary card */}
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-sm font-semibold text-slate-100">5. Playwright E2E 端對端驗證</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  !overview.e2e.available
                    ? "bg-slate-800 text-slate-400"
                    : e2ePassed
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-rose-500/15 text-rose-300"
                }`}
              >
                {!overview.e2e.available
                  ? "尚無 E2E 結果"
                  : e2ePassed
                    ? `通過 ${overview.e2e.passed} / ${overview.e2e.total}`
                    : `失敗 ${overview.e2e.failed} / ${overview.e2e.total}`}
              </span>
              {overview.e2e.available && (
                <span className="font-mono text-xs text-slate-400">
                  耗時 {formatDuration(overview.e2e.durationMs)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {overview.e2e.specs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowE2ESpecs((v) => !v)}
                  className="text-xs font-medium text-slate-300 hover:text-slate-100"
                >
                  {showE2ESpecs ? "收合 Spec 明細 ▲" : `檢視 ${overview.e2e.specs.length} 個 Spec ▼`}
                </button>
              )}
              <button
                type="button"
                disabled={runState === "running"}
                onClick={() => void handleRunScript("test:e2e")}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 disabled:opacity-40"
              >
                執行 E2E →
              </button>
            </div>
          </div>

          {showE2ESpecs && overview.e2e.specs.length > 0 && (
            <div className="mt-3 divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/60">
              {overview.e2e.specs.map((spec, idx) => (
                <div
                  key={`${spec.file}-${spec.title}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-block h-2 w-2 rounded-full ${
                        spec.ok ? "bg-emerald-400" : "bg-rose-400"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="font-medium text-slate-200">{spec.title}</span>
                    <span className="font-mono text-[11px] text-slate-500">{spec.file}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {formatDuration(spec.durationMs)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* One-Click Runner & Live Terminal */}
      <section
        aria-label="一鍵執行與即時終端日誌"
        className="rounded-xl border border-slate-800 bg-slate-900/80 p-5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">一鍵執行與即時終端日誌</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              透過白名單安全執行器串流 stdout / stderr，完成後自動重新整理總覽數據。
            </p>
          </div>

          {/* Status indicator + elapsed */}
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-950 px-3 py-1 text-xs">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  runState === "running"
                    ? "animate-pulse bg-sky-400"
                    : runState === "passed"
                      ? "bg-emerald-400"
                      : runState === "failed"
                        ? "bg-rose-400"
                        : "bg-slate-500"
                }`}
                aria-hidden="true"
              />
              <span className="font-medium text-slate-200">
                {runState === "running"
                  ? `執行中：${activeScript}`
                  : runState === "passed"
                    ? `通過：${activeScript}`
                    : runState === "failed"
                      ? `失敗：${activeScript}`
                      : "待命"}
              </span>
              {elapsedMs > 0 && (
                <span className="border-l border-slate-700 pl-2 font-mono text-slate-400">
                  {formatDuration(elapsedMs)}
                </span>
              )}
            </div>
            {logs.length > 0 && runState !== "running" && (
              <button
                type="button"
                onClick={() => {
                  setLogs([]);
                  setRunError(null);
                  setRunState("idle");
                  setElapsedMs(0);
                }}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-400 hover:border-slate-600 hover:text-slate-200"
              >
                清除日誌
              </button>
            )}
          </div>
        </div>

        {/* Script Buttons */}
        <div className="mt-4 flex flex-wrap gap-2">
          {QUICK_RUN_BUTTONS.map((btn) => {
            const allowed = overview.allowedScripts.includes(btn.script);
            const isActive = runState === "running" && activeScript === btn.script;
            return (
              <button
                key={btn.script}
                type="button"
                disabled={runState === "running" || !allowed}
                onClick={() => void handleRunScript(btn.script)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  btn.primary
                    ? "bg-sky-600 text-white hover:bg-sky-500"
                    : isActive
                      ? "border border-sky-400 bg-sky-500/20 text-sky-200"
                      : "border border-slate-700 bg-slate-800/80 text-slate-200 hover:border-slate-600 hover:bg-slate-800"
                }`}
              >
                {isActive ? `${btn.label} ...` : btn.label}
              </button>
            );
          })}
        </div>

        {runError && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            執行異常：{runError}
          </div>
        )}

        {/* Terminal Output */}
        <div
          ref={logContainerRef}
          className="mt-4 h-72 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs leading-relaxed"
          aria-live="polite"
        >
          {logs.length === 0 ? (
            <div className="flex h-full items-center justify-center text-slate-500">
              點擊上方任意驗證按鈕，即時串流終端機輸出...
            </div>
          ) : (
            <div className="space-y-0.5 whitespace-pre-wrap break-words">
              {logs.map((line) => (
                <div
                  key={line.id}
                  className={
                    line.type === "stderr"
                      ? "text-amber-300"
                      : line.type === "error"
                        ? "text-rose-400"
                        : line.type === "start"
                          ? "font-semibold text-sky-300"
                          : line.type === "exit"
                            ? "mt-1 font-semibold text-emerald-300"
                            : "text-slate-200"
                  }
                >
                  {line.text}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
