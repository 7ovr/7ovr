import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Admin, AnalyticsLink } from "@7ovr/analytics/admin";
import { AdminProvider } from "@7ovr/ui/provider";
import {
  exportParams,
  endingYesterday,
  initial,
  loadReport,
  loadReportOrDefault,
  readLocation,
  reportParams,
  sortPaths,
  validCustomRange,
  viewUrl,
  visiblePaths,
} from "../../dist/admin/client.js";
import { PathsTable } from "../../dist/admin/paths-table.js";
import { TrafficChart, DailyTable, trafficDays } from "../../dist/admin/chart.js";

test("the dashboard opens with a branded, localized loading state", () => {
  const markup = renderToStaticMarkup(
    element(Admin, { brand: { name: "Tall Order", logoSrc: "/l.svg" } }),
  );
  assert.match(markup, /role="status"/);
  assert.match(markup, /alt="Tall Order"/);
  assert.match(markup, /visit statistics/);
  assert.match(
    renderToStaticMarkup(element(Admin, { defaultLanguage: "pl" })),
    /statystyki odwiedzin/,
  );
});

test("a hidden dashboard waits until visible and drops abandoned loads", async (t) => {
  const tab = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  globalThis.document = tab;
  t.after(() => {
    delete globalThis.document;
  });
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }));
  const controller = new AbortController();
  const cancelled = loadReport(initial, controller.signal);
  controller.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  const pending = loadReport(initial);
  assert.equal(fetch.mock.callCount(), 0);
  tab.visibilityState = "visible";
  tab.dispatchEvent(new Event("visibilitychange"));
  tab.dispatchEvent(new Event("visibilitychange"));
  await assert.rejects(pending, { status: 401 });
  assert.equal(fetch.mock.callCount(), 1);
});

test("dashboard URLs round-trip ranges, sorting and pages", () => {
  const base = new URL("https://example.test/admin/analytics?site=demo");
  assert.equal(viewUrl(base, initial).href, base.href);
  const view = {
    ...initial,
    range: "custom",
    from: "2026-01-01",
    to: "2026-01-31",
    sort: "path",
    direction: "asc",
    page: 3,
    pageSize: 50,
  };
  const url = viewUrl(base, view);
  assert.equal(
    url.search,
    "?site=demo&from=2026-01-01&to=2026-01-31&sort=path&direction=asc&pageSize=50&page=3",
  );
  assert.deepEqual(readLocation(url), view);
  assert.equal(
    viewUrl(new URL("https://example.test/x"), { ...initial, range: "7d" }, "/studio").href,
    "https://example.test/studio/analytics?range=7d",
  );
  assert.deepEqual(
    readLocation(
      new URL("https://e.test/?from=2026-02-30&to=2026-03-01&range=9d&pageSize=7&page=-1"),
    ),
    initial,
  );
  assert.equal(
    reportParams(view).toString(),
    "sort=path&direction=asc&page=3&pageSize=50&from=2026-01-01&to=2026-01-31",
  );
  assert.equal(
    reportParams(initial).toString(),
    "sort=views&direction=desc&page=1&pageSize=25&preset=30d",
  );
  assert.equal(readLocation(new URL("https://e.test/?range=yesterday")).range, "yesterday");
});

test("custom ranges stay inside retained history and end by today", () => {
  const bounds = { min: "2026-01-10", max: "2026-02-01" };
  assert.equal(validCustomRange("2026-01-10", "2026-02-01", bounds), true);
  assert.equal(validCustomRange("2026-01-09", "2026-02-01", bounds), false);
  assert.equal(validCustomRange("2026-01-10", "2026-02-02", bounds), false);
  assert.equal(validCustomRange("2026-01-20", "2026-01-19", bounds), false);
  assert.equal(validCustomRange("2026-01-09", "2026-02-02"), true);
});

test("small path lists sort and page locally", () => {
  const items = [
    { path: "/b", visitors: 2, views: 9 },
    { path: "/a", visitors: 2, views: 3 },
    { path: "/c", visitors: 5, views: 5 },
  ];
  assert.deepEqual(
    sortPaths(items, "visitors", "desc").map((i) => i.path),
    ["/c", "/b", "/a"],
  );
  assert.deepEqual(
    sortPaths(items, "views", "asc").map((i) => i.path),
    ["/a", "/c", "/b"],
  );
  assert.deepEqual(
    sortPaths(items, "path", "desc").map((i) => i.path),
    ["/c", "/b", "/a"],
  );
  const data = { paths: { items, total: 3, complete: true } };
  assert.deepEqual(
    visiblePaths(data, { ...initial, pageSize: 10, page: 1, sort: "path", direction: "asc" }).map(
      (i) => i.path,
    ),
    ["/a", "/b", "/c"],
  );
  const mixed = ["/p001", "/_under", "/P-upper"].map((path) => ({ path, visitors: 1, views: 1 }));
  assert.deepEqual(
    sortPaths(mixed, "path", "asc").map((i) => i.path),
    ["/P-upper", "/_under", "/p001"],
  );
  assert.deepEqual(
    sortPaths(mixed, "views", "desc").map((i) => i.path),
    ["/P-upper", "/_under", "/p001"],
  );
  const partial = { paths: { items: items.slice(0, 1), total: 900, complete: false } };
  assert.equal(visiblePaths(partial, { ...initial, page: 2 }).length, 1);
});

test("traffic displays range uniques without adding the daily counts and defers the chart and table", () => {
  const days = [
    { day: "2026-01-01", visitors: 3, views: 7 },
    { day: "2026-01-02", visitors: 2, views: 4 },
  ];
  const markup = renderToStaticMarkup(
    element(
      AdminProvider,
      { lang: "pl" },
      element(TrafficChart, {
        days,
        gaps: [],
        today: "2026-01-03",
        range: { from: "2026-01-01", to: "2026-01-02", clamped: false, preset: null },
        totals: { visitors: 4, views: 11 },
      }),
    ),
  );
  assert.match(markup, /Unikalni odwiedzający/);
  assert.match(markup, /Wyświetlenia stron/);
  assert.match(markup, /<dd[^>]*>4<\/dd>/);
  assert.match(markup, /<dd[^>]*>11<\/dd>/);
  assert.match(markup, /Tabela/);
  assert.doesNotMatch(markup, /<table/);
});

test("the accessible daily table shows zero and single-day values", () => {
  const markup = renderToStaticMarkup(
    element(
      AdminProvider,
      { lang: "en" },
      element(DailyTable, {
        days: [{ day: "2026-01-01", visitors: 0, views: 0 }],
      }),
    ),
  );
  assert.match(markup, /Daily traffic/);
  assert.match(markup, /Unique visitors/);
  assert.equal((markup.match(/>0<\/span>/g) ?? []).length, 2);
  assert.doesNotMatch(markup, /NaN|Infinity|Next page/);
});

test("daily reports start with the latest five days and scale bars to the entire range", () => {
  const days = Array.from({ length: 6 }, (_, index) => ({
    day: `2026-01-0${index + 1}`,
    visitors: index ? 1 : 4,
    views: index ? 4 : 8,
  }));
  const markup = renderToStaticMarkup(
    element(AdminProvider, { lang: "pl" }, element(DailyTable, { days })),
  );
  assert.deepEqual(
    [...markup.matchAll(/dateTime="([^"]+)"/gi)].map((m) => m[1]),
    days
      .slice(1)
      .reverse()
      .map((row) => row.day),
  );
  assert.match(markup, /aria-sort="descending"/);
  assert.match(markup, /width:25%/);
  assert.match(markup, /width:50%/);
  assert.match(markup, /1–5 z 6 dni/);
  assert.match(markup, /Następna strona/);
});

test("an empty range explains why and drops the table without rows", () => {
  const data = {
    range: { from: "2026-01-01", to: "2026-01-03", clamped: false },
    today: "2026-01-10",
    totals: { visitors: 0, views: 0 },
    days: [],
    gaps: [],
    paths: { items: [], total: 0, complete: true },
  };
  const paths = (view) =>
    renderToStaticMarkup(element(PathsTable, { data, view, onChange() {}, onExport() {} }));
  const empty = paths(initial);
  assert.match(empty, /data-slot="empty".*No pages viewed in this range/);
  assert.doesNotMatch(empty, /<table/);
  assert.match(paths({ ...initial, filter: "/x" }), /No matching pages.*Clear filter/);
  assert.match(
    renderToStaticMarkup(
      element(TrafficChart, {
        ...data,
        comparison: {
          status: "available",
          from: "2025-12-29",
          to: "2025-12-31",
          totals: { visitors: 0, views: 0 },
          gaps: [],
        },
      }),
    ),
    /data-slot="empty".*No page views recorded in this range/,
  );
});

test("the analytics link uses the configured workspace base", () => {
  const markup = renderToStaticMarkup(element(AnalyticsLink, { basePath: "/studio" }));
  assert.match(markup, /href="\/studio\/analytics"/);
});

test("a stale bookmarked range falls back to the default range once", async (t) => {
  const report = {
    auth: "analytics",
    enabled: true,
    timeZone: "UTC",
    today: "2026-12-15",
    retentionDays: 365,
    retainedFrom: "2025-12-16",
    range: { from: "2026-11-16", to: "2026-12-15", preset: "30d", clamped: false },
    totals: { visitors: 0, views: 0 },
    days: [],
    paths: { items: [], total: 0, complete: true },
    gaps: [],
    storage: { bytes: 0, allocatedBytes: 0, budgetBytes: 1, state: "ok" },
  };
  let status = 400;
  const fetch = t.mock.method(globalThis, "fetch", async (url) =>
    /from=|preset=yesterday/.test(String(url)) || status !== 400
      ? Response.json({ error: "invalid_request" }, { status })
      : Response.json(report),
  );
  const stale = {
    ...initial,
    range: "custom",
    from: "2020-01-01",
    to: "2020-01-31",
    sort: "path",
    page: 3,
  };
  const recovered = await loadReportOrDefault(stale);
  assert.deepEqual(recovered.view, { ...stale, range: "30d", from: "", to: "", page: 1 });
  assert.equal(recovered.data.range.preset, "30d");
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(await loadReportOrDefault(initial), { view: initial, data: report });
  assert.equal(fetch.mock.callCount(), 3);
  const yesterday = await loadReportOrDefault({ ...initial, range: "yesterday" });
  assert.equal(yesterday.view.range, "30d");
  assert.equal(fetch.mock.callCount(), 5);
  status = 503;
  await assert.rejects(loadReportOrDefault(stale), { status: 503 });
  assert.equal(fetch.mock.callCount(), 6);
  status = 400;
  fetch.mock.mockImplementation(async () =>
    Response.json({ error: "invalid_request" }, { status }),
  );
  await assert.rejects(loadReportOrDefault(stale), { status: 400 });
  await assert.rejects(loadReportOrDefault(initial), { status: 400 });
  assert.equal(fetch.mock.callCount(), 9);
});

test("daily reports distinguish a partial day from measured zero and preserve every cause", () => {
  const days = [
    { day: "2026-01-01", visitors: 0, views: 0 },
    { day: "2026-01-02", visitors: 1, views: 3 },
    { day: "2026-01-03", visitors: 0, views: 0 },
  ];
  const gaps = [
    { day: days[1].day, reason: "storage" },
    { day: days[1].day, reason: "overloaded" },
    { day: days[2].day, reason: "unavailable" },
  ];
  const points = trafficDays(days, gaps, (_, pl) => pl);
  assert.equal(points[0].gap, undefined);
  assert.equal(points[1].views, 3);
  assert.equal(points[1].gap, "Niepełne dane · limit miejsca, przeciążenie");
  const markup = renderToStaticMarkup(
    element(AdminProvider, { lang: "pl" }, element(DailyTable, { days: points })),
  );
  assert.equal((markup.match(/Niepełne dane/g) ?? []).length, 2);
  assert.match(markup, /niedostępna baza danych/);
});

test("completed comparisons show absolute and percentage change unless the baseline is zero", () => {
  const totals = { visitors: 120, views: 300 };
  const day = "2026-03-14";
  const comparison = {
    status: "available",
    from: "2026-03-01",
    to: "2026-03-07",
    totals: { visitors: 100, views: 300 },
    gaps: [],
  };
  const render = (overrides = {}, lang = "en") =>
    renderToStaticMarkup(
      element(
        AdminProvider,
        { lang },
        element(TrafficChart, {
          days: [{ day, ...totals }],
          totals,
          today: "2026-03-15",
          range: { from: "2026-03-08", to: day, clamped: false, preset: null },
          comparison,
          gaps: [],
          ...overrides,
        }),
      ),
    );
  const complete = render();
  assert.match(complete, /\+20 \(\+20%\)/);
  assert.match(complete, /0 \(0%\)/);
  assert.match(complete, /Previously 100/);
  assert.match(complete, /Previous period/);
  assert.match(render({}, "pl"), /Poprzednio 300/);
  const zero = render({ comparison: { ...comparison, totals: { visitors: 0, views: 0 } } });
  assert.match(zero, />\+120</);
  assert.match(zero, /No percentage is shown/);
  assert.doesNotMatch(complete, /Change hidden|No percentage/);
  assert.match(render({ today: day }), /while today is in progress/);
  assert.match(render({ range: { to: day, clamped: true } }), /range was shortened/);
  assert.match(
    render({ gaps: [{ day, reason: "storage" }] }, "pl"),
    /dane z części dni są niepełne/,
  );
  assert.doesNotMatch(zero, /metric-change[^>]*>[^<]*%|NaN|Infinity/);
  const tiny = render({
    totals: { visitors: 10001, views: 9999 },
    comparison: { ...comparison, totals: { visitors: 10000, views: 10000 } },
  });
  assert.match(tiny, /\+1 \(\+0\.01%\)/);
  assert.match(tiny, /-1 \(-0\.01%\)/);
  const decline = render({ totals: { visitors: 0, views: 0 } });
  assert.match(decline, /-100 \(-100%\)/);
  assert.doesNotMatch(decline, /Loading chart/);
  for (const partial of [
    { today: day },
    { range: { to: day, clamped: true } },
    { gaps: [{ day, reason: "storage" }] },
    { comparison: { ...comparison, gaps: [{ day: comparison.from, reason: "unavailable" }] } },
  ]) {
    const markup = render(partial);
    assert.match(markup, /Previously 100/);
    assert.doesNotMatch(markup, /metric-change/);
  }
  assert.doesNotMatch(render({ comparison: undefined }), /Previously|metric-change/);
});

test("ending yesterday preserves the period length and sort, and resets pagination", () => {
  const view = { ...initial, page: 2, sort: "path", direction: "asc" };
  const today = "2024-03-01";
  const data = { today, range: { from: "2024-02-24", to: today }, retainedFrom: "2024-02-23" };
  assert.deepEqual(endingYesterday(view, data), {
    ...view,
    range: "custom",
    from: "2024-02-23",
    to: "2024-02-29",
    page: 1,
  });
  assert.equal(endingYesterday(view, { ...data, retainedFrom: data.range.from }), null);
  assert.equal(endingYesterday(view, { ...data, today: "2024-03-02" }), null);
  assert.equal(
    endingYesterday(view, { ...data, range: { from: today, to: today } }).range,
    "yesterday",
  );
});

test("dashboard links sanitize page filters", () => {
  assert.equal(readLocation(new URL("https://e.test/?filter=a%09b")).filter, undefined);
  assert.equal(readLocation(new URL("https://e.test/?filter=%20offer%20")).filter, "offer");
});

test("export requests preserve custom bounds and resolve presets against the displayed day", () => {
  const preset = exportParams(
    { ...initial, range: "365d", page: 3, filter: "/info" },
    "2026-12-24",
  );
  assert.equal(preset.get("from"), "2025-12-25");
  assert.equal(preset.get("to"), "2026-12-24");
  assert.equal(preset.get("page"), "1");
  assert.equal(preset.get("filter"), "/info");
  const custom = exportParams(
    { ...initial, range: "custom", from: "2026-01-01", to: "2026-03-01" },
    "2026-12-24",
  );
  assert.equal(custom.get("from"), "2026-01-01");
  assert.equal(custom.get("to"), "2026-03-01");
});
