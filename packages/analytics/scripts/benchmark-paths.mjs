import { createHash, randomBytes, randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { connect } from "@7ovr/core/postgres";

const database = process.argv[2] ?? process.env.ANALYTICS_BENCHMARK_DATABASE_URL;
if (!database) throw new Error("Usage: node scripts/benchmark-paths.mjs <disposable database URL>");
const days = Number(process.env.BENCHMARK_DAYS ?? 90);
const visitorsPerDay = Number(process.env.BENCHMARK_VISITORS ?? 3000);
const pathCount = Number(process.env.BENCHMARK_PATHS ?? 300);
const upserts = Number(process.env.BENCHMARK_UPSERTS ?? 20000);
const concurrency = 4;

const words = [
  "news",
  "about",
  "pricing",
  "contact",
  "case-study",
  "blog",
  "offer",
  "team",
  "guide",
];
const paths = Array.from({ length: pathCount }, (_, index) => {
  const locale = index % 3 === 0 ? "/en" : "";
  const slug = Array.from({ length: 1 + (index % 4) }, (_, n) => words[(index + n) % words.length]);
  return locale + "/" + slug.join("-") + "-" + index;
});
const pathIds = paths.map((path) =>
  createHash("sha256").update(path).digest().readBigInt64BE(0).toString(),
);

const designs = {
  inline: {
    schema: `CREATE TABLE daily (day date NOT NULL, views integer NOT NULL, path text NOT NULL,
      visitor uuid NOT NULL, PRIMARY KEY (day, path, visitor))`,
    load: `INSERT INTO daily SELECT s.day, s.views, p.path, s.visitor FROM bench_rows s
      JOIN bench_paths p ON p.position = s.path_index`,
    upsert: (day, index, visitor) => [
      `INSERT INTO daily(day,views,path,visitor) VALUES ($1,1,$2,$3)
       ON CONFLICT (day,path,visitor) DO UPDATE SET views=daily.views+1`,
      [day, paths[index], visitor],
    ],
    report: `WITH scoped AS (SELECT day, path, visitor, views FROM daily WHERE day BETWEEN $1 AND $2)
      SELECT (SELECT count(DISTINCT visitor) FROM scoped) AS visitors,
        (SELECT sum(views) FROM scoped) AS views,
        (SELECT json_agg(t) FROM (SELECT day, count(DISTINCT visitor), sum(views) FROM scoped GROUP BY day) t) AS days,
        (SELECT json_agg(t) FROM (SELECT path, count(DISTINCT visitor) AS visitors, sum(views) FROM scoped
          GROUP BY path ORDER BY visitors DESC, path LIMIT 25) t) AS paths`,
  },
  dictionary: {
    schema: `CREATE TABLE paths (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, path text NOT NULL UNIQUE);
      CREATE TABLE daily (day date NOT NULL, views integer NOT NULL, path_id integer NOT NULL,
      visitor uuid NOT NULL, PRIMARY KEY (day, path_id, visitor))`,
    load: `INSERT INTO paths(path) SELECT path FROM bench_paths ORDER BY position;
      INSERT INTO daily SELECT s.day, s.views, d.id, s.visitor FROM bench_rows s
      JOIN bench_paths p ON p.position = s.path_index JOIN paths d ON d.path = p.path`,
    upsert: (day, index, visitor) => [
      `WITH existing AS (SELECT id FROM paths WHERE path=$2),
       created AS (INSERT INTO paths(path) SELECT $2 WHERE NOT EXISTS (SELECT 1 FROM existing)
         ON CONFLICT (path) DO UPDATE SET path=excluded.path RETURNING id),
       target AS (SELECT id FROM existing UNION ALL SELECT id FROM created)
       INSERT INTO daily(day,views,path_id,visitor) SELECT $1,1,id,$3 FROM target
       ON CONFLICT (day,path_id,visitor) DO UPDATE SET views=daily.views+1`,
      [day, paths[index], visitor],
    ],
    report: `WITH scoped AS (SELECT day, path_id, visitor, views FROM daily WHERE day BETWEEN $1 AND $2)
      SELECT (SELECT count(DISTINCT visitor) FROM scoped) AS visitors,
        (SELECT sum(views) FROM scoped) AS views,
        (SELECT json_agg(t) FROM (SELECT day, count(DISTINCT visitor), sum(views) FROM scoped GROUP BY day) t) AS days,
        (SELECT json_agg(t) FROM (SELECT p.path, r.visitors, r.views FROM (SELECT path_id, count(DISTINCT visitor) AS visitors,
          sum(views) AS views FROM scoped GROUP BY path_id) r JOIN paths p ON p.id = r.path_id
          ORDER BY r.visitors DESC, p.path LIMIT 25) t) AS paths`,
  },
  hashed: {
    schema: `CREATE TABLE paths (id bigint PRIMARY KEY, path text NOT NULL);
      CREATE TABLE daily (day date NOT NULL, views integer NOT NULL, path_id bigint NOT NULL,
      visitor uuid NOT NULL, PRIMARY KEY (day, path_id, visitor))`,
    load: `INSERT INTO paths SELECT id, path FROM bench_paths;
      INSERT INTO daily SELECT s.day, s.views, p.id, s.visitor FROM bench_rows s
      JOIN bench_paths p ON p.position = s.path_index`,
    upsert: (day, index, visitor) => [
      `WITH known AS (INSERT INTO paths(id,path) VALUES ($4,$2) ON CONFLICT (id) DO NOTHING)
       INSERT INTO daily(day,views,path_id,visitor) VALUES ($1,1,$4,$3)
       ON CONFLICT (day,path_id,visitor) DO UPDATE SET views=daily.views+1`,
      [day, paths[index], visitor, pathIds[index]],
    ],
    report: `WITH scoped AS (SELECT day, path_id, visitor, views FROM daily WHERE day BETWEEN $1 AND $2)
      SELECT (SELECT count(DISTINCT visitor) FROM scoped) AS visitors,
        (SELECT sum(views) FROM scoped) AS views,
        (SELECT json_agg(t) FROM (SELECT day, count(DISTINCT visitor), sum(views) FROM scoped GROUP BY day) t) AS days,
        (SELECT json_agg(t) FROM (SELECT p.path, r.visitors, r.views FROM (SELECT path_id, count(DISTINCT visitor) AS visitors,
          sum(views) AS views FROM scoped GROUP BY path_id) r JOIN paths p ON p.id = r.path_id
          ORDER BY r.visitors DESC, p.path LIMIT 25) t) AS paths`,
  },
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const admin = connect(database);
const prefix = "analytics_bench_" + randomBytes(6).toString("hex");
const results = [];
try {
  await admin.query(`CREATE SCHEMA ${prefix}_data`);
  await admin.query(
    `CREATE TABLE ${prefix}_data.bench_paths (position integer, id bigint, path text)`,
  );
  await admin.query(
    `INSERT INTO ${prefix}_data.bench_paths SELECT n - 1, id::bigint, path
     FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS t(path, id, n)`,
    [paths, pathIds],
  );
  await admin.query(
    `CREATE TABLE ${prefix}_data.bench_rows AS
     SELECT DISTINCT ON (day, path_index, visitor) day, path_index, visitor, views FROM (
       SELECT (current_date - d) AS day, visitor,
         floor(power(random(), 2) * $3)::int AS path_index, 1 + floor(power(random(), 4) * 4)::int AS views
       FROM generate_series(1, $1) d
       CROSS JOIN LATERAL (SELECT gen_random_uuid() AS visitor FROM generate_series(1, $2)) v
       CROSS JOIN LATERAL generate_series(1, 1 + floor(random() * 3)::int) k
     ) rows`,
    [days, visitorsPerDay, pathCount],
  );
  const { rows: count } = await admin.query(
    `SELECT count(*)::int AS rows, sum(views)::int AS views FROM ${prefix}_data.bench_rows`,
  );
  console.log(
    `Dataset: ${count[0].rows} daily rows, ${count[0].views} views, ${days} days, ${pathCount} paths, average path ${Math.round(paths.join("").length / paths.length)} bytes`,
  );
  for (const [name, design] of Object.entries(designs)) {
    const schema = prefix + "_" + name;
    await admin.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(database);
    url.searchParams.set("options", `-c search_path=${schema},${prefix}_data`);
    const pool = connect(url.href);
    pool.options.max = concurrency;
    try {
      await pool.query(design.schema);
      let started = performance.now();
      await pool.query(design.load);
      const loadMs = performance.now() - started;
      await pool.query("VACUUM ANALYZE daily");
      const { rows: size } = await pool.query(
        `SELECT pg_total_relation_size('daily') + coalesce(pg_total_relation_size(to_regclass('paths')), 0) AS bytes`,
      );
      const today = new Date().toISOString().slice(0, 10);
      const latencies = [];
      let next = 0;
      started = performance.now();
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (next < upserts) {
            next++;
            const index = Math.floor(Math.random() ** 2 * pathCount);
            const visitor =
              Math.random() < 0.3
                ? "00000000-0000-4000-8000-00000000000" + (next % 10)
                : randomUUID();
            const [sql, values] = design.upsert(today, index, visitor);
            const begin = performance.now();
            await pool.query(sql, values);
            latencies.push(performance.now() - begin);
          }
        }),
      );
      const upsertSeconds = (performance.now() - started) / 1000;
      const reportTimes = [];
      for (let n = 0; n < 5; n++) {
        const begin = performance.now();
        await pool.query(design.report, [
          new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10),
          today,
        ]);
        reportTimes.push(performance.now() - begin);
      }
      results.push({
        design: name,
        "size MB": +(Number(size[0].bytes) / 1048576).toFixed(1),
        "bytes/row": Math.round(Number(size[0].bytes) / count[0].rows),
        "load s": +(loadMs / 1000).toFixed(1),
        "upserts/s": Math.round(upserts / upsertSeconds),
        "p50 ms": +median(latencies).toFixed(2),
        "p99 ms": +latencies.sort((a, b) => a - b)[Math.floor(latencies.length * 0.99)].toFixed(2),
        "30-day report ms": Math.round(median(reportTimes)),
      });
    } finally {
      await pool.end();
    }
  }
  console.table(results);
} finally {
  for (const name of [...Object.keys(designs), "data"])
    await admin.query(`DROP SCHEMA IF EXISTS ${prefix}_${name} CASCADE`);
  await admin.end();
}
