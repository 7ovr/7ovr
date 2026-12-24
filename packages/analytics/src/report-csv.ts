import type { Report } from "@/contract";
export const exportLimit = 5000;
export function reportCsv(report: Report) {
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
        .join(","),
    );
  }
  const state = (day?: string) =>
    [
      ...new Set(gaps.filter((g) => !day || g.day === day).map((g) => g.reason)),
      ...((day ?? range.to) === report.today ? ["in_progress"] : []),
    ].join("|");
  row(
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
  );
  function add(
    scope: string,
    page: string,
    from: string,
    to: string,
    counts: Report["totals"],
    issues: string,
    previous?: Report["totals"],
  ) {
    row(
      scope,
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
      prior ? [...new Set(prior.gaps.map((g) => g.reason))].join("|") : comparison?.status,
    );
  }
  add("site", "", range.from, range.to, totals, state(), prior?.totals);
  for (const day of days) add("day", "", day.day, day.day, day, state(day.day));
  for (const item of paths.items)
    add("page", item.path, range.from, range.to, item, state(), prior ? item.previous : undefined);
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}
