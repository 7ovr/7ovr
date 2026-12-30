import type { Report } from "@/contract";
export const exportLimit = 5000;
export function reportCsv(report: Report, delimiter = ",") {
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
  const byDay = new Map<string, Set<string>>();
  const current = new Set<string>();
  for (const { day, reason } of gaps) {
    current.add(reason);
    const reasons = byDay.get(day) ?? new Set<string>();
    reasons.add(reason);
    byDay.set(day, reasons);
  }
  if (range.clamped) current.add("retention");
  if (range.to === report.today) current.add("in_progress");
  const coverage = [...current].join("|");
  const previousCoverage = prior
    ? [...new Set(prior.gaps.map((gap) => gap.reason))].join("|")
    : comparison?.status;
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
      previousCoverage,
    );
  }
  add("site", "", range.from, range.to, totals, coverage, prior?.totals);
  for (const day of days) {
    const reasons = [...(byDay.get(day.day) ?? [])];
    if (day.day === report.today) reasons.push("in_progress");
    add("day", "", day.day, day.day, day, reasons.join("|"));
  }
  for (const item of paths.items)
    add("page", item.path, range.from, range.to, item, coverage, prior ? item.previous : undefined);
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}
