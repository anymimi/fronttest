import {
  Globe,
  Monitor,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { SUPPORTED_LANGS, useI18n, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";
import type { Route } from "@/panels/registry";
import { SUPPORTED_THEMES, useTheme, type Theme } from "@/theme";
import type { RunListItem } from "@/types";
import { StatusDot } from "./Badges";
import { useRuns } from "./RunsContext";

export const SIDEBAR_STORAGE_KEY = "front-test.sidebar";

function readSidebarCollapsed(): boolean {
  try {
    return globalThis.localStorage?.getItem(SIDEBAR_STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function compactTarget(run: RunListItem): string {
  const raw = run.target.trim();
  if (run.type === "url") {
    return raw.replace(/^https?:\/\//i, "").replace(/\/$/, "") || raw;
  }
  const parts = raw.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 2) return raw;
  return `…/${parts.slice(-2).join("/")}`;
}

const THEME_ICONS: Record<Theme, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

export function Sidebar({
  route,
  navigate,
  mobileOpen,
  onMobileClose,
}: {
  route: Route;
  navigate: (r: Route) => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}) {
  const { t, lang, setLang } = useI18n();
  const { theme, setTheme } = useTheme();
  const { runs, deleteRun } = useRuns();
  const [collapsed, setCollapsed] = useState<boolean>(() => readSidebarCollapsed());

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        globalThis.localStorage?.setItem(SIDEBAR_STORAGE_KEY, next ? "collapsed" : "expanded");
      } catch {
        // Ignore storage errors in restricted environments.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onMobileClose();
    };
    globalThis.addEventListener("keydown", onKey);
    return () => globalThis.removeEventListener("keydown", onKey);
  }, [mobileOpen, onMobileClose]);

  const go = (next: Route) => {
    navigate(next);
    onMobileClose();
  };

  const handleDeleteRun = async (id: string) => {
    await deleteRun(id);
    if (route.panel === "runs" && route.runId === id) {
      navigate({ panel: "runs" });
    }
  };

  const cycleTheme = () => {
    const idx = SUPPORTED_THEMES.indexOf(theme);
    const next = SUPPORTED_THEMES[(idx + 1) % SUPPORTED_THEMES.length] ?? "light";
    setTheme(next);
  };

  const isHome = route.panel === "runs" && !route.runId;
  const isAssistant = route.panel === "assistant";
  const isSettings = route.panel === "settings";
  const ThemeIcon = THEME_ICONS[theme];

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-[1px] lg:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label={t("nav.label")}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-screen shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:z-20 lg:translate-x-0",
          mobileOpen ? "translate-x-0 shadow-xl" : "-translate-x-full",
          collapsed ? "w-[260px] lg:w-14" : "w-[260px]",
        )}
      >
        {/* Top brand bar */}
        <div
          className={cn(
            "flex h-14 shrink-0 items-center border-b border-border/70 px-3",
            collapsed ? "justify-between lg:justify-center lg:px-2" : "justify-between",
          )}
        >
          <button
            type="button"
            onClick={() => go({ panel: "runs" })}
            className={cn(
              "flex min-w-0 items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 rounded-md",
              collapsed && "lg:hidden",
            )}
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary font-mono text-xs font-bold text-primary-foreground shadow-sm">
              FT
            </span>
            <span className="min-w-0 truncate">
              <span className="block truncate text-sm font-semibold tracking-tight text-foreground">
                {t("app.name")}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {t("app.tagline")}
              </span>
            </span>
          </button>

          {/* Desktop collapse/expand toggle */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={toggleCollapsed}
                aria-label={collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
                className="hidden h-8 w-8 text-muted-foreground hover:text-foreground lg:inline-flex"
              >
                {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
            </TooltipContent>
          </Tooltip>

          {/* Mobile close button */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onMobileClose}
            aria-label={t("sidebar.closeMenu")}
            className="h-8 w-8 text-muted-foreground hover:text-foreground lg:hidden"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Primary actions */}
        <div className={cn("flex shrink-0 flex-col gap-1.5 p-2.5", collapsed && "lg:items-center lg:px-2")}>
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon"
                  onClick={() => go({ panel: "runs" })}
                  aria-label={t("sidebar.newTest")}
                  aria-current={isHome ? "page" : undefined}
                  className="hidden h-9 w-9 lg:inline-flex"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">{t("sidebar.newTest")}</TooltipContent>
            </Tooltip>
          ) : null}

          <Button
            type="button"
            onClick={() => go({ panel: "runs" })}
            aria-current={isHome ? "page" : undefined}
            className={cn("w-full justify-start gap-2 font-medium", collapsed && "lg:hidden")}
          >
            <Plus className="h-4 w-4" />
            <span>{t("sidebar.newTest")}</span>
          </Button>

          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={isAssistant ? "secondary" : "ghost"}
                  size="icon"
                  onClick={() => go({ panel: "assistant" })}
                  aria-label={t("nav.assistant")}
                  aria-current={isAssistant ? "page" : undefined}
                  className={cn(
                    "hidden h-9 w-9 lg:inline-flex",
                    isAssistant && "bg-accent text-accent-foreground",
                  )}
                >
                  <Sparkles className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">{t("nav.assistant")}</TooltipContent>
            </Tooltip>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            onClick={() => go({ panel: "assistant" })}
            aria-current={isAssistant ? "page" : undefined}
            className={cn(
              "w-full justify-start gap-2.5 text-sm font-medium",
              isAssistant
                ? "bg-accent text-accent-foreground"
                : "text-sidebar-foreground hover:bg-accent/70 hover:text-foreground",
              collapsed && "lg:hidden",
            )}
          >
            <Sparkles className="h-4 w-4 text-primary" />
            <span className="truncate">{t("nav.assistant")}</span>
          </Button>
        </div>

        {/* Run History list */}
        <div className="flex min-h-0 flex-1 flex-col border-t border-border/60">
          <div
            className={cn(
              "flex items-center justify-between px-3.5 pb-1.5 pt-3",
              collapsed && "lg:hidden",
            )}
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {t("sidebar.recentRuns")}
            </span>
            {runs.length > 0 && (
              <span className="rounded-full bg-background/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {runs.length}
              </span>
            )}
          </div>

          <ScrollArea className="flex-1 px-2 pb-2">
            {runs.length === 0 ? (
              <p
                className={cn(
                  "px-2 py-6 text-center text-xs leading-relaxed text-muted-foreground",
                  collapsed && "lg:hidden",
                )}
              >
                {t("sidebar.noRuns")}
              </p>
            ) : (
              <ul className="space-y-0.5">
                {runs.map((run) => {
                  const active = route.panel === "runs" && route.runId === run.id;
                  const label = compactTarget(run);
                  const issues = run.summary.totalIssues;

                  return (
                    <li key={run.id} className="group relative">
                      {collapsed ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              onClick={() => go({ panel: "runs", runId: run.id })}
                              aria-label={run.target}
                              aria-current={active ? "page" : undefined}
                              className={cn(
                                "hidden h-9 w-9 mx-auto items-center justify-center rounded-lg transition-colors lg:flex",
                                active
                                  ? "bg-accent text-accent-foreground ring-1 ring-border"
                                  : "hover:bg-accent/70",
                              )}
                            >
                              <StatusDot status={run.status} className="h-2.5 w-2.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="right" className="max-w-xs">
                            <p className="truncate font-mono text-xs font-medium">{run.target}</p>
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {t(`status.${run.status}`)}
                              {issues > 0 ? ` · ${t("sidebar.issuesBadge", { count: issues })}` : ""}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      ) : null}

                      <div
                        className={cn(
                          "flex items-center gap-1 rounded-lg transition-colors",
                          active
                            ? "bg-accent text-accent-foreground font-medium"
                            : "text-sidebar-foreground/85 hover:bg-accent/60 hover:text-foreground",
                          collapsed && "lg:hidden",
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => go({ panel: "runs", runId: run.id })}
                          title={run.target}
                          aria-current={active ? "page" : undefined}
                          className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 rounded-lg"
                        >
                          <StatusDot status={run.status} />
                          <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                            {label}
                          </span>
                          {issues > 0 && (
                            <span
                              className={cn(
                                "shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-medium",
                                run.summary.bySeverity.critical > 0
                                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300"
                                  : "bg-background/80 text-muted-foreground",
                              )}
                            >
                              {issues}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteRun(run.id);
                          }}
                          aria-label={t("history.delete")}
                          title={t("history.delete")}
                          className="mr-1 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-destructive/10 hover:text-destructive focus:opacity-100 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </ScrollArea>
        </div>

        {/* Bottom fixed utility bar */}
        <div
          className={cn(
            "shrink-0 space-y-2 border-t border-border/70 p-2.5",
            collapsed && "lg:flex lg:flex-col lg:items-center lg:px-1.5",
          )}
        >
          {/* Settings link */}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={isSettings ? "secondary" : "ghost"}
                  size="icon"
                  onClick={() => go({ panel: "settings" })}
                  aria-label={t("nav.settings")}
                  aria-current={isSettings ? "page" : undefined}
                  className={cn("hidden h-8 w-8 lg:inline-flex", isSettings && "bg-accent")}
                >
                  <Settings className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">{t("nav.settings")}</TooltipContent>
            </Tooltip>
          ) : null}

          <Button
            type="button"
            variant="ghost"
            onClick={() => go({ panel: "settings" })}
            aria-current={isSettings ? "page" : undefined}
            className={cn(
              "h-8 w-full justify-start gap-2.5 px-2.5 text-xs font-medium",
              isSettings
                ? "bg-accent text-accent-foreground"
                : "text-sidebar-foreground hover:bg-accent/70 hover:text-foreground",
              collapsed && "lg:hidden",
            )}
          >
            <Settings className="h-4 w-4 text-muted-foreground" />
            <span>{t("nav.settings")}</span>
          </Button>

          {/* Theme Switcher */}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={cycleTheme}
                  aria-label={t("theme.switchTo", { theme: t(`theme.${theme}`) })}
                  className="hidden h-8 w-8 text-muted-foreground hover:text-foreground lg:inline-flex"
                >
                  <ThemeIcon className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t("theme.label")}: {t(`theme.${theme}`)}
              </TooltipContent>
            </Tooltip>
          ) : null}

          <div
            role="radiogroup"
            aria-label={t("theme.label")}
            className={cn(
              "grid grid-cols-3 gap-0.5 rounded-lg border border-border bg-background/80 p-0.5",
              collapsed && "lg:hidden",
            )}
          >
            {SUPPORTED_THEMES.map((option) => {
              const Icon = THEME_ICONS[option];
              const active = theme === option;
              return (
                <Tooltip key={option}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={active}
                      aria-label={t(`theme.${option}`)}
                      onClick={() => setTheme(option)}
                      className={cn(
                        "inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-medium",
                        active
                          ? "bg-card text-foreground shadow-sm ring-1 ring-border/70"
                          : "text-sidebar-foreground/75 hover:text-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{t(`theme.${option}`)}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>

          {/* Language Switcher (always in DOM with preserved data-testid) */}
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    const idx = SUPPORTED_LANGS.indexOf(lang);
                    const next = SUPPORTED_LANGS[(idx + 1) % SUPPORTED_LANGS.length] ?? "en";
                    setLang(next);
                  }}
                  aria-label={t("language.label")}
                  className="hidden h-8 w-8 text-sidebar-foreground hover:text-foreground lg:inline-flex"
                >
                  <Globe className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t("language.label")}: {t(`language.${lang}`)}
              </TooltipContent>
            </Tooltip>
          ) : null}

          <label
            className={cn(
              "flex items-center gap-2 rounded-lg border border-border bg-background/80 px-2 py-1 text-xs text-muted-foreground",
              collapsed && "lg:sr-only",
            )}
          >
            <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span className="sr-only">{t("language.label")}</span>
            <select
              data-testid="language-switcher"
              value={lang}
              onChange={(e) => setLang(e.target.value as Lang)}
              aria-label={t("language.label")}
              className="w-full bg-transparent text-xs font-medium text-foreground focus:outline-none"
            >
              {SUPPORTED_LANGS.map((code) => (
                <option key={code} value={code} className="bg-popover text-popover-foreground">
                  {t(`language.${code}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </aside>
    </>
  );
}
