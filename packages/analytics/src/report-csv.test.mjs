import { test } from "node:test";
import assert from "node:assert/strict";
import { reportCsv } from "../dist/report-csv.js";
const report = {
  range: { from: "2026-01-01", to: "2026-01-01" },
  today: "2026-01-01",
  timeZone: "UTC",
  totals: { visitors: 1, views: 2 },
  gaps: [],
  days: [],
  paths: { total: 1, complete: true, items: [{ path: "/a,b", visitors: 1, views: 2 }] },
};
test("analytics exports retain full path cells and coverage and refuse incomplete pages", () => {
  const text = reportCsv(report);
  assert.ok(text.includes('"/a,b"'));
  assert.ok(text.includes('"in_progress"'));
  assert.throws(() => reportCsv({ ...report, paths: { ...report.paths, complete: false } }));
  assert.throws(() => reportCsv({ ...report, paths: { ...report.paths, total: 5001 } }));
});

test("CSV summarizes current and prior gaps once per period and labels only the affected days", () => {
  const gaps = [
    { day: "2026-01-01", reason: "storage" },
    { day: "2026-01-01", reason: "unavailable" },
  ];
  const data = {
    ...report,
    range: { from: "2025-12-31", to: "2026-01-01", clamped: true },
    days: ["2025-12-31", "2026-01-01"].map((day) => ({ day, ...report.totals })),
    gaps,
    comparison: { status: "retention" },
  };
  const lines = reportCsv(data).trim().split("\r\n");
  assert.match(lines[1], /"storage\|unavailable\|retention\|in_progress"/);
  assert.equal(lines[2].split('","')[7], "");
  assert.equal(lines[3].split('","')[7], "storage|unavailable|in_progress");
  assert.match(lines[4], /"storage\|unavailable\|retention\|in_progress"/);
  const previous = reportCsv({
    ...data,
    range: { ...data.range, clamped: false },
    comparison: {
      status: "available",
      gaps: [{ reason: "storage" }, { reason: "storage" }],
      totals: report.totals,
    },
  });
  assert.ok(
    previous
      .trim()
      .split("\r\n")
      .slice(1)
      .every((line) => line.endsWith(',"storage"')),
  );
});

test("a semicolon export keeps the same cells", () => {
  const comma = reportCsv(report).split("\r\n");
  const semicolon = reportCsv(report, ";").split("\r\n");
  assert.equal(semicolon.length, comma.length);
  assert.ok(semicolon[0].startsWith('\uFEFF"scope";"page"'));
  assert.equal(semicolon[0].split(";").length, comma[0].split(",").length);
});

test("a panel export uses the panel language for headers and values", () => {
  const lines = reportCsv(report, ";", "pl").split("\r\n");
  assert.ok(lines[0].startsWith('\uFEFF"Zakres";"Strona";"Od"'));
  assert.ok(lines[1].startsWith('"Cała witryna"') && lines[1].includes('"Dziś w toku"'));
  assert.equal(lines[0].split(";").length, lines[1].split(";").length);
  assert.ok(reportCsv(report, ",", "en").includes('"Whole site"'));
});
