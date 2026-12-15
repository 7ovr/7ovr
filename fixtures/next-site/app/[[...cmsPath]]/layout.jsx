import Link from "next/link";
import { AnalyticsProvider, ConsentPanel } from "@7ovr/analytics/react";
import "@7ovr/analytics/consent.css";
import { site } from "../../site.mjs";
import { Html } from "../../html";
import { ConsentSettings } from "../../consent-settings";

export default async function Layout({ children, params }) {
  const { cmsPath = [] } = await params;
  const lang = site.locales.find((locale) => locale === cmsPath[0]) ?? site.defaultLocale;
  const language = lang === "pl" ? "pl" : "en";
  return (
    <Html lang={lang}>
      <AnalyticsProvider>
        {children}
        <nav aria-label={language === "pl" ? "Nawigacja" : "Navigation"}>
          <Link href="/">Start</Link> <Link href="/en">English</Link>{" "}
          <Link href="/en?tab=2">English tab</Link> <Link href="/en/news">News</Link>
        </nav>
        <ConsentSettings
          label={language === "pl" ? "Ustawienia statystyk" : "Analytics settings"}
        />
        <ConsentPanel language={language} policyUrl="/privacy" />
      </AnalyticsProvider>
    </Html>
  );
}
