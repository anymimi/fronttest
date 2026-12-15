import { ChevronRight, Menu, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AssistantDrawer } from "@/components/AssistantDrawer";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAssistant } from "@/context/AssistantContext";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import type { Route } from "@/panels/registry";
import { StatusBadge } from "./Badges";
import { useRuns } from "./RunsContext";
import { Sidebar } from "./Sidebar";

export function AppShell({
  route,
  navigate,
  children,
}: {
  route: Route;
  navigate: (r: Route) => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const { runs, activeDetail } = useRuns();
  const { drawerOpen, setDrawerOpen, toggleDrawer, setActiveRunId } = useAssistant();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isAssistantPage = route.panel === "assistant";
  const isRunDetail = route.panel === "runs" && Boolean(route.runId);

  // Sync active run context into AssistantContext when navigating across runs.
  useEffect(() => {
    if (route.panel === "runs" && route.runId) {
      setActiveRunId(route.runId);
    }
  }, [route.panel, route.runId, setActiveRunId]);

  // Close drawer when opening full-page AI Assistant to avoid duplicating chat UI.
  useEffect(() => {
    if (isAssistantPage && drawerOpen) {
      setDrawerOpen(false);
    }
  }, [isAssistantPage, drawerOpen, setDrawerOpen]);

  // Global keyboard shortcut: Cmd/Ctrl + J toggles right-side AI drawer.
  useEffect(() => {
    if (isAssistantPage) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggleDrawer();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAssistantPage, toggleDrawer]);

  const activeRunItem = useMemo(() => {
    if (!route.runId) return null;
    if (activeDetail?.run.id === route.runId) return activeDetail.run;
    return runs.find((r) => r.id === route.runId) ?? null;
  }, [route.runId, activeDetail, runs]);

  const knownIssueIds = useMemo(() => {
    if (activeDetail && activeDetail.run.id === route.runId) {
      return activeDetail.issues.map((i) => i.id);
    }
    return undefined;
  }, [activeDetail, route.runId]);

  const handleSelectIssue = useCallback(
    (issueId: string) => {
      const targetRunId = route.runId ?? activeDetail?.run.id ?? runs[0]?.id;
      if (!targetRunId) return;
      navigate({ panel: "runs", runId: targetRunId, tab: "issues", issueId });
    },
    [route.runId, activeDetail, runs, navigate],
  );

  const handleExpandAssistant = useCallback(() => {
    setDrawerOpen(false);
    navigate({ panel: "assistant", runId: route.runId });
  }, [setDrawerOpen, navigate, route.runId]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Left collapsible Sidebar */}
      <Sidebar
        route={route}
        navigate={navigate}
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
      />

      {/* Center workspace column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact sticky top header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t("sidebar.openMenu")}
              className="h-8 w-8 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </Button>

            {/* Breadcrumb / Page Title */}
            <nav aria-label={t("nav.label")} className="flex min-w-0 items-center gap-1.5 text-sm">
              {isRunDetail ? (
                <>
                  <button
                    type="button"
                    onClick={() => navigate({ panel: "runs" })}
                    className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {t("nav.runs")}
                  </button>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                  <span
                    className="min-w-0 truncate font-mono text-xs font-medium text-foreground sm:text-sm"
                    title={activeRunItem?.target ?? route.runId}
                  >
                    {activeRunItem?.target ?? route.runId}
                  </span>
                  {activeRunItem && (
                    <StatusBadge
                      status={activeRunItem.status}
                      showTestId={false}
                      className="ml-1 hidden sm:inline-flex"
                    />
                  )}
                </>
              ) : isAssistantPage ? (
                <span className="font-semibold text-foreground">{t("nav.assistant")}</span>
              ) : route.panel === "settings" ? (
                <span className="font-semibold text-foreground">{t("nav.settings")}</span>
              ) : (
                <span className="font-semibold text-foreground">{t("header.breadcrumbHome")}</span>
              )}
            </nav>
          </div>

          {/* Right action: Ask AI drawer toggle */}
          {!isAssistantPage && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={drawerOpen ? "secondary" : isRunDetail ? "default" : "outline"}
                  size="sm"
                  onClick={toggleDrawer}
                  aria-expanded={drawerOpen}
                  className={cn(
                    "shrink-0 gap-1.5 text-xs font-medium",
                    drawerOpen && "border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15",
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t("header.askAi")}</span>
                  <kbd className="ml-0.5 hidden rounded border border-current/20 px-1 py-0.5 font-mono text-[10px] opacity-70 sm:inline-block">
                    ⌘J
                  </kbd>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("header.shortcutHint")}</TooltipContent>
            </Tooltip>
          )}
        </header>

        {/* Main scrollable content area */}
        <main
          className={cn(
            "min-h-0 flex-1",
            isAssistantPage
              ? "overflow-hidden"
              : "overflow-y-auto px-4 py-6 sm:px-6 lg:px-8",
          )}
        >
          {isAssistantPage ? children : <div className="mx-auto max-w-6xl">{children}</div>}
        </main>
      </div>

      {/* Right slide-out AI Assistant Drawer */}
      {!isAssistantPage && (
        <AssistantDrawer
          runId={route.runId}
          runs={runs}
          knownIssueIds={knownIssueIds}
          onSelectIssue={handleSelectIssue}
          onExpandPage={handleExpandAssistant}
        />
      )}
    </div>
  );
}
