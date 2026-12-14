import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import en from "./en.json";
import zhTW from "./zh-TW.json";

export const SUPPORTED_LANGS = ["en", "zh-TW"] as const;
export type Lang = (typeof SUPPORTED_LANGS)[number];

export type Dictionary = Record<string, string>;

export const DICTIONARIES: Record<Lang, Dictionary> = {
  en: en as Dictionary,
  "zh-TW": zhTW as Dictionary,
};

export const LANG_STORAGE_KEY = "front-test.lang";

export function normalizeLang(raw: string | null | undefined): Lang | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower.startsWith("zh")) return "zh-TW";
  if (lower.startsWith("en")) return "en";
  return null;
}

export function detectLang(): Lang {
  try {
    const stored = normalizeLang(globalThis.localStorage?.getItem(LANG_STORAGE_KEY));
    if (stored) return stored;
  } catch {
    // localStorage may be unavailable (privacy mode) — fall through.
  }
  const nav = globalThis.navigator;
  const candidates = nav ? [...(nav.languages ?? []), nav.language] : [];
  for (const candidate of candidates) {
    const lang = normalizeLang(candidate);
    if (lang) return lang;
  }
  return "en";
}

export type TranslateVars = Record<string, string | number>;

export function translate(lang: Lang, key: string, vars?: TranslateVars): string {
  const template = DICTIONARIES[lang][key] ?? DICTIONARIES.en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
  );
}

export interface I18nContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: TranslateVars) => string;
  /** Translate if the key exists, otherwise return the fallback (e.g. engine-provided ids). */
  tOr: (key: string, fallback: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  initialLang,
}: {
  children: ReactNode;
  initialLang?: Lang;
}) {
  const [lang, setLangState] = useState<Lang>(() => initialLang ?? detectLang());

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = lang;
      document.title = translate(lang, "app.title");
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      globalThis.localStorage?.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore persistence failures
    }
  }, []);

  const t = useCallback(
    (key: string, vars?: TranslateVars) => translate(lang, key, vars),
    [lang],
  );

  const tOr = useCallback(
    (key: string, fallback: string) =>
      DICTIONARIES[lang][key] !== undefined || DICTIONARIES.en[key] !== undefined
        ? translate(lang, key)
        : fallback,
    [lang],
  );

  const value = useMemo(() => ({ lang, setLang, t, tOr }), [lang, setLang, t, tOr]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
