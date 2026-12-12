import { useEffect, useMemo, useState } from "react";
import type { MediaArtifact } from "../types";

interface VisualAcceptanceTabProps {
  media: MediaArtifact[];
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function VisualAcceptanceTab({ media }: VisualAcceptanceTabProps) {
  const [lightboxItem, setLightboxItem] = useState<MediaArtifact | null>(null);

  const screenshots = useMemo(
    () => media.filter((item) => item.kind === "screenshot"),
    [media],
  );
  const videos = useMemo(() => media.filter((item) => item.kind === "video"), [media]);

  const desktopShots = useMemo(
    () => screenshots.filter((s) => s.viewport === "desktop"),
    [screenshots],
  );
  const mobileShots = useMemo(
    () => screenshots.filter((s) => s.viewport === "mobile"),
    [screenshots],
  );
  const otherShots = useMemo(
    () => screenshots.filter((s) => s.viewport === "other"),
    [screenshots],
  );

  // Close lightbox with Escape
  useEffect(() => {
    if (!lightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxItem(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxItem]);

  return (
    <div className="space-y-8">
      {/* Side-by-side Desktop vs Mobile Screenshot Viewer */}
      <section aria-label="桌機與手機並排截圖對比" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              桌機 (1280×800) vs 手機 (390×844) 並排截圖檢視器
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              點擊任意截圖可放大檢視細節（共 {screenshots.length} 張 PNG）。
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-sky-300">
              桌機：{desktopShots.length}
            </span>
            <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-violet-300">
              手機：{mobileShots.length}
            </span>
            {otherShots.length > 0 && (
              <span className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-slate-300">
                其他：{otherShots.length}
              </span>
            )}
          </div>
        </div>

        {screenshots.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-10 text-center">
            <p className="text-sm font-medium text-slate-200">尚未偵測到 E2E 截圖產物（.png）</p>
            <p className="mt-1.5 text-xs text-slate-400">
              請先於「總覽與一鍵執行」分頁執行 Playwright E2E，截圖將自動掃描顯示於此。
            </p>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {/* Desktop Column */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="text-sm font-semibold text-sky-300">桌機版（1280 × 800）</h3>
                <span className="font-mono text-xs text-slate-400">{desktopShots.length} 張</span>
              </div>
              {desktopShots.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">無桌機截圖</p>
              ) : (
                <div className="space-y-4">
                  {desktopShots.map((shot) => (
                    <figure
                      key={shot.id}
                      className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxItem(shot)}
                        className="group relative block w-full text-left focus:outline-none focus:ring-2 focus:ring-sky-500"
                      >
                        <img
                          src={shot.url}
                          alt={shot.name}
                          loading="lazy"
                          className="max-h-80 w-full object-contain bg-slate-950 transition group-hover:opacity-90"
                        />
                        <span className="absolute right-2 top-2 rounded bg-slate-950/80 px-2 py-0.5 text-[11px] font-medium text-slate-200 opacity-0 transition group-hover:opacity-100">
                          點擊放大
                        </span>
                      </button>
                      <figcaption className="flex items-center justify-between gap-2 border-t border-slate-800 px-3 py-2 text-xs">
                        <span className="truncate font-mono text-slate-200" title={shot.relativePath}>
                          {shot.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatBytes(shot.sizeBytes)}
                        </span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>

            {/* Mobile Column */}
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
                <h3 className="text-sm font-semibold text-violet-300">手機版（390 × 844）</h3>
                <span className="font-mono text-xs text-slate-400">{mobileShots.length} 張</span>
              </div>
              {mobileShots.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">無手機截圖</p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {mobileShots.map((shot) => (
                    <figure
                      key={shot.id}
                      className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxItem(shot)}
                        className="group relative block w-full text-left focus:outline-none focus:ring-2 focus:ring-violet-500"
                      >
                        <img
                          src={shot.url}
                          alt={shot.name}
                          loading="lazy"
                          className="mx-auto max-h-96 w-full object-contain bg-slate-950 transition group-hover:opacity-90"
                        />
                        <span className="absolute right-2 top-2 rounded bg-slate-950/80 px-2 py-0.5 text-[11px] font-medium text-slate-200 opacity-0 transition group-hover:opacity-100">
                          點擊放大
                        </span>
                      </button>
                      <figcaption className="flex items-center justify-between gap-2 border-t border-slate-800 px-3 py-2 text-xs">
                        <span className="truncate font-mono text-slate-200" title={shot.relativePath}>
                          {shot.name}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          {formatBytes(shot.sizeBytes)}
                        </span>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Other screenshots (if any) */}
        {otherShots.length > 0 && (
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h3 className="text-sm font-semibold text-slate-200">其他截圖</h3>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {otherShots.map((shot) => (
                <figure
                  key={shot.id}
                  className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950"
                >
                  <button
                    type="button"
                    onClick={() => setLightboxItem(shot)}
                    className="block w-full focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <img
                      src={shot.url}
                      alt={shot.name}
                      loading="lazy"
                      className="max-h-60 w-full object-contain"
                    />
                  </button>
                  <figcaption className="flex items-center justify-between gap-2 border-t border-slate-800 px-3 py-2 text-xs">
                    <span className="truncate font-mono text-slate-200">{shot.name}</span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400">
                      {formatBytes(shot.sizeBytes)}
                    </span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* E2E Video Player Section */}
      <section aria-label="E2E 流程錄影播放器" className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">E2E 流程錄影播放器（.webm）</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            直接於中控台播放 Playwright 端對端測試錄影（共 {videos.length} 部）。
          </p>
        </div>

        {videos.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-8 text-center text-sm text-slate-400">
            目前無 `.webm` 錄影檔。
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {videos.map((video) => (
              <div
                key={video.id}
                className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/80"
              >
                <div className="bg-black">
                  <video
                    controls
                    preload="metadata"
                    src={video.url}
                    className="max-h-96 w-full"
                  >
                    您的瀏覽器不支援 WebM 影片播放。
                  </video>
                </div>
                <div className="flex items-center justify-between gap-3 border-t border-slate-800 px-4 py-3 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-mono font-semibold text-slate-100">{video.name}</p>
                    <p className="truncate font-mono text-[11px] text-slate-400">
                      {video.relativePath}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-mono text-[11px] text-slate-400">
                      {formatBytes(video.sizeBytes)}
                    </span>
                    <a
                      href={video.url}
                      download={video.name}
                      className="rounded border border-slate-700 px-2 py-1 text-[11px] font-medium text-sky-300 hover:border-sky-500/60 hover:bg-slate-800"
                    >
                      下載
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`放大檢視 ${lightboxItem.name}`}
          onClick={() => setLightboxItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-mono text-sm font-semibold text-slate-100">
                  {lightboxItem.name}
                </p>
                <p className="truncate font-mono text-xs text-slate-400">
                  {lightboxItem.relativePath} · {formatBytes(lightboxItem.sizeBytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                關閉 (ESC)
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-950 p-4 text-center">
              <img
                src={lightboxItem.url}
                alt={lightboxItem.name}
                className="mx-auto max-h-[78vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
