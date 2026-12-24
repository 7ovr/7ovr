import "./example.css";
import Link from "next/link";
import { AnalyticsProvider, ConsentPanel, ConsentSettings } from "@7ovr/analytics/react";
import "@7ovr/analytics/consent.css";
import { site } from "../../site.mjs";
import { Html } from "../../html";

export default async function Layout({ children, params }) {
  const { cmsPath = [] } = await params;
  const lang = site.locales.find((locale) => locale === cmsPath[0]) ?? site.defaultLocale;
  const language = lang === "pl" ? "pl" : "en";
  return (
    <Html lang={lang}>
      <AnalyticsProvider>
        {children}
        <nav
          className="example-navigation"
          aria-label={language === "pl" ? "Nawigacja" : "Navigation"}
        >
          <Link href="/">Start</Link> <Link href="/en">English</Link>{" "}
          <Link href="/en?tab=2">English tab</Link> <Link href="/en/news">News</Link>{" "}
          <Link href="/blog">Blog</Link>{" "}
          <Link href="/contact">{language === "pl" ? "Kontakt" : "Contact"}</Link>
        </nav>
        <footer>
          <ConsentSettings language={language} variant="outline" className="settings-button" />
        </footer>
        <ConsentPanel
          language={language}
          policyUrl={language === "en" ? "/privacy/en" : "/privacy"}
          components={
            language === "en"
              ? {
                  card: <article data-card="" />,
                  title: <h2 data-heading="" />,
                  description: <p data-copy="" />,
                  policy: <Link href="/privacy/en" prefetch={false} />,
                  badge: <strong data-badge="" />,
                  accept: <button data-choice="yes" />,
                  reject: <button data-choice="no" />,
                }
              : undefined
          }
          classNames={{ policy: "privacy-link", button: "choice" }}
          variants={{ close: "secondary", policy: "link" }}
          styles={{ button: { borderRadius: 16 }, accept: { borderRadius: 20 } }}
        />
      </AnalyticsProvider>
    </Html>
  );
}
