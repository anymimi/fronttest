import { AssistantPanel } from "../components/AssistantPanel";
import { DiffTab } from "../components/DiffTab";
import { HomePanel } from "../components/HomePanel";
import { IssuesTab } from "../components/IssuesTab";
import { NotesTab } from "../components/NotesTab";
import { PlanTab } from "../components/PlanTab";
import { RunDetailView } from "../components/RunDetailView";
import { useRuns } from "../components/RunsContext";
import { ScreenshotsTab } from "../components/ScreenshotsTab";
import { SettingsPanel } from "../components/SettingsPanel";
import { PagesTab, SummaryTab } from "../components/SummaryTab";
import { useAssistant } from "../context/AssistantContext";
import { appPanels, runDetailTabs, type Route } from "./registry";

function AssistantRouteView({
  runId,
  navigate,
}: {
  runId?: string;
  navigate: (route: Route) => void;
}) {
  const { runs, activeDetail } = useRuns();
  const { activeRunId } = useAssistant();
  const resolvedRunId = runId ?? activeRunId ?? undefined;
  const knownIssueIds =
    activeDetail && resolvedRunId && activeDetail.run.id === resolvedRunId
      ? activeDetail.issues.map((i) => i.id)
      : undefined;

  return (
    <AssistantPanel
      runId={resolvedRunId}
      runs={runs}
      knownIssueIds={knownIssueIds}
      onSelectIssue={(issueId) => {
        const target = resolvedRunId ?? runs[0]?.id;
        if (target) {
          navigate({ panel: "runs", runId: target, tab: "issues", issueId });
        }
      }}
    />
  );
}

/**
 * Built-in panels. Additional panels can register themselves the same way
 * from their own module, imported in `panels/index.ts`.
 */
export function registerBuiltinPanels(): void {
  appPanels.register({
    id: "runs",
    labelKey: "nav.runs",
    order: 10,
    render: ({ route, navigate }) =>
      route.runId ? (
        <RunDetailView
          key={route.runId}
          runId={route.runId}
          tab={route.tab}
          focusIssueId={route.issueId}
          navigate={navigate}
        />
      ) : (
        <HomePanel navigate={navigate} />
      ),
  });
  appPanels.register({
    id: "assistant",
    labelKey: "nav.assistant",
    order: 50,
    render: ({ route, navigate }) => (
      <AssistantRouteView runId={route.runId} navigate={navigate} />
    ),
  });
  appPanels.register({
    id: "settings",
    labelKey: "nav.settings",
    order: 90,
    render: () => <SettingsPanel />,
  });

  runDetailTabs.register({
    id: "summary",
    labelKey: "tab.summary",
    order: 10,
    render: ({ detail }) => <SummaryTab detail={detail} />,
  });
  runDetailTabs.register({
    id: "issues",
    labelKey: "tab.issues",
    order: 20,
    badge: (d) => String(d.issues.length),
    render: ({ detail, focusIssueId }) => (
      <IssuesTab detail={detail} focusIssueId={focusIssueId} />
    ),
  });
  runDetailTabs.register({
    id: "pages",
    labelKey: "tab.pages",
    order: 30,
    isAvailable: (d) => d.run.type === "url",
    badge: (d) => String(d.pages.length),
    render: ({ detail }) => <PagesTab detail={detail} />,
  });
  runDetailTabs.register({
    id: "screenshots",
    labelKey: "tab.screenshots",
    order: 40,
    isAvailable: (d) => d.run.type === "url",
    badge: (d) => String(d.screenshots.length),
    render: ({ detail }) => <ScreenshotsTab detail={detail} />,
  });
  runDetailTabs.register({
    id: "plan",
    labelKey: "tab.plan",
    order: 50,
    isAvailable: (d) => d.plan !== null,
    render: ({ detail }) => <PlanTab detail={detail} />,
  });
  runDetailTabs.register({
    id: "diff",
    labelKey: "tab.diff",
    order: 60,
    render: ({ detail }) => <DiffTab detail={detail} />,
  });
  runDetailTabs.register({
    id: "notes",
    labelKey: "tab.notes",
    order: 80,
    render: ({ detail, refresh }) => <NotesTab detail={detail} refresh={refresh} />,
  });
}
