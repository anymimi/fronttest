import { ArrowRight, FolderSearch, Globe, Loader2, ShieldCheck } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import type { Route } from "@/panels/registry";
import type { RunType } from "@/types";

function normalizeUrlInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    const isLocal =
      /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|(?:\d{1,3}\.){3}\d{1,3})(?:[:/]|$)/i.test(
        candidate,
      );
    candidate = `${isLocal ? "http" : "https"}://${candidate}`;
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeProjectInput(value: string): string {
  let cleaned = value.trim();
  if (
    (cleaned.startsWith("'") && cleaned.endsWith("'")) ||
    (cleaned.startsWith('"') && cleaned.endsWith('"'))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/\\ /g, " ");
}

export function StartRunForm({
  navigate,
  onStarted,
}: {
  navigate: (r: Route) => void;
  onStarted?: () => void;
}) {
  const { t, lang } = useI18n();
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(3);
  const [projectPath, setProjectPath] = useState("");
  const [busy, setBusy] = useState<RunType | null>(null);
  const [error, setError] = useState<{ type: RunType; message: string } | null>(null);

  async function start(type: RunType, target: string) {
    setError(null);
    let normalizedTarget = target.trim();
    if (type === "url") {
      const normalized = normalizeUrlInput(target);
      if (!normalized) {
        setError({ type, message: t("start.url.invalid") });
        return;
      }
      normalizedTarget = normalized;
      setUrl(normalized);
    } else {
      normalizedTarget = normalizeProjectInput(target);
      if (normalizedTarget === "") {
        setError({ type, message: t("start.project.required") });
        return;
      }
      setProjectPath(normalizedTarget);
    }
    setBusy(type);
    try {
      const { run } = await api.createRun({
        type,
        target: normalizedTarget,
        options: type === "url" ? { maxPages } : {},
        lang,
      });
      onStarted?.();
      navigate({ panel: "runs", runId: run.id });
    } catch (err) {
      setError({ type, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  }

  const onUrlSubmit = (e: FormEvent) => {
    e.preventDefault();
    void start("url", url);
  };
  const onProjectSubmit = (e: FormEvent) => {
    e.preventDefault();
    void start("project", projectPath);
  };

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {/* Mode 1: Running website URL */}
      <Card className="flex flex-col transition-shadow hover:shadow-md">
        <form onSubmit={onUrlSubmit} aria-labelledby="start-url-title" className="flex flex-1 flex-col">
          <CardHeader className="pb-3">
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Globe className="h-4 w-4" />
            </div>
            <CardTitle id="start-url-title" className="text-base">
              {t("start.url.title")}
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              {t("start.url.description")}
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
              {t("start.url.label")}
              <Input
                data-testid="start-url-input"
                type="text"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="http://localhost:3000"
                className="font-mono text-xs"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
              {t("start.url.maxPages")}
              <Input
                type="number"
                min={1}
                max={50}
                value={maxPages}
                onChange={(e) =>
                  setMaxPages(Math.min(50, Math.max(1, Number(e.target.value) || 1)))
                }
                className="w-24 font-mono text-xs"
              />
            </label>

            {error?.type === "url" && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {error.message}
              </p>
            )}
          </CardContent>

          <CardFooter className="pt-2">
            <Button type="submit" disabled={busy !== null} className="w-full gap-2">
              {busy === "url" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{t("start.starting")}</span>
                </>
              ) : (
                <>
                  <span>{t("start.url.submit")}</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* Mode 2: Read-only local project scan */}
      <Card className="flex flex-col transition-shadow hover:shadow-md">
        <form
          onSubmit={onProjectSubmit}
          aria-labelledby="start-project-title"
          className="flex flex-1 flex-col"
        >
          <CardHeader className="pb-3">
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
              <FolderSearch className="h-4 w-4" />
            </div>
            <CardTitle id="start-project-title" className="text-base">
              {t("start.project.title")}
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              {t("start.project.description")}
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col gap-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
              {t("start.project.label")}
              <Input
                data-testid="start-project-input"
                type="text"
                value={projectPath}
                onChange={(e) => setProjectPath(e.target.value)}
                placeholder={t("start.project.placeholder")}
                className="font-mono text-xs"
              />
            </label>

            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{t("start.project.readonly")}</span>
            </p>

            {error?.type === "project" && (
              <p role="alert" className="text-xs font-medium text-destructive">
                {error.message}
              </p>
            )}
          </CardContent>

          <CardFooter className="pt-2">
            <Button type="submit" variant="secondary" disabled={busy !== null} className="w-full gap-2">
              {busy === "project" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>{t("start.starting")}</span>
                </>
              ) : (
                <>
                  <span>{t("start.project.submit")}</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
