import type { Report } from "@/contract";
export const exportLimit = 5000;
const machine = [
  "scope",
  "page",
  "from",
  "to",
  "time_zone",
  "visitors",
  "views",
  "incomplete",
  "previous_from",
  "previous_to",
  "previous_visitors",
  "previous_views",
  "previous_incomplete",
];
const readable = {
  en: {
    headers: [
      "Scope",
      "Page",
      "From",
      "To",
      "Time zone",
      "Unique visitors",
      "Page views",
      "Incomplete data",
      "Previous period from",
      "Previous period to",
      "Previous unique visitors",
      "Previous page views",
      "Previous incomplete data",
    ],
    values: {
      site: "Whole site",
      day: "Day",
      page: "Page",
      storage: "Storage was full",
      unavailable: "Database unavailable or slow",
      overloaded: "Some visits skipped during peak load",
      in_progress: "Today in progress",
      retention: "Older data already deleted",
      insufficient_history: "Not enough earlier data",
    },
  },
  pl: {
    headers: [
      "Zakres",
      "Strona",
      "Od",
      "Do",
      "Strefa czasowa",
      "Unikalni odwiedzający",
      "Wyświetlenia stron",
      "Niepełne dane",
      "Poprzedni okres od",
      "Poprzedni okres do",
      "Poprzednio unikalni odwiedzający",
      "Poprzednio wyświetlenia stron",
      "Poprzednio niepełne dane",
    ],
    values: {
      site: "Cała witryna",
      day: "Dzień",
      page: "Strona",
      storage: "Brakowało miejsca na dane",
      unavailable: "Baza danych niedostępna lub zbyt wolna",
      overloaded: "Pominięto część wizyt w szczycie ruchu",
      in_progress: "Dziś w toku",
      retention: "Starsze dane są już usunięte",
      insufficient_history: "Brakuje wcześniejszych danych",
    },
  },
};
type Value = keyof typeof readable.en.values;

export function reportCsv(report: Report, delimiter = ",", language?: "en" | "pl") {
  const words = language && readable[language];
  const named = (values: Iterable<Value>) =>
    [...values].map((value) => words?.values[value] ?? value).join(words ? ", " : "|");
  if (!report.paths.complete || report.paths.total > exportLimit)
    throw new RangeError("Incomplete report export");
  const { range, totals, gaps, days, paths, comparison } = report;
  const prior = comparison?.status === "available" ? comparison : undefined;
  const rows: string[] = [];
  function row(...values: (number | string | undefined)[]) {
    rows.push(
      values
        .map((value) => {
          let text = String(value ?? "");
          if (/^[\s]*[=+@-]/.test(text)) text = "'" + text;
          return '"' + text.replaceAll('"', '""') + '"';
        })
        .join(delimiter),
    );
  }
  const byDay = new Map<string, Set<Value>>();
  const current = new Set<Value>();
  for (const { day, reason } of gaps) {
    current.add(reason);
    const reasons = byDay.get(day) ?? new Set<Value>();
    reasons.add(reason);
    byDay.set(day, reasons);
  }
  if (range.clamped) current.add("retention");
  if (range.to === report.today) current.add("in_progress");
  const coverage = named(current);
  const previousCoverage = prior
    ? named(new Set(prior.gaps.map((gap) => gap.reason)))
    : comparison && comparison.status !== "available"
      ? named([comparison.status])
      : undefined;
  row(...(words?.headers ?? machine));
  function add(
    scope: "site" | "day" | "page",
    page: string,
    from: string,
    to: string,
    counts: Report["totals"],
    issues: string,
    previous?: Report["totals"],
  ) {
    row(
      named([scope]),
      page,
      from,
      to,
      report.timeZone,
      counts.visitors,
      counts.views,
      issues,
      prior?.from,
      prior?.to,
      previous?.visitors,
      previous?.views,
      previousCoverage,
    );
  }
  add("site", "", range.from, range.to, totals, coverage, prior?.totals);
  for (const day of days) {
    const reasons: Value[] = [...(byDay.get(day.day) ?? [])];
    if (day.day === report.today) reasons.push("in_progress");
    add("day", "", day.day, day.day, day, named(reasons));
  }
  for (const item of paths.items)
    add("page", item.path, range.from, range.to, item, coverage, prior ? item.previous : undefined);
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}
