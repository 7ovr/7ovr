"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "system" | "light" | "dark";
interface AdminLabels {
  close: string;
  loading: string;
}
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
  labels = defaults,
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
  function changeTheme(value: Theme) {
    setTheme(value);
    try {
      localStorage.setItem(storageKey, value);
    } catch {}
  }
  return (
    <AdminContext.Provider value={{ lang, labels, theme, changeTheme }}>
      {children}
    </AdminContext.Provider>
  );
}

export function useAdminUI() {
  return useContext(AdminContext);
}

export function usePortalProps() {
  const { lang, theme } = useAdminUI();
  return { className: "ovr-portal", lang, "data-ovr-theme": theme };
}
