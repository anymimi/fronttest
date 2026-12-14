import { SUPPORTED_LANGS, useI18n, type Lang } from "../i18n";
import { appPanels, type Route } from "../panels/registry";

export function TopBar({ route, navigate }: { route: Route; navigate: (r: Route) => void }) {
  const { t, lang, setLang } = useI18n();
  const panels = appPanels.list().filter((p) => !p.hidden);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => navigate({ panel: "runs" })}
          className="flex items-center gap-2 text-left"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/20 font-mono text-sm font-bold text-sky-300 ring-1 ring-sky-500/40">
            FT
          </span>
          <span>
            <span className="block text-sm font-bold text-slate-100">{t("app.name")}</span>
            <span className="block text-[11px] text-slate-400">{t("app.tagline")}</span>
          </span>
        </button>

        <nav aria-label={t("nav.label")} className="flex flex-wrap items-center gap-1">
          {panels.map((panel) => {
            const active = route.panel === panel.id;
            return (
              <button
                key={panel.id}
                type="button"
                onClick={() => navigate({ panel: panel.id })}
                aria-current={active ? "page" : undefined}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                  active
                    ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/50"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                }`}
              >
                {t(panel.labelKey)}
              </button>
            );
          })}

          <label className="ml-2 flex items-center gap-1.5 text-xs text-slate-400">
            <span className="sr-only">{t("language.label")}</span>
            <select
              data-testid="language-switcher"
              value={lang}
              onChange={(e) => setLang(e.target.value as Lang)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              {SUPPORTED_LANGS.map((code) => (
                <option key={code} value={code}>
                  {t(`language.${code}`)}
                </option>
              ))}
            </select>
          </label>
        </nav>
      </div>
    </header>
  );
}
