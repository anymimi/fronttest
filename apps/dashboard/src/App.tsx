import { useCallback, useEffect, useState } from "react";
import { TopBar } from "./components/TopBar";
import { useI18n } from "./i18n";
import { appPanels, parseHash, registerPanels, routeToHash, type Route } from "./panels";

registerPanels();

export default function App() {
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
    globalThis.scrollTo?.({ top: 0 });
  }, []);

  const panel = appPanels.get(route.panel) ?? appPanels.get("runs");

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopBar route={route} navigate={navigate} />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {panel ? panel.render({ route, navigate }) : <p>{t("common.notFound")}</p>}
      </main>
    </div>
  );
}
