import { useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { RunsProvider } from "./components/RunsContext";
import { AssistantProvider } from "./context/AssistantContext";
import { useI18n } from "./i18n";
import { appPanels, parseHash, registerPanels, routeToHash, type Route } from "./panels";

registerPanels();

function AppWorkspace() {
  const { t } = useI18n();
  const [route, setRoute] = useState<Route>(() => parseHash(globalThis.location?.hash ?? ""));

  useEffect(() => {
    const onHash = () => setRoute(parseHash(globalThis.location.hash));
    globalThis.addEventListener("hashchange", onHash);
    return () => globalThis.removeEventListener("hashchange", onHash);
  }, []);

  const navigate = useCallback((next: Route) => {
    const hash = routeToHash(next);
    if (globalThis.location.hash !== hash) globalThis.location.hash = hash;
    setRoute(next);
  }, []);

  const panel = appPanels.get(route.panel) ?? appPanels.get("runs");

  return (
    <AppShell route={route} navigate={navigate}>
      {panel ? (
        panel.render({ route, navigate })
      ) : (
        <p className="py-12 text-center text-sm text-muted-foreground">{t("common.notFound")}</p>
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <RunsProvider>
      <AssistantProvider>
        <AppWorkspace />
      </AssistantProvider>
    </RunsProvider>
  );
}
