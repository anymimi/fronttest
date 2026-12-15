import { ChevronLeft, ChevronRight, Image as ImageIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/i18n";
import type { RunDetailResponse, ScreenshotView } from "@/types";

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

  const shots = detail.screenshots;
  const activeShot = openIndex !== null ? shots[openIndex] ?? null : null;

  useEffect(() => {
    if (openIndex === null || shots.length <= 1) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        setOpenIndex((prev) => (prev === null ? null : (prev + 1) % shots.length));
      } else if (e.key === "ArrowLeft") {
        setOpenIndex((prev) => (prev === null ? null : (prev - 1 + shots.length) % shots.length));
      }
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, [openIndex, shots.length]);

  if (shots.length === 0) {
    return (
      <Card className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
        <ImageIcon className="h-5 w-5 opacity-60" />
        <p>{t("screenshots.empty")}</p>
      </Card>
    );
  }

  const order = { desktop: 0, mobile: 1, other: 2 } as const;

  return (
    <div className="flex flex-col gap-5">
      {byPage.map(([page, pageShots]) => (
        <Card key={page}>
          <CardHeader className="pb-3">
            <CardTitle className="break-all font-mono text-xs font-medium text-muted-foreground">
              {page}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-start gap-4">
              {[...pageShots]
                .sort((a, b) => order[a.viewport] - order[b.viewport])
                .map((shot) => {
                  const index = shots.indexOf(shot);
                  return (
                    <figure
                      key={shot.url}
                      className={shot.viewport === "mobile" ? "w-44 shrink-0" : "min-w-0 flex-1"}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenIndex(index)}
                        className="group block w-full overflow-hidden rounded-lg border border-border bg-muted/40 transition-all hover:border-primary/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                        aria-label={t("screenshots.open", { label: shot.label })}
                      >
                        <img
                          src={shot.url}
                          alt={shot.label}
                          loading="lazy"
                          className="w-full transition-transform duration-200 group-hover:scale-[1.01]"
                        />
                      </button>
                      <figcaption className="mt-1.5 flex items-center gap-2">
                        <Badge variant="secondary" className="text-[11px] font-normal">
                          {tOr(`viewport.${shot.viewport}`, shot.viewport)}
                        </Badge>
                      </figcaption>
                    </figure>
                  );
                })}
            </div>
          </CardContent>
        </Card>
      ))}

      <Dialog open={activeShot !== null} onOpenChange={(open) => !open && setOpenIndex(null)}>
        <DialogContent
          closeLabel={t("common.close")}
          className="max-w-5xl gap-4 p-4 sm:p-6"
        >
          {activeShot && openIndex !== null && (
            <>
              <DialogHeader className="pr-8">
                <DialogTitle className="truncate font-mono text-sm font-medium">
                  {activeShot.label}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {tOr(`viewport.${activeShot.viewport}`, activeShot.viewport)}
                  {activeShot.page ? ` · ${activeShot.page}` : ""}
                </DialogDescription>
              </DialogHeader>

              <div className="flex max-h-[75vh] items-center justify-center overflow-auto rounded-lg border border-border bg-muted/40 p-2">
                <img
                  src={activeShot.url}
                  alt={activeShot.label}
                  className="max-h-[72vh] max-w-full rounded object-contain"
                />
              </div>

              {shots.length > 1 && (
                <div className="flex items-center justify-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOpenIndex((openIndex - 1 + shots.length) % shots.length)}
                    className="gap-1"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>{t("common.previous")}</span>
                  </Button>
                  <span className="font-mono text-xs text-muted-foreground">
                    {t("screenshots.counter", { current: openIndex + 1, total: shots.length })}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setOpenIndex((openIndex + 1) % shots.length)}
                    className="gap-1"
                  >
                    <span>{t("common.next")}</span>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
