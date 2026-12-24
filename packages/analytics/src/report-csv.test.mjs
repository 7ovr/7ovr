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
