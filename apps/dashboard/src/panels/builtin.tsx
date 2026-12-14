import { AssistantPanel } from "../components/AssistantPanel";
import { DiffTab } from "../components/DiffTab";
import { HomePanel } from "../components/HomePanel";
import { IssuesTab } from "../components/IssuesTab";
import { NotesTab } from "../components/NotesTab";
import { PlanTab } from "../components/PlanTab";
import { RunDetailView } from "../components/RunDetailView";
import { ScreenshotsTab } from "../components/ScreenshotsTab";
import { SettingsPanel } from "../components/SettingsPanel";
import { PagesTab, SummaryTab } from "../components/SummaryTab";
import { appPanels, runDetailTabs } from "./registry";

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
        <RunDetailView key={route.runId} runId={route.runId} tab={route.tab} navigate={navigate} />
      ) : (
        <HomePanel navigate={navigate} />
      ),
  });
  appPanels.register({
    id: "assistant",
    labelKey: "nav.assistant",
    order: 50,
    render: ({ route }) => <AssistantPanel runId={route.runId} />,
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
    render: ({ detail }) => <IssuesTab detail={detail} />,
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
    id: "assistant",
    labelKey: "tab.assistant",
    order: 70,
    render: ({ detail }) => <AssistantPanel runId={detail.run.id} />,
  });
  runDetailTabs.register({
    id: "notes",
    labelKey: "tab.notes",
    order: 80,
    render: ({ detail, refresh }) => <NotesTab detail={detail} refresh={refresh} />,
  });
}
