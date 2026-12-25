"use client";
import { AnalyticsLink } from "@7ovr/analytics/admin";
import { FolderLinks } from "@7ovr/crm/admin";
import { Admin } from "@7ovr/cms/admin";
import "@7ovr/cms/admin.css";

const fieldTranslations = {
  pl: {
    Article: "Artykuł",
    Note: "Notatka",
    Home: "Strona główna",
    Byline: "Autorstwo",
    Details: "Szczegóły",
    "Author name": "Imię i nazwisko autora",
    "Use the full name.": "Podaj pełne imię i nazwisko.",
    Category: "Kategoria",
    Update: "Aktualizacja",
    Report: "Raport",
    Credit: "Źródło",
    "Related page": "Powiązana strona",
  },
};

export default function AdminPage() {
  return (
    <Admin
      basePath="/admin"
      fieldTranslations={fieldTranslations}
      pageNames={({ model, locale }) =>
        model === "home" ? (locale === "pl" ? "Start" : "Studio home") : undefined
      }
      previewPath="/cms-preview"
      navigation={
        <>
          <FolderLinks />
          <AnalyticsLink />
        </>
      }
    />
  );
}
