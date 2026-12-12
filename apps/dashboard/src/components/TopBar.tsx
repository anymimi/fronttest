import { FormEvent, useEffect, useState } from "react";
import type { OverviewResponse } from "../types";

interface TopBarProps {
  overview: OverviewResponse | null;
  projectDirInput: string;
  loading: boolean;
  onApplyProjectDir: (dir: string) => void;
  onRefresh: () => void;
}

export function TopBar({
  overview,
  projectDirInput,
  loading,
  onApplyProjectDir,
  onRefresh,
}: TopBarProps) {
  const [draftDir, setDraftDir] = useState(projectDirInput);

  useEffect(() => {
    setDraftDir(projectDirInput);
  }, [projectDirInput]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onApplyProjectDir(draftDir.trim());
  };

  const git = overview?.git;
  const links = overview?.previewLinks ?? {
    webUrl: "http://127.0.0.1:4173",
    storybookUrl: "http://127.0.0.1:6006",
    playwrightReportUrl: "http://127.0.0.1:9323",
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto max-w-7xl space-y-3 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Row 1: Title, Git status, Quick Preview Links */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 font-mono text-sm font-bold text-sky-300 ring-1 ring-sky-500/40"
                aria-hidden="true"
              >
                FT
              </span>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-50 sm:text-lg">
                  Front Test 測試與驗收中控台
                </h1>
                {overview && (
                  <p className="text-xs text-slate-400">
                    專案：{overview.projectName}
                  </p>
                )}
              </div>
            </div>

            {git && git.isRepo && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-xs text-sky-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" aria-hidden="true" />
                  {git.branch}
                </span>
                <span className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-xs text-slate-300">
                  {git.commitShort}
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                    git.clean
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : "border-amber-500/40 bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {git.clean ? "Clean" : `變更 ${git.changedFilesCount} 檔`}
                </span>
              </div>
            )}
          </div>

          {/* Preview links & refresh */}
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={links.webUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/60 hover:bg-slate-800 hover:text-sky-200"
            >
              產品前端 (:4173)
              <span aria-hidden="true" className="text-slate-400">
                ↗
              </span>
            </a>
            <a
              href={links.storybookUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/60 hover:bg-slate-800 hover:text-sky-200"
            >
              Storybook (:6006)
              <span aria-hidden="true" className="text-slate-400">
                ↗
              </span>
            </a>
            <a
              href={links.playwrightReportUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-sky-500/60 hover:bg-slate-800 hover:text-sky-200"
            >
              Playwright 報告 (:9323)
              <span aria-hidden="true" className="text-slate-400">
                ↗
              </span>
            </a>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? "讀取中..." : "重新整理"}
            </button>
          </div>
        </div>

        {/* Row 2: Cross-project switcher */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label
            htmlFor="project-dir-input"
            className="shrink-0 text-xs font-medium text-slate-400"
          >
            目標專案路徑
          </label>
          <div className="flex flex-1 gap-2">
            <input
              id="project-dir-input"
              type="text"
              value={draftDir}
              onChange={(e) => setDraftDir(e.target.value)}
              placeholder="輸入本機專案絕對路徑（留空則使用預設專案）"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading}
              className="shrink-0 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              套用切換
            </button>
          </div>
          {overview && (
            <span className="shrink-0 text-[11px] text-slate-500">
              更新於 {new Date(overview.generatedAt).toLocaleTimeString("zh-Hant-TW")}
            </span>
          )}
        </form>
      </div>
    </header>
  );
}
