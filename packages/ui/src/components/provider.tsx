"use client";

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  earlyHistoryScript,
  PanelRouterProvider,
  type AdminRouter,
} from "@/components/panel-router";

export const SessionMask = createContext(false);
export type AdminLanguage = "en" | "pl";

export type AdminNamespace = "cms" | "crm" | "analytics";

interface Preferences {
  namespace: AdminNamespace;
  defaultLanguage: AdminLanguage;
  documentLanguage?: boolean;
}

const PreferenceContext = createContext<Preferences | null>(null);

const never = () => () => {};

function dropEarlyTheme(key: string) {
  const page = window as Window & { ovrTheme?: { key: string; sheet: CSSStyleSheet } };
  const early = page.ovrTheme;
  if (early?.key !== key) return;
  delete page.ovrTheme;
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
    (sheet) => sheet !== early.sheet,
  );
}

function EarlyScript({ storageKey, nonce }: { storageKey: string; nonce: string | undefined }) {
  const server = useSyncExternalStore(
    never,
    () => false,
    () => true,
  );
  if (!server) return null;
  const script = `${earlyHistoryScript}try{const t=localStorage.getItem(${JSON.stringify(storageKey)});if(t==="light"||t==="dark"){const s=new CSSStyleSheet();s.replaceSync(":root,.ovr-root{color-scheme:"+t+"!important}");document.adoptedStyleSheets=[...document.adoptedStyleSheets,s];window.ovrTheme={key:${JSON.stringify(storageKey)},sheet:s}}}catch{}`;
  return (
    <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: script }} />
  );
}

export function AdminPreferences({
  children,
  fallback,
  router,
  nonce,
  ...preferences
}: Preferences & {
  children: ReactNode;
  fallback?: ReactNode;
  router?: AdminRouter;
  nonce?: string;
}) {
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => setMounted(true), []);
  return (
    <PreferenceContext.Provider value={preferences}>
      <EarlyScript storageKey={"7ovr-" + preferences.namespace + "-theme"} nonce={nonce} />
      <PanelRouterProvider router={router}>
        {mounted || fallback === undefined ? children : fallback}
      </PanelRouterProvider>
    </PreferenceContext.Provider>
  );
}

function useStoredChoice<T extends string>(key: string, fallback: T, choices: readonly T[]) {
  const [choice, setChoice] = useState(fallback);
  useLayoutEffect(() => {
    function read(event?: StorageEvent) {
      if (event && event.key !== null && event.key !== key) return;
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(key);
      } catch {}
      setChoice(choices.find((value) => value === saved) ?? fallback);
    }
    read();
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, [key, fallback, choices]);
  const change = useCallback(
    (value: T) => {
      setChoice(value);
      try {
        localStorage.setItem(key, value);
      } catch {}
    },
    [key],
  );
  return [choice, change] as const;
}

const languages = ["en", "pl"] as const;
const themes = ["system", "light", "dark"] as const;

export function useAdminPreferences(namespace: AdminNamespace, defaultLanguage: AdminLanguage) {
  const shared = useContext(PreferenceContext);
  const prefix = "7ovr-" + (shared?.namespace ?? namespace);
  const [language, changeLanguage] = useStoredChoice(
    prefix + "-language",
    shared?.defaultLanguage ?? defaultLanguage,
    languages,
  );
  const sync = shared?.documentLanguage;
  useLayoutEffect(() => {
    if (!sync) return;
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = language;
    return () => {
      root.lang = previous;
    };
  }, [language, sync]);
  return { language, changeLanguage, themeKey: prefix + "-theme" };
}

export type Theme = "system" | "light" | "dark";
interface AdminLabels {
  close: string;
  loading: string;
}
const polishLabels = { close: "Zamknij", loading: "Wczytywanie" };
const defaults = { close: "Close", loading: "Loading" };
const AdminContext = createContext<{
  lang: string;
  labels: AdminLabels;
  theme: Theme;
  changeTheme: (value: Theme) => void;
}>({ lang: "en", labels: defaults, theme: "system", changeTheme: () => {} });

export function AdminProvider({
  children,
  lang = "en",
  labels = lang === "pl" ? polishLabels : defaults,
  storageKey = "7ovr-theme",
}: {
  children: ReactNode;
  lang?: string;
  labels?: AdminLabels;
  storageKey?: string;
}) {
  const [theme, changeTheme] = useStoredChoice<Theme>(storageKey, "system", themes);
  useEffect(() => dropEarlyTheme(storageKey), [storageKey]);
  const value = useMemo(
    () => ({ lang, labels, theme, changeTheme }),
    [lang, labels, theme, changeTheme],
  );
  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}

export function useAdminUI() {
  return useContext(AdminContext);
}

export function usePortalProps() {
  const { lang, theme } = useAdminUI();
  const masked = useContext(SessionMask);
  return {
    className: masked ? "ovr-portal ovr-masked" : "ovr-portal",
    lang,
    "data-ovr-theme": theme,
  };
}
