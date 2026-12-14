import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../i18n";
import type { RunDetailResponse, ScreenshotView } from "../types";

export function ScreenshotsTab({ detail }: { detail: RunDetailResponse }) {
  const { t, tOr } = useI18n();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // Group screenshots per page so desktop and mobile sit side by side.
  const byPage = useMemo(() => {
    const map = new Map<string, ScreenshotView[]>();
    for (const shot of detail.screenshots) {
      const key = shot.page ?? shot.label;
      const list = map.get(key) ?? [];
      list.push(shot);
      map.set(key, list);
    }
    return [...map.entries()];
  }, [detail.screenshots]);

  if (detail.screenshots.length === 0) {
    return <p className="py-8 text-center text-sm text-slate-400">{t("screenshots.empty")}</p>;
  }

  const order = { desktop: 0, mobile: 1, other: 2 } as const;

  return (
    <div className="flex flex-col gap-6">
      {byPage.map(([page, shots]) => (
        <section key={page} className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4">
          <h3 className="mb-3 break-all font-mono text-xs text-slate-300">{page}</h3>
          <div className="flex flex-wrap items-start gap-4">
            {[...shots]
              .sort((a, b) => order[a.viewport] - order[b.viewport])
              .map((shot) => {
                const index = detail.screenshots.indexOf(shot);
                return (
                  <figure key={shot.url} className={shot.viewport === "mobile" ? "w-40" : "min-w-0 flex-1"}>
                    <button
                      type="button"
                      onClick={() => setOpenIndex(index)}
                      className="block w-full overflow-hidden rounded-lg border border-slate-700 hover:border-sky-500/60"
                      aria-label={t("screenshots.open", { label: shot.label })}
                    >
                      <img src={shot.url} alt={shot.label} loading="lazy" className="w-full" />
                    </button>
                    <figcaption className="mt-1 text-[11px] text-slate-400">
                      {tOr(`viewport.${shot.viewport}`, shot.viewport)}
                    </figcaption>
                  </figure>
                );
              })}
          </div>
        </section>
      ))}

      {openIndex !== null && detail.screenshots[openIndex] && (
        <Lightbox
          shots={detail.screenshots}
          index={openIndex}
          onIndex={setOpenIndex}
          onClose={() => setOpenIndex(null)}
        />
      )}
    </div>
  );
}

function Lightbox({
  shots,
  index,
  onIndex,
  onClose,
}: {
  shots: ScreenshotView[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const shot = shots[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex((index + 1) % shots.length);
      if (e.key === "ArrowLeft") onIndex((index - 1 + shots.length) % shots.length);
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, [index, shots.length, onIndex, onClose]);

  if (!shot) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={shot.label}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-4"
      onClick={onClose}
    >
      <div className="flex w-full max-w-6xl items-center justify-between gap-2 text-xs text-slate-300">
        <span className="truncate font-mono">{shot.label}</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-slate-700 px-3 py-1 font-semibold hover:border-sky-500/60"
        >
          {t("common.close")}
        </button>
      </div>
      <img
        src={shot.url}
        alt={shot.label}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] max-w-full rounded-lg border border-slate-700 object-contain"
      />
      {shots.length > 1 && (
        <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onIndex((index - 1 + shots.length) % shots.length)}
            className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:border-sky-500/60"
          >
            ← {t("common.previous")}
          </button>
          <span className="px-2 py-1 font-mono text-xs text-slate-400">
            {index + 1} / {shots.length}
          </span>
          <button
            type="button"
            onClick={() => onIndex((index + 1) % shots.length)}
            className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:border-sky-500/60"
          >
            {t("common.next")} →
          </button>
        </div>
      )}
    </div>
  );
}
