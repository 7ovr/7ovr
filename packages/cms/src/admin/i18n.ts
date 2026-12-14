import { useAdminUI, type AdminLanguage } from "@7ovr/ui/provider";
export type { AdminLanguage } from "@7ovr/ui/provider";
import { createInstance } from "i18next";
import { polish } from "@/admin/polish";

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

const translators = { en: translations.getFixedT("en"), pl: translations.getFixedT("pl") };

export function useAdminLanguage() {
  const uiLanguage: AdminLanguage = useAdminUI().lang === "pl" ? "pl" : "en";
  return { uiLanguage, t: translators[uiLanguage] };
}
