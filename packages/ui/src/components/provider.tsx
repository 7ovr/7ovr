"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type AdminLanguage = "en" | "pl";

export type AdminNamespace = "cms" | "crm" | "analytics";

export function useAdminPreferences(namespace: AdminNamespace, defaultLanguage: AdminLanguage) {
  const key = "7ovr-" + namespace + "-language";
  const [language, setLanguage] = useState(defaultLanguage);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      setLanguage(saved === "en" || saved === "pl" ? saved : defaultLanguage);
    } catch {
      setLanguage(defaultLanguage);
    }
  }, [key, defaultLanguage]);
  const changeLanguage = useCallback(
    (value: AdminLanguage) => {
      setLanguage(value);
      try {
        localStorage.setItem(key, value);
      } catch {}
    },
    [key],
  );
  return { language, changeLanguage, themeKey: "7ovr-" + namespace + "-theme" };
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
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      setTheme(saved === "light" || saved === "dark" ? saved : "system");
    } catch {}
  }, [storageKey]);
  const changeTheme = useCallback(
    (value: Theme) => {
      setTheme(value);
      try {
        localStorage.setItem(storageKey, value);
      } catch {}
    },
    [storageKey],
  );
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
  return { className: "ovr-portal", lang, "data-ovr-theme": theme };
}
