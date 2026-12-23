import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { connect } from "@7ovr/core/postgres";
import {
  bounded,
  createReportReader,
  migrate,
  recordView,
  refreshStatistics,
} from "../dist/postgres.js";

const database = process.env.CMS_TEST_DATABASE_URL;

test("regular views only touch the gap table when flushing a missed day", async () => {
  const calls = [];
  const client = { query: async (sql, values) => calls.push({ sql, values }) };
  const view = {
    day: "2026-01-02",
    path: "/",
    visitor: "id",
    digest: Buffer.alloc(32),
    grantedAt: 1,
    version: 2,
    expires: 3,
  };
  await recordView(client, [view], []);
  await recordView(client, [view], [["2026-01-01", "unavailable"]]);
  assert.equal(calls.length, 2);
  assert.doesNotMatch(calls[0].sql, /analytics_gaps|unnest/);
  assert.match(calls[1].sql, /INSERT INTO analytics_gaps/);
  assert.deepEqual(calls[1].values, [...calls[0].values, ["2026-01-01"], ["unavailable"]]);
  for (const { sql } of calls) assert.match(sql, /analytics_revoked/);
});

test("a skipped ANALYZE is not reported as refreshed and leaves no listeners on the shared client", async () => {
  const client = new EventEmitter();
  client.release = () => {};
  const pool = { connect: async () => client };
  for (const outcome of ["skipped", "failed", "refreshed"]) {
    client.query = async (sql) => {
      if (!sql.includes("ANALYZE analytics_daily")) return;
      if (outcome === "failed") throw new Error("cancelled");
      if (outcome === "skipped") client.emit("notice", { severity: "WARNING", code: "01000" });
    };
    assert.equal(await refreshStatistics(pool), outcome === "refreshed");
    assert.equal(client.listenerCount("notice"), 0);
  }
});

const request = {
  retainedFrom: "2025-01-01",
  from: "2026-01-01",
  to: "2026-01-31",
  sort: "views",
  direction: "desc",
  pageSize: 25,
  offset: 0,
  localLimit: 500,
  budgetBytes: 250 * 1048576,
};

test("a reader verifies snapshots and refreshes storage across four recent reports", async () => {
  const read = createReportReader();
  const tokens = [];
  let snapshot = "v1";
  const client = {
    async query(_sql, values) {
      const previous = values.at(-1);
      tokens.push(previous);
      const data =
        previous === snapshot
          ? null
          : {
              views: tokens.length,
              visitors: 1,
              days: [],
              path_total: 0,
              paths: [],
              gaps: [],
            };
      return { rows: [{ snapshot, data, allocated: 100, used: tokens.length }] };
    },
  };
  const initial = await read(client, request);
  const repeat = await read(client, request);
  assert.deepEqual(repeat.totals, initial.totals);
  assert.equal(repeat.storage.used, 2);
  snapshot = "v2";
  assert.equal((await read(client, request)).totals.views, 3);
  await read(client, { ...request, offset: 25 });
  await read(client, request);
  await createReportReader()(client, request);
  assert.deepEqual(tokens, [null, "v1", "v1", null, "v2", null]);
  for (const offset of [50, 75, 100, 0, 25]) await read(client, { ...request, offset });
  assert.deepEqual(tokens.slice(-5), [null, null, null, "v2", null]);
  await assert.rejects(
    read({ query: async () => ({ rows: [{ snapshot: "v3", data: null }] }) }, request),
    /Missing report/,
  );
});

test(
  "PostgreSQL skips aggregation for an unchanged snapshot and recalculates after commits",
  { skip: !database },
  async (t) => {
    const schema = "analytics_cache_" + randomBytes(8).toString("hex");
    const owner = connect(database);
    const url = new URL(database);
    url.searchParams.set("options", "-c search_path=" + schema);
    const pool = connect(url.href);
    const writer = connect(url.href);
    t.after(async () => {
      await Promise.all([pool.end(), writer.end()]);
      try {
        await owner.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      } finally {
        await owner.end();
      }
    });
    await owner.query("CREATE SCHEMA " + schema);
    await migrate(pool, { sharedAuth: true });
    const { rows } = await pool.query(
      `INSERT INTO analytics_paths(path) VALUES ('/'), ('/news') RETURNING current_date::text AS today`,
    );
    const today = rows[0].today;
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT current_date - (n % 3), 1 + n % 2, 1 + n % 2, gen_random_uuid() FROM generate_series(1, 30) n`,
    );
    const read = createReportReader();
    const range = {
      ...request,
      retainedFrom: addDay(today, -5),
      from: addDay(today, -2),
      to: today,
    };
    const readPair = (query = range) =>
      bounded(
        pool,
        Date.now() + 5000,
        async (client) => {
          await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
          const calculated = [];
          const observed = {
            query: async (sql, values) => {
              const result = await client.query(sql, values);
              calculated.push(result.rows[0].data !== null);
              return result;
            },
          };
          const first = await read(observed, query);
          await read(observed, { ...query, from: today });
          const repeat = await read(observed, query);
          assert.deepEqual(calculated, [true, true, false]);
          assert.deepEqual(repeat, first);
          return first;
        },
        { readOnly: true },
      );
    await pool.query(
      `INSERT INTO analytics_daily(day,views,path_id,visitor) VALUES(current_date-5,20,1,gen_random_uuid())`,
    );
    const first = await readPair();
    assert.deepEqual(first.comparison.totals, { visitors: 1, views: 20 });
    const short = await readPair({ ...range, retainedFrom: addDay(today, -4) });
    assert.equal(short.comparison.status, "retention");
    assert.deepEqual(first.totals, { visitors: 30, views: 45 });
    await writer.query("UPDATE analytics_daily SET views = views + 1");
    const updated = await readPair();
    assert.deepEqual(updated.totals, { visitors: 30, views: 75 });
    assert.deepEqual(updated.comparison.totals, { visitors: 1, views: 21 });
    await writer.query("CREATE TABLE unrelated_write (id int); DROP TABLE unrelated_write");
    await readPair();
  },
);

function addDay(day, days) {
  return new Date(Date.parse(day + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}
