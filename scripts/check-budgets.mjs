import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { reportCsv } from "../packages/analytics/dist/report-csv.js";

function measure(name, files, limit) {
  const bytes = gzipSync(Buffer.concat(files.map((path) => readFileSync(path)))).length;
  console.log(name, bytes, "gzip bytes, budget", limit);
  assert.ok(bytes <= limit && bytes > 100, name + " exceeded the gzip budget or is missing");
}
for (const [pkg, js, css] of [
  ["analytics", 17500, 20000],
  ["crm", 26000, 21000],
  ["cms", 79000, 23000],
  ["ui", 27500, 19000],
]) {
  const dir = "packages/" + pkg + "/dist/" + (pkg === "ui" ? "" : "admin/");
  const files = readdirSync(dir, { recursive: true }).sort();
  for (const [suffix, limit] of [
    [".js", js],
    [".css", css],
  ])
    measure(
      pkg + " admin " + suffix,
      files.filter((file) => file.endsWith(suffix)).map((file) => dir + file),
      limit,
    );
}
for (const [file, limit] of [
  ["client.js", 2700],
  ["react/index.js", 3200],
  ["react/consent.css", 2150],
])
  measure(file, ["packages/analytics/dist/" + file], limit);
const totals = { visitors: 1, views: 2 };
const range = { from: "2026-01-01", to: "2026-01-30" };
const items = Array.from({ length: 5000 }, (_, i) => ({
  path: "/test/" + i,
  ...totals,
  previous: totals,
}));
const report = {
  range,
  today: "2026-02-01",
  timeZone: "UTC",
  totals,
  gaps: [],
  days: [],
  paths: { complete: true, total: items.length, items },
  comparison: { status: "available", from: "2025-12-02", to: "2025-12-31", gaps: [], totals },
};
const samples = [];
for (let i = 0; i < 5; i++) {
  const start = performance.now();
  const csv = reportCsv(report);
  samples.push(performance.now() - start);
  assert.equal(csv.trimEnd().split("\r\n").length, 5002);
}
const median = samples.sort((a, b) => a - b)[2];
console.log("5,000-page CSV median", Math.round(median), "ms");
assert.ok(median < 1000, "CSV export exceeded one second");
