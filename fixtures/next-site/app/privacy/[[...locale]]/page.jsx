import { notFound } from "next/navigation";
export default async function Privacy({ params }) {
  const { locale = [] } = await params;
  if (locale.length && (locale.length !== 1 || locale[0] !== "en")) notFound();
  const en = locale[0] === "en";
  return (
    <main
      style={{
        maxWidth: "40rem",
        margin: "3rem auto",
        padding: "1rem",
        fontFamily: "system-ui",
        lineHeight: 1.55,
      }}
    >
      <h1>{en ? "Privacy policy" : "Polityka prywatności"}</h1>
      <p>
        {en
          ? "This example stores your choice in your browser. If you allow analytics, a cookie identifies this browser so the site can count visits, pages and days. The reporting window is 365 days."
          : "Ta przykładowa witryna zapisuje decyzję w przeglądarce. Po wyrażeniu zgody plik cookie identyfikuje przeglądarkę, aby umożliwić liczenie odwiedzin, stron i dni. Raporty obejmują 365 dni."}
      </p>
      <p>
        {en
          ? "You can decline or withdraw consent in Analytics settings. Withdrawal stops counting. When your visitor cookie is valid, the site deletes the visits linked to that cookie and clears it."
          : "W ustawieniach statystyk możesz odmówić zgody lub ją wycofać. Wycofanie zgody zatrzymuje zliczanie. Jeśli plik cookie odwiedzającego jest ważny, witryna usuwa powiązane z nim dane o wizytach oraz sam plik."}
      </p>
      <a href={en ? "/en" : "/"}>{en ? "Back to the site" : "Wróć do strony"}</a>
    </main>
  );
}
