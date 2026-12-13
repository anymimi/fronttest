import { FormEvent, useEffect, useState } from "react";
import type {
  PlanProjectResponse,
  UrlAuditResponse,
  UrlAuditScreenshot,
} from "../types";

interface QuickTestTabProps {
  projectDir: string;
  onRefreshOverview: () => void;
}

type QuickMode = "url" | "project";

export function QuickTestTab({
  projectDir,
  onRefreshOverview,
}: QuickTestTabProps) {
  const [mode, setMode] = useState<QuickMode>("url");

  // URL audit state
  const [targetUrl, setTargetUrl] = useState("http://localhost:3000");
  const [maxPages, setMaxPages] = useState(3);
  const [auditing, setAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditResult, setAuditResult] = useState<UrlAuditResponse | null>(null);
  const [lightboxShot, setLightboxShot] = useState<UrlAuditScreenshot | null>(
    null,
  );

  // Project plan state
  const [scanDir, setScanDir] = useState(projectDir);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planResult, setPlanResult] = useState<PlanProjectResponse | null>(
    null,
  );
  const [copiedTarget, setCopiedTarget] = useState<"plan" | "spec" | null>(
    null,
  );

  useEffect(() => {
    setScanDir(projectDir);
  }, [projectDir]);

  useEffect(() => {
    if (!lightboxShot) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxShot(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxShot]);

  const handleAuditSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setAuditError("請輸入要測試的網址（需以 http:// 或 https:// 開頭）。");
      return;
    }

    setAuditing(true);
    setAuditError(null);
    try {
      const res = await fetch("/api/audit-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmed,
          maxPages,
          projectDir: projectDir || undefined,
        }),
      });

      const body = (await res.json().catch(() => ({}))) as Partial<
        UrlAuditResponse
      > & { error?: string; message?: string };

      if (!res.ok) {
        throw new Error(
          body.message ?? body.error ?? `網址自動測試失敗（HTTP ${res.status}）`,
        );
      }

      setAuditResult(body as UrlAuditResponse);
      onRefreshOverview();
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuditing(false);
    }
  };

  const handlePlanSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedDir = scanDir.trim();

    setPlanning(true);
    setPlanError(null);
    setCopiedTarget(null);
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectDir: trimmedDir || undefined,
        }),
      });

      const body = (await res.json().catch(() => ({}))) as Partial<
        PlanProjectResponse
      > & { error?: string; message?: string };

      if (!res.ok) {
        throw new Error(
          body.message ?? body.error ?? `自動掃描失敗（HTTP ${res.status}）`,
        );
      }

      setPlanResult(body as PlanProjectResponse);
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : String(err));
    } finally {
      setPlanning(false);
    }
  };

  const handleCopy = async (kind: "plan" | "spec", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(kind);
      window.setTimeout(() => setCopiedTarget(null), 2500);
    } catch {
      setPlanError("無法存取剪貼簿，請直接從下方預覽框複製內容。");
    }
  };

  const desktopShots =
    auditResult?.screenshots.filter((s) => s.viewport === "desktop") ?? [];
  const mobileShots =
    auditResult?.screenshots.filter((s) => s.viewport === "mobile") ?? [];
  const otherShots =
    auditResult?.screenshots.filter((s) => s.viewport === "other") ?? [];

  return (
    <div className="space-y-6">
      {/* Hero & Mode Selector */}
      <section className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950/40 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
              免設定・免人工寫驗收條件
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-50 sm:text-xl">
              立即測試（Quick Test）
            </h2>
            <p className="mt-1 text-xs text-slate-300 sm:text-sm">
              輸入任意網址或本機專案路徑，一鍵完成自動化健檢、雙端截圖與 Playwright 測試碼生成。
            </p>
          </div>

          <div
            role="tablist"
            aria-label="選擇測試模式"
            className="inline-flex shrink-0 rounded-xl border border-slate-700 bg-slate-950/80 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "url"}
              onClick={() => setMode("url")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                mode === "url"
                  ? "bg-sky-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              測網站模式（網址）
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "project"}
              onClick={() => setMode("project")}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                mode === "project"
                  ? "bg-sky-600 text-white shadow"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              測專案模式（路徑）
            </button>
          </div>
        </div>

        {/* Mode 1: URL Audit Form */}
        {mode === "url" && (
          <form
            onSubmit={(e) => void handleAuditSubmit(e)}
            className="mt-5 space-y-3"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="flex-1">
                <label
                  htmlFor="quick-audit-url"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  目標網址（支援 http:// 或 https://）
                </label>
                <input
                  id="quick-audit-url"
                  type="url"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  placeholder="http://localhost:3000"
                  required
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="w-full sm:w-32">
                <label
                  htmlFor="quick-audit-max-pages"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  最多掃描頁數
                </label>
                <select
                  id="quick-audit-max-pages"
                  value={maxPages}
                  onChange={(e) => setMaxPages(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  <option value={1}>1 頁</option>
                  <option value={3}>3 頁</option>
                  <option value={5}>5 頁</option>
                  <option value={10}>10 頁</option>
                </select>
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={auditing}
                  className="w-full rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  {auditing ? "自動測試中..." : "一鍵自動測試網址"}
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              自動驗證：HTTP &lt; 400、零 JS 未捕獲錯誤、零 Console 錯誤、零 HTTP 5xx、零破圖、桌機（1280×800）與手機（390×844）無橫向溢出、WCAG A11y 與雙端截圖。
            </p>
          </form>
        )}

        {/* Mode 2: Project Plan Form */}
        {mode === "project" && (
          <form
            onSubmit={(e) => void handlePlanSubmit(e)}
            className="mt-5 space-y-3"
          >
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <div className="flex-1">
                <label
                  htmlFor="quick-plan-dir"
                  className="mb-1 block text-xs font-medium text-slate-300"
                >
                  本機專案路徑（留空則掃描目前專案）
                </label>
                <input
                  id="quick-plan-dir"
                  type="text"
                  value={scanDir}
                  onChange={(e) => setScanDir(e.target.value)}
                  placeholder="例如：./your-app 或本機專案路徑"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={planning}
                  className="w-full rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  {planning ? "掃描生成中..." : "自動掃描並生成測試用例"}
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              0 Token 靜態掃描：自動偵測框架、路由、表單、按鈕、data-testid 與 API，產出 front-test.plan.md 與 front-test.generated.spec.ts。
            </p>
          </form>
        )}
      </section>

      {/* URL Audit Output */}
      {mode === "url" && (
        <div className="space-y-6">
          {auditError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
            >
              {auditError}
            </div>
          )}

          {auditing && (
            <div className="rounded-xl border border-sky-500/30 bg-slate-900/80 p-8 text-center">
              <p className="text-sm font-semibold text-sky-200">
                正在啟動無頭瀏覽器對 {targetUrl} 執行自動化健檢與雙端截圖...
              </p>
              <p className="mt-1.5 text-xs text-slate-400">
                最多掃描 {maxPages} 頁，通常於數秒內完成。
              </p>
            </div>
          )}

          {auditResult && !auditing && (
            <>
              {/* Overall Summary Banner */}
              <section
                aria-label="網址健檢總覽"
                className={`rounded-xl border p-5 ${
                  auditResult.ok
                    ? "border-emerald-500/40 bg-emerald-500/10"
                    : "border-rose-500/40 bg-rose-500/10"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          auditResult.ok
                            ? "bg-emerald-500/25 text-emerald-200"
                            : "bg-rose-500/25 text-rose-200"
                        }`}
                      >
                        {auditResult.ok ? "PASS 全數通過" : "FAIL 發現異常"}
                      </span>
                      <span className="font-mono text-xs text-slate-300">
                        {auditResult.url}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-300">
                      共檢查 {auditResult.summary.totalPages} 頁（通過{" "}
                      {auditResult.summary.passedPages} / 失敗{" "}
                      {auditResult.summary.failedPages}），耗時{" "}
                      {(auditResult.durationMs / 1000).toFixed(2)}s
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                  {[
                    {
                      label: "JS 錯誤",
                      value: auditResult.summary.pageErrors,
                    },
                    {
                      label: "Console 錯誤",
                      value: auditResult.summary.consoleErrors,
                    },
                    {
                      label: "HTTP 5xx",
                      value: auditResult.summary.serverErrors,
                    },
                    {
                      label: "破圖",
                      value: auditResult.summary.brokenImages,
                    },
                    {
                      label: "桌機溢出頁",
                      value: auditResult.summary.desktopOverflowPages,
                    },
                    {
                      label: "手機溢出頁",
                      value: auditResult.summary.mobileOverflowPages,
                    },
                    {
                      label: "A11y 違規",
                      value: auditResult.summary.a11yViolations,
                    },
                  ].map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2"
                    >
                      <p className="text-[11px] text-slate-400">
                        {metric.label}
                      </p>
                      <p
                        className={`mt-0.5 font-mono text-lg font-bold ${
                          metric.value === 0
                            ? "text-emerald-300"
                            : "text-rose-300"
                        }`}
                      >
                        {metric.value}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Desktop vs Mobile Side-by-Side Screenshots */}
              {auditResult.screenshots.length > 0 && (
                <section
                  aria-label="桌機與手機並排截圖"
                  className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-100">
                      桌機（1280×800）vs 手機（390×844）並排截圖
                    </h3>
                    <span className="font-mono text-xs text-slate-400">
                      點擊圖片可放大檢視
                    </span>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                      <p className="text-xs font-semibold text-sky-300">
                        桌機版（1280 × 800）
                      </p>
                      {desktopShots.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">
                          無桌機截圖
                        </p>
                      ) : (
                        desktopShots.map((shot) => (
                          <button
                            key={shot.relativePath}
                            type="button"
                            onClick={() => setLightboxShot(shot)}
                            className="block w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950 text-left hover:border-sky-500/60"
                          >
                            <img
                              src={shot.url}
                              alt={shot.label}
                              className="max-h-72 w-full object-contain"
                            />
                            <div className="border-t border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                              {shot.label}
                            </div>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                      <p className="text-xs font-semibold text-violet-300">
                        手機版（390 × 844）
                      </p>
                      {mobileShots.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">
                          無手機截圖
                        </p>
                      ) : (
                        mobileShots.map((shot) => (
                          <button
                            key={shot.relativePath}
                            type="button"
                            onClick={() => setLightboxShot(shot)}
                            className="block w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950 text-left hover:border-violet-500/60"
                          >
                            <img
                              src={shot.url}
                              alt={shot.label}
                              className="max-h-72 w-full object-contain"
                            />
                            <div className="border-t border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                              {shot.label}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>

                  {otherShots.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {otherShots.map((shot) => (
                        <button
                          key={shot.relativePath}
                          type="button"
                          onClick={() => setLightboxShot(shot)}
                          className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950 text-left"
                        >
                          <img
                            src={shot.url}
                            alt={shot.label}
                            className="max-h-60 w-full object-contain"
                          />
                          <div className="border-t border-slate-800 px-3 py-1.5 font-mono text-[11px] text-slate-300">
                            {shot.label}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Per-page Health Check Details */}
              <section
                aria-label="逐頁健檢結果"
                className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-5"
              >
                <h3 className="text-sm font-semibold text-slate-100">
                  逐頁健檢明細（{auditResult.pages.length} 頁）
                </h3>

                <div className="space-y-3">
                  {auditResult.pages.map((page) => (
                    <div
                      key={page.url}
                      className={`rounded-xl border p-4 ${
                        page.ok
                          ? "border-slate-800 bg-slate-950/60"
                          : "border-rose-500/40 bg-rose-950/20"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
                              page.ok
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {page.ok ? "PASS" : "FAIL"}
                          </span>
                          <span className="font-mono text-xs text-slate-200">
                            {page.url}
                          </span>
                        </div>
                        <span className="font-mono text-xs text-slate-400">
                          HTTP {page.status ?? "N/A"}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            page.pageErrors.length === 0
                              ? "border-slate-800 text-slate-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          JS 錯誤：{page.pageErrors.length}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            page.consoleErrors.length === 0
                              ? "border-slate-800 text-slate-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          Console 錯誤：{page.consoleErrors.length}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            page.serverErrors.length === 0
                              ? "border-slate-800 text-slate-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          HTTP 5xx：{page.serverErrors.length}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            page.brokenImages.length === 0
                              ? "border-slate-800 text-slate-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          破圖：{page.brokenImages.length}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            !page.desktopHasOverflow
                              ? "border-slate-800 text-slate-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          桌機溢出：{page.desktopHasOverflow ? `+${page.desktopOverflowPx}px` : "無"}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            !page.mobileHasOverflow
                              ? "border-slate-800 text-slate-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          手機溢出：{page.mobileHasOverflow ? `+${page.mobileOverflowPx}px` : "無"}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            page.a11yViolations.length === 0
                              ? "border-slate-800 text-slate-400"
                              : "border-amber-500/40 bg-amber-500/10 text-amber-200"
                          }`}
                        >
                          A11y：{page.a11yChecked ? `${page.a11yViolations.length} 項違規` : "未啟用"}
                        </span>
                      </div>

                      {/* Error Details if any */}
                      {(page.pageErrors.length > 0 ||
                        page.consoleErrors.length > 0 ||
                        page.serverErrors.length > 0 ||
                        page.brokenImages.length > 0 ||
                        page.a11yViolations.length > 0) && (
                        <div className="mt-3 space-y-2 rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs">
                          {page.pageErrors.map((err, i) => (
                            <p key={`pe-${i}`} className="font-mono text-rose-300">
                              [pageerror] {err}
                            </p>
                          ))}
                          {page.consoleErrors.map((err, i) => (
                            <p key={`ce-${i}`} className="font-mono text-rose-300">
                              [console.error] {err}
                            </p>
                          ))}
                          {page.serverErrors.map((err, i) => (
                            <p key={`se-${i}`} className="font-mono text-rose-300">
                              [5xx] {err}
                            </p>
                          ))}
                          {page.brokenImages.map((src, i) => (
                            <p key={`img-${i}`} className="font-mono text-amber-300">
                              [破圖] {src}
                            </p>
                          ))}
                          {page.a11yViolations.map((v, i) => (
                            <p key={`a11y-${i}`} className="font-mono text-amber-300">
                              [A11y:{v.impact}] {v.id} — {v.description} ({v.nodesCount} nodes)
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* Project Plan Output */}
      {mode === "project" && (
        <div className="space-y-6">
          {planError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
            >
              {planError}
            </div>
          )}

          {planResult && (
            <>
              {/* Detected Metrics */}
              <section
                aria-label="專案靜態掃描摘要"
                className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
              >
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <p className="text-xs text-slate-400">偵測框架</p>
                  <p className="mt-1 text-base font-bold text-sky-300">
                    {planResult.framework}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                    套件管理：{planResult.packageManager}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <p className="text-xs text-slate-400">路由數量</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-100">
                    {planResult.routeCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <p className="text-xs text-slate-400">表單 / 按鈕</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-100">
                    {planResult.formsCount} / {planResult.buttonsCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <p className="text-xs text-slate-400">互動元素 / testid</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-100">
                    {planResult.interactiveCount}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                    data-testid：{planResult.testIds.length}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <p className="text-xs text-slate-400">API 端點數</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-emerald-300">
                    {planResult.apiCount}
                  </p>
                </div>
              </section>

              {/* Detected Routes & APIs */}
              <section className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <h3 className="text-xs font-semibold text-slate-200">
                    偵測到的路由（{planResult.routes.length}）
                  </h3>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {planResult.routes.map((route) => (
                      <span
                        key={route}
                        className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-xs text-sky-200"
                      >
                        {route}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-4">
                  <h3 className="text-xs font-semibold text-slate-200">
                    偵測到的 API 端點（{planResult.apiEndpoints.length}）
                  </h3>
                  {planResult.apiEndpoints.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      未靜態偵測到 /api/... 端點呼叫。
                    </p>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {planResult.apiEndpoints.map((ep) => (
                        <span
                          key={ep}
                          className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-xs text-emerald-200"
                        >
                          {ep}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Generated Acceptance Plan & Playwright Spec */}
              <section className="grid gap-5 lg:grid-cols-2">
                {/* front-test.plan.md */}
                <div className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/80">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 p-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        自動生成驗收條件（front-test.plan.md）
                      </h3>
                      {planResult.planFilePath && (
                        <p className="mt-0.5 break-all font-mono text-[11px] text-slate-400">
                          {planResult.planFilePath}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy("plan", planResult.planMarkdown)
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-500/60 hover:text-sky-200"
                    >
                      {copiedTarget === "plan" ? "✓ 已複製" : "複製驗收條件"}
                    </button>
                  </div>
                  <pre className="max-h-[460px] flex-1 overflow-auto whitespace-pre-wrap p-4 font-mono text-xs leading-relaxed text-slate-200">
                    {planResult.planMarkdown}
                  </pre>
                </div>

                {/* front-test.generated.spec.ts */}
                <div className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/80">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 p-4">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        Playwright 測試碼（front-test.generated.spec.ts）
                      </h3>
                      {planResult.specFilePath && (
                        <p className="mt-0.5 break-all font-mono text-[11px] text-slate-400">
                          {planResult.specFilePath}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy("spec", planResult.generatedSpec)
                      }
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      {copiedTarget === "spec"
                        ? "✓ 已複製測試碼"
                        : "一鍵複製 Playwright 測試碼"}
                    </button>
                  </div>
                  <pre className="max-h-[460px] flex-1 overflow-auto whitespace-pre p-4 font-mono text-xs leading-relaxed text-slate-200">
                    {planResult.generatedSpec}
                  </pre>
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxShot && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxShot.label}
          onClick={() => setLightboxShot(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-5xl overflow-auto rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
          >
            <div className="mb-2 flex items-center justify-between gap-4">
              <span className="font-mono text-xs text-slate-200">
                {lightboxShot.label}
              </span>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
              >
                關閉 (Esc)
              </button>
            </div>
            <img
              src={lightboxShot.url}
              alt={lightboxShot.label}
              className="max-h-[80vh] w-auto rounded border border-slate-800"
            />
          </div>
        </div>
      )}
    </div>
  );
}
