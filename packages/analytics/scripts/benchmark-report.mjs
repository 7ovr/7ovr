import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { connect } from "@7ovr/core/postgres";
import {
  bounded,
  createReportReader,
  migrate,
  recordView,
  visitorDigest,
} from "../dist/postgres.js";

const database = process.argv[2] ?? process.env.ANALYTICS_BENCHMARK_DATABASE_URL;
if (!database)
  throw new Error("Usage: node scripts/benchmark-report.mjs <disposable database URL>");
const days = Number(process.env.BENCHMARK_DAYS ?? 730);
const visitorsPerDay = Number(process.env.BENCHMARK_VISITORS ?? 1500);
const pathCount = Number(process.env.BENCHMARK_PATHS ?? 300);
const upserts = Number(process.env.BENCHMARK_UPSERTS ?? 4000);
const ranges = [1, 7, 30, 90, 365].filter((range) => range <= days);
const concurrency = 4;
const reportDeadlineMs = 5000;

const localLimit = 500;
const referenceReport = `WITH scoped AS (
  SELECT day, path_id, visitor, views FROM analytics_daily WHERE day BETWEEN $1::date AND $2::date
), per_day AS (
  SELECT day, count(DISTINCT visitor)::int AS visitors, sum(views)::float8 AS views FROM scoped GROUP BY day
), per_path AS (
  SELECT path_id, count(DISTINCT visitor)::int AS visitors, sum(views)::float8 AS views FROM scoped GROUP BY path_id
)
SELECT (SELECT count(DISTINCT visitor) FROM scoped)::int AS visitors,
  (SELECT coalesce(sum(views), 0) FROM scoped)::float8 AS views,
  (SELECT json_agg(json_build_object('day', to_char(g.day, 'YYYY-MM-DD'),
     'visitors', coalesce(d.visitors, 0), 'views', coalesce(d.views, 0)) ORDER BY g.day)
   FROM generate_series($1::date, $2::date, interval '1 day') g(day)
   LEFT JOIN per_day d ON d.day = g.day::date) AS days,
  (SELECT count(*) FROM per_path)::int AS path_total,
  (SELECT coalesce(json_agg(json_build_object('path', p.path, 'visitors', r.visitors, 'views', r.views)
     ORDER BY r.views DESC, r.visitors DESC, p.path COLLATE "C"), '[]')
   FROM per_path r JOIN analytics_paths p ON p.id = r.path_id) AS paths`;

function verify(label, shipped, expected) {
  assert.deepEqual(
    shipped.totals,
    { visitors: expected.visitors, views: expected.views },
    label + ": range totals",
  );
  assert.deepEqual(shipped.days, expected.days, label + ": daily counts");
  assert.equal(shipped.paths.total, expected.path_total, label + ": path count");
  assert.equal(shipped.paths.complete, expected.path_total <= localLimit, label + ": completeness");
  assert.equal(
    shipped.paths.items.length,
    expected.path_total <= localLimit ? expected.path_total : Math.min(25, expected.path_total),
    label + ": page size",
  );
  assert.deepEqual(
    shipped.paths.items,
    expected.paths.slice(0, shipped.paths.items.length),
    label + ": per-page counts",
  );
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function percentile(values, share) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
}

async function timed(task, runs = 3) {
  const times = [];
  let result;
  for (let run = 0; run < runs; run++) {
    const started = performance.now();
    result = await task();
    times.push(performance.now() - started);
  }
  return { ms: median(times), result };
}

const schema = "analytics_report_bench_" + randomBytes(6).toString("hex");
const admin = connect(database);
const url = new URL(database);
url.searchParams.set("options", "-c search_path=" + schema);
const pool = connect(url.href);
pool.options.max = concurrency + 1;
try {
  await admin.query(`CREATE SCHEMA ${schema}`);
  await migrate(pool, { sharedAuth: true });
  await pool.query(
    `INSERT INTO analytics_paths(path) SELECT '/page-' || n FROM generate_series(1, $1) n`,
    [pathCount],
  );
  let started = performance.now();
  await pool.query(
    `INSERT INTO analytics_daily(day, views, path_id, visitor, granted_at, consent_version)
     SELECT DISTINCT ON (day, path_id, visitor) day, views, path_id, visitor, day::timestamptz AS granted_at, 1 FROM (
       SELECT (now() AT TIME ZONE 'UTC')::date - d AS day, 1 + floor(power(random(), 4) * 4)::int AS views,
         1 + floor(power(random(), 2) * $3)::int AS path_id,
         CASE WHEN random() < 0.3
           THEN ('00000000-0000-4000-8000-' || lpad(floor(random() * $2 * 7)::text, 12, '0'))::uuid
           ELSE gen_random_uuid() END AS visitor
       FROM generate_series(0, $1 - 1) d, generate_series(1, $2 * 2) k
     ) generated`,
    [days, visitorsPerDay, pathCount],
  );
  const loadSeconds = (performance.now() - started) / 1000;
  await pool.query("VACUUM ANALYZE analytics_daily");
  const { rows } = await pool.query(
    "SELECT count(*)::int AS rows, sum(views)::float8 AS views FROM analytics_daily",
  );
  const today = new Date().toISOString().slice(0, 10);
  const dayBefore = (offset) =>
    new Date(Date.parse(today) - offset * 86400000).toISOString().slice(0, 10);
  const retainedFrom = dayBefore(days - 1);
  const { storage } = await bounded(
    pool,
    Date.now() + 10000,
    (client) =>
      createReportReader()(client, {
        retainedFrom,
        from: today,
        to: today,
        sort: "views",
        direction: "desc",
        pageSize: 25,
        offset: 0,
        localLimit,
        budgetBytes: 250 * 1048576,
      }),
    { readOnly: true },
  );
  console.log(
    `Dataset: ${rows[0].rows} daily rows, ${rows[0].views} views, ${days} days, ${pathCount} paths, loaded in ${loadSeconds.toFixed(1)} s`,
  );
  console.log(
    `Storage: ${(storage.allocated / 1048576).toFixed(1)} MB allocated, ${Math.round(storage.allocated / rows[0].rows)} bytes per row, estimate ${(storage.used / 1048576).toFixed(1)} MB at the default budget`,
  );
  const report = [];
  const windows = [
    ...ranges.map((range) => ({ label: range + " days", from: dayBefore(range - 1), to: today })),
    ...(days > 45
      ? [{ label: "custom 45 to 13 days ago", from: dayBefore(45), to: dayBefore(13) }]
      : []),
  ];
  for (const { label, from, to } of windows) {
    const { rows: scoped } = await pool.query(
      "SELECT count(*)::int AS rows FROM analytics_daily WHERE day BETWEEN $1 AND $2",
      [from, to],
    );
    const run = (readReport, start = from, cutoff = retainedFrom, options = {}) =>
      bounded(
        pool,
        Date.now() + reportDeadlineMs,
        (client) =>
          readReport(client, {
            retainedFrom: cutoff,
            from: start,
            to,
            sort: "views",
            direction: "desc",
            pageSize: 25,
            offset: 0,
            localLimit,
            budgetBytes: 250 * 1048576,
            ...options,
          }),
        { readOnly: true },
      );
    const currentOnly = await timed(() => run(createReportReader(), from, from));
    assert.deepEqual(currentOnly.result.comparison, { status: "retention" });
    const shipped = await timed(() => run(createReportReader()));
    const compared = await timed(() =>
      run(createReportReader(), from, retainedFrom, { comparePages: true }),
    );
    const exported = await timed(() =>
      run(createReportReader(), from, retainedFrom, {
        comparePages: true,
        filter: "/",
        localLimit: 5000,
      }),
    );
    assert.deepEqual(compared.result.totals, exported.result.totals);
    const readAgain = createReportReader();
    await run(readAgain);
    const repeat = await timed(() => run(readAgain), 9);
    assert.deepEqual(repeat.result, shipped.result);
    // Measure the cost of returning to a range after looking at the last day.
    // Only the return trip is timed. Writes can invalidate the saved snapshot.
    const revisits = [];
    if (from !== to) {
      for (let i = 0; i < 3; i++) {
        await run(readAgain, to);
        const revisit = await timed(() => run(readAgain), 1);
        assert.deepEqual(revisit.result, shipped.result);
        revisits.push(revisit.ms);
      }
    }
    const reference = await timed(() => pool.query(referenceReport, [from, to]));
    verify(label, shipped.result, reference.result.rows[0]);
    verify(label, currentOnly.result, reference.result.rows[0]);
    const prior = await pool.query(
      `WITH dates AS (SELECT $1::date - ($2::date - $1::date + 1) AS first, $1::date-1 AS last)
       SELECT to_char(first,'YYYY-MM-DD') AS "from",to_char(last,'YYYY-MM-DD') AS "to",
         (SELECT count(DISTINCT visitor)::int FROM analytics_daily WHERE day BETWEEN first AND last) AS visitors,
         (SELECT coalesce(sum(views),0)::float8 FROM analytics_daily WHERE day BETWEEN first AND last) AS views
       FROM dates`,
      [from, to],
    );
    const { from: priorFrom, to: priorTo, visitors, views } = prior.rows[0];
    assert.deepEqual(
      shipped.result.comparison,
      priorFrom < retainedFrom
        ? { status: "retention" }
        : {
            status: "available",
            from: priorFrom,
            to: priorTo,
            totals: { visitors, views },
            gaps: [],
          },
      label + ": previous period",
    );
    report.push({
      range: label,
      "current rows": scoped[0].rows,
      "prior visitors": shipped.result.comparison.totals?.visitors ?? null,
      "current only ms": +currentOnly.ms.toFixed(2),
      "unique visitors": shipped.result.totals.visitors,
      "first ms": +shipped.ms.toFixed(2),
      "repeat ms": +repeat.ms.toFixed(2),
      "revisit ms": revisits.length ? +median(revisits).toFixed(2) : null,
      "repeat speedup": +(shipped.ms / repeat.ms).toFixed(1),
      "reference ms": +reference.ms.toFixed(2),
      "compare ms": +compared.ms.toFixed(2),
      "export ms": +exported.ms.toFixed(2),
      "within 5 s": Math.max(shipped.ms, compared.ms, exported.ms) < reportDeadlineMs,
    });
  }
  console.table(report);
  assert.ok(
    report.every((row) => row["within 5 s"]),
    "Report exceeded the five-second budget",
  );

  const ingestion = [];
  const writeBatch = (views) =>
    bounded(pool, Date.now() + 2000, (client) => recordView(client, views, []), {
      visitorLock: () => views.map((view) => view.digest),
    });
  const input = Array.from({ length: upserts }, (_, i) => {
    const visitor =
      Math.random() < 0.3 ? "00000000-0000-4000-8000-00000000000" + (i % 10) : randomUUID();
    const grantedAt = Math.floor(Date.now() / 1000);
    return {
      day: today,
      path: "/page-" + (1 + Math.floor(Math.random() ** 2 * pathCount)),
      visitor,
      digest: visitorDigest(visitor),
      grantedAt,
      version: 1,
      expires: grantedAt + 86400,
    };
  });
  for (const [mode, batchSize, write] of [
    ["bounded transaction", 1, writeBatch],
    ["full batches", concurrency, writeBatch],
    [
      "single statement",
      1,
      async (views) => {
        const client = await pool.connect();
        try {
          await recordView(client, views, []);
        } finally {
          client.release();
        }
      },
    ],
  ]) {
    const latencies = [];
    let next = 0;
    const begun = performance.now();
    await Promise.all(
      Array.from({ length: concurrency / batchSize }, async () => {
        while (next < upserts) {
          const batch = input.slice(next, next + batchSize);
          next += batch.length;
          const begin = performance.now();
          await write(batch);
          latencies.push(performance.now() - begin);
        }
      }),
    );
    ingestion.push({
      mode,
      transactions: latencies.length,
      "views/s": Math.round(upserts / ((performance.now() - begun) / 1000)),
      "p50 ms": +median(latencies).toFixed(2),
      "p99 ms": +percentile(latencies, 0.99).toFixed(2),
    });
    const total = await pool.query("SELECT sum(views)::float8 AS views FROM analytics_daily");
    assert.equal(total.rows[0].views, rows[0].views + ingestion.length * upserts);
  }
  console.table(ingestion);
} finally {
  await pool.end();
  await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.end();
}
