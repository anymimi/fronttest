import { Check, Monitor, Moon, Save, Sun, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { SUPPORTED_LANGS, normalizeLang, useI18n, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";
import { SUPPORTED_THEMES, useTheme, type Theme } from "@/theme";
import type { SettingsView } from "@/types";
import { useRuns } from "./RunsContext";

const THEME_ICONS: Record<Theme, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

export function SettingsPanel() {
  const { t, lang, setLang } = useI18n();
  const { theme, setTheme } = useTheme();
  const { clearAllRuns } = useRuns();
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [keep, setKeep] = useState(50);
  const [olderThanDays, setOlderThanDays] = useState<string>("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then((data) => {
        setSettings(data);
        setKeep(data.retention.keep);
        setOlderThanDays(data.retention.olderThanDays ? String(data.retention.olderThanDays) : "");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  const save = async () => {
    setError(null);
    setStatus(null);
    try {
      const days = Number.parseInt(olderThanDays, 10);
      const next = await api.saveSettings({
        language: lang,
        retention: { keep, olderThanDays: Number.isFinite(days) && days > 0 ? days : null },
      });
      setSettings(next);
      setStatus(t("common.saved"));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearHistory = async () => {
    if (!globalThis.confirm(t("history.clearConfirm"))) return;
    setError(null);
    try {
      const removed = await clearAllRuns();
      setStatus(t("settings.cleared", { count: removed }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 py-2">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t("settings.title")}
        </h1>
      </div>

      {/* Appearance & Language */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("settings.appearanceTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {/* Theme selector */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-foreground">{t("theme.label")}</span>
            <div
              role="radiogroup"
              aria-label={t("theme.label")}
              className="grid grid-cols-3 gap-2"
            >
              {SUPPORTED_THEMES.map((option) => {
                const Icon = THEME_ICONS[option];
                const active = theme === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setTheme(option)}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-medium transition-all",
                      active
                        ? "border-primary bg-primary/10 text-primary shadow-sm"
                        : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{t(`theme.${option}`)}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">{t("theme.hint")}</p>
          </div>

          <Separator />

          {/* Language selector */}
          <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
            {t("settings.language")}
            <select
              value={lang}
              onChange={(e) => setLang(normalizeLang(e.target.value) ?? "en")}
              className="h-9 max-w-xs rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-ring/35"
            >
              {SUPPORTED_LANGS.map((code: Lang) => (
                <option key={code} value={code}>
                  {t(`language.${code}`)}
                </option>
              ))}
            </select>
            <span className="font-normal text-muted-foreground">{t("settings.languageHint")}</span>
          </label>
        </CardContent>
      </Card>

      {/* Storage & Retention */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{t("settings.storageTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
              {t("settings.retentionKeep")}
              <Input
                type="number"
                min={1}
                max={1000}
                value={keep}
                onChange={(e) =>
                  setKeep(Math.min(1000, Math.max(1, Number(e.target.value) || 1)))
                }
                className="w-36 font-mono text-sm"
              />
            </label>

            <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
              {t("settings.retentionDays")}
              <Input
                type="number"
                min={0}
                max={3650}
                value={olderThanDays}
                placeholder={t("settings.retentionDaysNone")}
                onChange={(e) => setOlderThanDays(e.target.value)}
                className="w-36 font-mono text-sm"
              />
            </label>
          </div>

          <div className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
            <span>{t("settings.dataDir")}</span>
            <code
              data-testid="data-dir"
              className="break-all rounded-lg border border-border bg-muted/50 px-3 py-2 font-mono text-xs font-normal text-foreground"
            >
              {settings?.dataDir ?? "—"}
            </code>
            <span className="font-normal text-muted-foreground">{t("settings.dataDirHint")}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="button" size="sm" onClick={() => void save()} className="gap-1.5">
              <Save className="h-3.5 w-3.5" />
              <span>{t("common.save")}</span>
            </Button>
            {status && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="h-3.5 w-3.5" />
                {status}
              </span>
            )}
            {error && (
              <span role="alert" className="text-xs font-medium text-destructive">
                {error}
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Danger zone */}
      <Card className="border-destructive/35 bg-destructive/5">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
          <div className="space-y-1">
            <CardTitle className="text-sm font-semibold text-destructive">
              {t("settings.dangerTitle")}
            </CardTitle>
            <CardDescription className="text-xs">{t("settings.dangerDescription")}</CardDescription>
          </div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => void clearHistory()}
            className="gap-1.5"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{t("history.clearAll")}</span>
          </Button>
        </CardHeader>
      </Card>
    </div>
  );
}
