import { createContext, useContext } from "react";
import { createInstance } from "i18next";
import { polish } from "@/admin/polish";

export type AdminLanguage = "en" | "pl";
export const AdminLanguageContext = createContext<AdminLanguage>("en");
const translations = createInstance();
void translations.init({
  lng: "en",
  fallbackLng: "en",
  initAsync: false,
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  resources: {
    en: { translation: Object.fromEntries(Object.keys(polish).map((key) => [key, key])) },
    pl: { translation: polish },
  },
});

export function useAdminLanguage() {
  const uiLanguage = useContext(AdminLanguageContext);
  return { uiLanguage, t: translations.getFixedT(uiLanguage) };
}

export function adminLabels(language: AdminLanguage) {
  const t = translations.getFixedT(language);
  return { close: t("Close"), loading: t("Loading") };
}
