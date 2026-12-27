import { createHash } from "node:crypto";
import type { Grant } from "@/signing";
import { adminMigration } from "@7ovr/core/auth";
import {
  openDatabase,
  runMigrations,
  type Migration,
  type Pool,
  type PoolClient,
} from "@7ovr/core/postgres";
import { previousPeriod } from "@/day";
import type { Comparison, Direction, GapReason, SortColumn } from "@/contract";
import type { HoldWork } from "@/work";

export const migrations: readonly Migration[] = [
  {
    name: "001-page-views.sql",
    sql: `CREATE TABLE analytics_paths (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  path text NOT NULL UNIQUE CHECK (left(path, 1) = '/' AND octet_length(path) <= 512)
);
CREATE TABLE analytics_daily (
  day date NOT NULL,
  views integer NOT NULL CHECK (views > 0),
  path_id integer NOT NULL,
  visitor uuid NOT NULL,
  PRIMARY KEY (day, path_id, visitor)
);
CREATE TABLE analytics_gaps (
  day date NOT NULL,
  reason text NOT NULL CHECK (reason IN ('overloaded', 'unavailable', 'storage')),
  PRIMARY KEY (day, reason)
);`,
  },
  {
    name: "002-consent.sql",
    sql: `ALTER TABLE analytics_daily
      ADD COLUMN granted_at timestamptz,
      ADD COLUMN consent_version integer;
    CREATE TABLE analytics_revoked (
      digest bytea PRIMARY KEY,
      expires_at timestamptz NOT NULL
    );
    CREATE INDEX analytics_revoked_expiry ON analytics_revoked(expires_at);`,
  },
];

export async function migrate(
  source: string | Pool,
  options: { sharedAuth?: boolean; progress?: (message: string) => void } = {},
) {
  const { pool, close } = openDatabase(source);
  try {
    await runMigrations(pool, "analytics", migrations, options.progress);
    if (!options.sharedAuth)
      await runMigrations(pool, "analytics_auth", [adminMigration("analytics")]);
  } finally {
    await close();
  }
}

export class DeadlineError extends Error {
  constructor() {
    super("Analytics database deadline exceeded");
  }
}

const minimumStatementMs = 50;
const unresponsiveGraceMs = 1000;

export function within<T>(work: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError()), Math.max(0, deadline - Date.now()));
  });
  return Promise.race([work, expired]).finally(() => clearTimeout(timer));
}

export function acquire(pool: Pool, deadline: number, hold?: HoldWork): Promise<PoolClient> {
  if (deadline - Date.now() < minimumStatementMs) return Promise.reject(new DeadlineError());
  const pending = pool.connect();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DeadlineError()), Math.max(0, deadline - Date.now()));
  });
  return Promise.race([pending, expired]).then(
    (client) => {
      clearTimeout(timer);
      return client;
    },
    (error: unknown) => {
      clearTimeout(timer);
      // pg cannot cancel pool.connect(). Keep the slot until the late checkout is returned.
      const cleanup = pending.then(
        (late) => late.release(),
        () => {},
      );
      hold?.(cleanup);
      throw error;
    },
  );
}

export interface BoundedOptions {
  hold?: HoldWork;
  readOnly?: boolean;
  visitorLock?: { digest: Buffer; exclusive?: boolean } | (() => readonly Buffer[]);
}

function lockVisitors(lock: NonNullable<BoundedOptions["visitorLock"]>) {
  if (typeof lock !== "function")
    return `; SELECT pg_advisory_xact_lock${lock.exclusive ? "" : "_shared"}(715721, ${lock.digest.readInt32BE()})`;
  const keys = [...new Set(lock().map((digest) => digest.readInt32BE()))].sort((a, b) => a - b);
  if (keys.length === 1) return `; SELECT pg_advisory_xact_lock_shared(715721, ${keys[0]})`;
  return `; SELECT pg_advisory_xact_lock_shared(715721, id) FROM unnest(ARRAY[${keys.join(",")}]::int[]) AS locks(id)`;
}

export async function bounded<T>(
  pool: Pool,
  deadline: number,
  work: (client: PoolClient) => Promise<T>,
  { readOnly = false, hold, visitorLock }: BoundedOptions = {},
): Promise<T> {
  const client = await acquire(pool, deadline, hold);
  const statementMs = Math.floor(deadline - Date.now());
  if (!Number.isSafeInteger(statementMs) || statementMs < minimumStatementMs) {
    client.release();
    throw new DeadlineError();
  }
  let released = false;
  function release(discard: boolean) {
    if (released) return;
    released = true;
    client.release(discard);
  }
  const transaction = (async () => {
    let discard = false;
    try {
      const isolation = visitorLock ? " ISOLATION LEVEL READ COMMITTED" : "";
      const lock = visitorLock ? lockVisitors(visitorLock) : "";
      await client.query(
        `BEGIN${isolation}${readOnly ? " READ ONLY" : ""}; SET LOCAL statement_timeout = ${statementMs}${lock}`,
      );
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      if (!released)
        try {
          await client.query("ROLLBACK");
        } catch {
          discard = true;
        }
      throw error;
    } finally {
      release(discard);
    }
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unresponsive = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      release(true);
      reject(new DeadlineError());
    }, statementMs + unresponsiveGraceMs);
  });
  try {
    return await Promise.race([transaction, unresponsive]);
  } finally {
    clearTimeout(timer);
    transaction.catch(() => {});
  }
}

export type Gap = readonly [day: string, reason: GapReason];

function gapColumns(gaps: readonly Gap[]) {
  return [gaps.map(([day]) => day), gaps.map(([, reason]) => reason)];
}

const insertGaps = (includeStorage: boolean) => `gaps AS (
  INSERT INTO analytics_gaps(day, reason)
  SELECT * FROM unnest($8::date[], $9::text[])
  ${includeStorage ? "UNION ALL SELECT $1::date, 'storage' FROM measured WHERE used >= $10::float8" : ""}
  ON CONFLICT DO NOTHING
)`;

export function visitorDigest(visitor: string) {
  return createHash("sha256").update(visitor).digest();
}

export async function eraseVisitor(pool: Pool, grant: Grant, hold: HoldWork) {
  const digest = visitorDigest(grant.visitor);
  return bounded(
    pool,
    Date.now() + 7500,
    async (client) => {
      // A lost response can be retried without another scan. The marker and
      // deletion commit together, even when withdrawal wins the first-view race.
      const marker = await client.query(
        "INSERT INTO analytics_revoked (digest, expires_at) VALUES ($1,to_timestamp($2)) ON CONFLICT DO NOTHING",
        [digest, grant.expires],
      );
      if (marker.rowCount)
        await client.query("DELETE FROM analytics_daily WHERE visitor=$1", [grant.visitor]);
    },
    { hold, visitorLock: { digest, exclusive: true } },
  );
}

export interface View extends Grant {
  day: string;
  path: string;
  digest: Buffer;
}

function viewParams(view: View) {
  return [
    view.day,
    view.path,
    view.visitor,
    view.digest,
    view.grantedAt,
    view.version,
    view.expires,
  ];
}

const permitted =
  "clock_timestamp() < to_timestamp($7) AND NOT EXISTS (SELECT 1 FROM analytics_revoked WHERE digest=$4)";

const resolvePath = (allowed: string) => `existing AS (
  SELECT id FROM analytics_paths WHERE path = $2 AND ${allowed}
), created AS (
  INSERT INTO analytics_paths(path) SELECT $2 WHERE ${allowed} AND NOT EXISTS (SELECT 1 FROM existing)
  ON CONFLICT (path) DO UPDATE SET path = excluded.path RETURNING id
)`;

const upsert = `INSERT INTO analytics_daily AS daily (day, views, path_id, visitor, granted_at, consent_version)
SELECT $1::date, 1, id, $3::uuid, to_timestamp($5), $6::int FROM (SELECT id FROM existing UNION ALL SELECT id FROM created) target
ON CONFLICT (day, path_id, visitor) DO UPDATE SET views = daily.views + 1,
  granted_at = excluded.granted_at, consent_version = excluded.consent_version
WHERE daily.views < 2147483647`;

const resolveBatch = (checkStorage: boolean) => `allowed AS MATERIALIZED (
  SELECT path, visitor, granted_at, version
  FROM unnest($2::text[], $3::uuid[], $4::bytea[], $5::bigint[], $6::int[], $7::bigint[])
    AS v(path, visitor, digest, granted_at, version, expires)
  WHERE clock_timestamp() < to_timestamp(v.expires)
    AND NOT EXISTS (SELECT 1 FROM analytics_revoked r WHERE r.digest = v.digest)
    ${checkStorage ? "AND (SELECT used < $10::float8 FROM measured)" : ""}
), paths AS (
  SELECT DISTINCT path FROM allowed
), existing AS (
  SELECT p.path, p.id FROM analytics_paths p JOIN paths USING (path)
), created AS (
  INSERT INTO analytics_paths(path)
  SELECT path FROM paths WHERE NOT EXISTS (SELECT 1 FROM existing e WHERE e.path = paths.path)
  ORDER BY path
  ON CONFLICT (path) DO UPDATE SET path = excluded.path RETURNING path, id
)`;

const batchUpsert = `INSERT INTO analytics_daily AS daily (day, views, path_id, visitor, granted_at, consent_version)
SELECT $1::date, count(*)::int, id, visitor, to_timestamp(max(granted_at)), version
FROM allowed JOIN (SELECT * FROM existing UNION ALL SELECT * FROM created) AS resolved USING (path)
GROUP BY id, visitor, version ORDER BY id, visitor
ON CONFLICT (day, path_id, visitor) DO UPDATE
SET views = least(2147483647, daily.views::bigint + excluded.views),
  granted_at = excluded.granted_at, consent_version = excluded.consent_version
WHERE daily.views < 2147483647`;

function prepareWrite(
  views: readonly View[],
  checkStorage: boolean,
): {
  paths: string;
  insert: string;
  values: unknown[];
} {
  const first = views[0]!;
  if (views.length === 1) {
    const guard = checkStorage ? " AND (SELECT used < $10::float8 FROM measured)" : "";
    return { paths: resolvePath(permitted + guard), insert: upsert, values: viewParams(first) };
  }
  const values = [
    first.day,
    views.map((view) => view.path),
    views.map((view) => view.visitor),
    views.map((view) => view.digest),
    views.map((view) => view.grantedAt),
    views.map((view) => view.version),
    views.map((view) => view.expires),
  ];
  return { paths: resolveBatch(checkStorage), insert: batchUpsert, values };
}

export async function recordView(client: PoolClient, views: readonly View[], gaps: readonly Gap[]) {
  const { paths, insert, values } = prepareWrite(views, false);
  const write = `${paths} ${insert}`;
  if (!gaps.length) {
    await client.query(`WITH ${write}`, values);
    return;
  }
  await client.query(`WITH ${insertGaps(false)}, ${write}`, [...values, ...gapColumns(gaps)]);
}

export const estimatedRowBytes = 126;
export const nearBudget = 0.8;

const measured = (budget: string) => `sizes AS MATERIALIZED (
  SELECT pg_total_relation_size('analytics_daily'::regclass)::float8 AS daily,
    (pg_total_relation_size('analytics_paths'::regclass)
      + pg_total_relation_size('analytics_gaps'::regclass) + pg_total_relation_size('analytics_revoked'::regclass))::float8 AS other
), measured AS (
  SELECT daily + other AS allocated, CASE WHEN daily + other < ${budget}::float8 * ${nearBudget}
    THEN daily + other ELSE other + least(daily, ${estimatedRowBytes} *
      (SELECT CASE WHEN c.reltuples < 0 THEN 'Infinity'::float8
        ELSE greatest(pg_stat_get_live_tuples(c.oid)::float8, c.reltuples::float8) END
       FROM pg_class c WHERE c.oid = 'analytics_daily'::regclass)) END AS used
  FROM sizes
)`;

export interface StorageMeasurement {
  allocated: number;
  used: number;
}

export async function recordMeasuredView(
  client: PoolClient,
  views: readonly View[],
  gaps: readonly Gap[],
  budgetBytes: number,
): Promise<StorageMeasurement> {
  const { paths, insert, values } = prepareWrite(views, true);
  const { rows } = await client.query<StorageMeasurement>(
    `WITH ${measured("$10")}, ${insertGaps(true)},
${paths}, recorded AS (${insert})
SELECT allocated, used FROM measured`,
    [...values, ...gapColumns(gaps), budgetBytes],
  );
  const row = rows[0];
  if (!row) throw new Error("Missing storage measurement");
  return row;
}

const orders = {
  visitors: (d: string) => `r.visitors ${d}, r.views ${d}, r.path COLLATE "C"`,
  views: (d: string) => `r.views ${d}, r.visitors ${d}, r.path COLLATE "C"`,
  path: (d: string) => `r.path COLLATE "C" ${d}`,
} satisfies Record<SortColumn, (direction: string) => string>;

export interface ReportRequest {
  filter?: string | undefined;
  comparePages?: boolean;
  retainedFrom: string;
  from: string;
  to: string;
  sort: SortColumn;
  direction: Direction;
  pageSize: number;
  offset: number;
  localLimit: number;
  budgetBytes: number;
}

interface ReportRow {
  visitors: number;
  views: number;
  days: { day: string; visitors: number; views: number }[];
  prior: { visitors: number; views: number; gaps: ReportRow["gaps"] } | null;
  path_total: number;
  paths: {
    path: string;
    visitors: number;
    views: number;
    previous?: { visitors: number; views: number };
  }[];
  gaps: { day: string; reason: GapReason }[];
}

interface SavedReport {
  snapshot: string;
  data: ReportRow;
}

interface ReportResult extends StorageMeasurement {
  snapshot: string | null;
  data: ReportRow | null;
}

function pathSearch(filter = "") {
  const decoded = filter.normalize("NFC").replace(/(?:%[89a-f][\da-f])+/gi, (part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  const encoded = (text: string) => text.replace(/\P{ASCII}+/gu, encodeURIComponent).toLowerCase();
  const needle = encoded(Array.from(decoded, (letter) => letter.toLowerCase()).join(""));
  let column = "lower(p.path)";
  const pairs: string[] = [];
  if (needle.length <= 512) {
    for (const letter of new Set(decoded.match(/\P{ASCII}/gu))) {
      const upper = letter.toUpperCase();
      const lower = letter.toLowerCase();
      if (upper === lower || upper.toLowerCase() !== lower) continue;
      const start = 11 + pairs.length;
      column = "replace(" + column + ",$" + start + ",$" + (start + 1) + ")";
      pairs.push(encoded(upper), encoded(lower));
    }
  }
  return { column, values: [needle || null, ...pairs] };
}

export function createReportReader() {
  // Keep a few recent ranges for comparisons. PostgreSQL still validates every reuse.
  const recent = new Map<string, SavedReport>();
  return async (client: PoolClient, request: ReportRequest) => {
    const period = previousPeriod(request, request.retainedFrom);
    const key = JSON.stringify(request);
    const previous = recent.get(key);
    const compare = period && request.comparePages;
    const search = pathSearch(request.filter);
    const order = orders[request.sort](request.direction === "asc" ? "ASC" : "DESC");
    const { rows } = await client.query<ReportResult>(
      `WITH version AS MATERIALIZED (
  SELECT CASE WHEN NOT pg_is_in_recovery() THEN json_build_array(
    pg_current_snapshot()::text, pg_postmaster_start_time(), current_database(), current_user,
    'analytics_daily'::regclass::oid, 'analytics_paths'::regclass::oid, 'analytics_gaps'::regclass::oid
  )::text END AS snapshot
), grouped AS MATERIALIZED (
  SELECT day, path_id, grouping(day, path_id) AS level,
    count(DISTINCT visitor)::int AS visitors, coalesce(sum(views), 0)::float8 AS views
  FROM analytics_daily WHERE day BETWEEN $1::date AND $2::date
  GROUP BY GROUPING SETS ((), (day), (path_id))
), per_path AS (
  SELECT path_id, visitors, views FROM grouped WHERE level = 2
), ${
        compare
          ? `prior_paths AS (
  SELECT path_id,count(DISTINCT visitor)::int AS visitors,sum(views)::float8 AS views
  FROM analytics_daily WHERE day >= $7::date AND day < $1::date
    AND EXISTS (SELECT 1 FROM analytics_daily WHERE day BETWEEN $8::date AND $7::date)
  GROUP BY path_id
), combined AS (
  SELECT path_id,coalesce(c.visitors,0) AS visitors,coalesce(c.views,0) AS views,
    json_build_object('visitors',coalesce(b.visitors,0),'views',coalesce(b.views,0)) AS previous
  FROM per_path c FULL JOIN prior_paths b USING(path_id)
),`
          : ""
      } matched AS (
  SELECT r.*,p.path FROM ${compare ? "combined" : "per_path"} r JOIN analytics_paths p ON p.id=r.path_id
  WHERE $10::text IS NULL OR strpos(${search.column},$10)>0
), path_count AS (
  SELECT count(*)::int AS total FROM matched
), ranked AS (
  SELECT row_number() OVER (ORDER BY ${order}) AS position,r.*
  FROM matched r
  ORDER BY ${order}
  LIMIT CASE WHEN (SELECT total FROM path_count) <= $5 THEN $5 ELSE $3 END
  OFFSET CASE WHEN (SELECT total <= $5 OR total <= $4 FROM path_count) THEN 0 ELSE $4 END
), ${measured("$6")}, metrics AS (
SELECT
  CASE WHEN $7::date IS NOT NULL AND EXISTS (
    SELECT 1 FROM analytics_daily WHERE day BETWEEN $8::date AND $7::date
  ) THEN (
    SELECT json_build_object(
      'visitors', count(DISTINCT visitor)::int, 'views', coalesce(sum(views),0)::float8,
      'gaps', (SELECT coalesce(json_agg(json_build_object('day', to_char(day, 'YYYY-MM-DD'), 'reason', reason)
        ORDER BY day, reason), '[]') FROM analytics_gaps WHERE day >= $7::date AND day < $1::date)
    ) FROM analytics_daily WHERE day >= $7::date AND day < $1::date
  ) END AS prior,
  coalesce((SELECT visitors FROM grouped WHERE level = 3), 0) AS visitors,
  coalesce((SELECT views FROM grouped WHERE level = 3), 0) AS views,
  (SELECT json_agg(json_build_object('day', to_char(g.day, 'YYYY-MM-DD'),
     'visitors', coalesce(d.visitors, 0), 'views', coalesce(d.views, 0)) ORDER BY g.day)
   FROM (SELECT generate_series($1::date, $2::date, interval '1 day')::date AS day) g
   LEFT JOIN grouped d ON d.level = 1 AND d.day = g.day) AS days,
  (SELECT total FROM path_count) AS path_total,
  (SELECT coalesce(json_agg(json_build_object('path', path, 'visitors', visitors, 'views', views${compare ? ", 'previous', previous" : ""})
     ORDER BY position), '[]') FROM ranked) AS paths,
  (SELECT coalesce(json_agg(json_build_object('day', to_char(day, 'YYYY-MM-DD'), 'reason', reason)
     ORDER BY day, reason), '[]') FROM analytics_gaps WHERE day BETWEEN $1::date AND $2::date) AS gaps
WHERE (SELECT snapshot IS NULL OR snapshot IS DISTINCT FROM $9::text FROM version)
)
SELECT snapshot, allocated, used, (SELECT row_to_json(m) FROM metrics m) AS data
FROM measured CROSS JOIN version`,
      [
        request.from,
        request.to,
        request.pageSize,
        request.offset,
        request.localLimit,
        request.budgetBytes,
        period?.from ?? null,
        request.retainedFrom,
        previous?.snapshot ?? null,
        ...search.values,
      ],
    );
    const result = rows[0];
    const row = result?.data ?? (result?.snapshot === previous?.snapshot ? previous?.data : null);
    if (!result || !row) throw new Error("Missing report");
    if (result.snapshot) {
      recent.delete(key);
      recent.set(key, { snapshot: result.snapshot, data: row });
      if (recent.size > 4) recent.delete(recent.keys().next().value!);
    }
    const comparison: Comparison = !period
      ? { status: "retention" }
      : row.prior
        ? {
            status: "available",
            ...period,
            totals: { visitors: row.prior.visitors, views: row.prior.views },
            gaps: row.prior.gaps,
          }
        : { status: "insufficient_history", ...period };
    return {
      comparison,
      totals: { visitors: row.visitors, views: row.views },
      days: row.days,
      paths: {
        items:
          comparison.status === "available"
            ? row.paths
            : row.paths.map(({ path, visitors, views }) => ({ path, visitors, views })),
        total: row.path_total,
        complete: row.path_total <= request.localLimit,
      },
      gaps: row.gaps,
      storage: { allocated: result.allocated, used: result.used },
    };
  };
}

export interface RetentionCleanup {
  limit?: number;
  apply?: boolean;
}

export interface RetentionResult {
  cutoff: string;
  matched: number;
  deleted: number;
  gaps: number;
  paths: number;
  more: boolean;
  remaining: boolean;
}

const maintenanceTimeoutMs = 30000;
const pathCleanupTimeoutMs = 10000;
const pathLockTimeoutMs = 1000;
const pathStatementTimeoutMs = 1000;
export const pathCleanupBatch = 100;
const unusedPath = (id: string) => `NOT EXISTS (
  SELECT 1 FROM generate_series((SELECT max(day) FROM analytics_daily),
    (SELECT min(day) FROM analytics_daily), interval '-1 day') g(day)
  WHERE EXISTS (SELECT 1 FROM analytics_daily d WHERE d.day = g.day::date AND d.path_id = ${id})
)`;

export async function purgeBefore(
  pool: Pool,
  cutoff: string,
  { limit = 1000, apply = false }: RetentionCleanup,
): Promise<RetentionResult> {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000 || typeof apply !== "boolean")
    throw new RangeError("Invalid retention cleanup policy");
  if (!apply) {
    const preview = await bounded(
      pool,
      Date.now() + maintenanceTimeoutMs,
      async (client) =>
        (
          await client.query<{ found: number; gaps: number }>(
            `SELECT (SELECT count(*) FROM (SELECT 1 FROM analytics_daily WHERE day < $1::date
                LIMIT $2::int + 1) eligible)::int AS found,
              (SELECT count(*) FROM analytics_gaps WHERE day < $1::date)::int AS gaps`,
            [cutoff, limit],
          )
        ).rows[0],
      { readOnly: true },
    );
    const found = preview?.found ?? 0;
    return {
      cutoff,
      matched: Math.min(found, limit),
      deleted: 0,
      gaps: preview?.gaps ?? 0,
      paths: 0,
      more: found > limit,
      remaining: found > 0,
    };
  }
  const removed = await bounded(pool, Date.now() + maintenanceTimeoutMs, async (client) => {
    const { rows } = await client.query<{
      matched: number;
      gaps: number;
      candidates: number[];
      more: boolean;
      locked: boolean;
    }>(
      `WITH eligible AS (
    SELECT ctid, day FROM analytics_daily WHERE day < $1::date ORDER BY day LIMIT $2::int + 1
    FOR UPDATE SKIP LOCKED
  ),
  batch AS (SELECT ctid FROM eligible ORDER BY day LIMIT $2),
  removed AS (DELETE FROM analytics_daily WHERE ctid IN (SELECT ctid FROM batch) RETURNING path_id),
  expired AS (DELETE FROM analytics_revoked WHERE expires_at <= now()),
  old_gaps AS (DELETE FROM analytics_gaps WHERE day < $1::date RETURNING 1)
SELECT (SELECT count(*) FROM removed)::int AS matched, (SELECT count(*) FROM old_gaps)::int AS gaps,
  coalesce((SELECT array_agg(DISTINCT path_id) FROM removed), '{}') AS candidates,
  (SELECT count(*) FROM eligible) > $2 AS more,
  EXISTS (SELECT 1 FROM analytics_daily d WHERE d.day < $1::date
    AND d.ctid NOT IN (SELECT ctid FROM eligible) ORDER BY d.day LIMIT 1) AS locked`,
      [cutoff, limit],
    );
    return rows[0];
  });
  const matched = removed?.matched ?? 0;
  const candidates = removed?.candidates ?? [];
  let paths = 0;
  for (let start = 0; start < candidates.length; start += pathCleanupBatch)
    paths += await deleteUnusedPaths(pool, candidates.slice(start, start + pathCleanupBatch));
  const more = removed?.more === true;
  return {
    cutoff,
    matched,
    deleted: matched,
    gaps: removed?.gaps ?? 0,
    paths,
    more,
    remaining: more || removed?.locked === true,
  };
}

async function deleteUnusedPaths(pool: Pool, candidates: readonly number[]) {
  try {
    return await bounded(pool, Date.now() + pathCleanupTimeoutMs, async (client) => {
      const { rows: unused } = await client.query<{ id: number }>(
        `SELECT id FROM unnest($1::int[]) AS candidate(id) WHERE ${unusedPath("candidate.id")}`,
        [candidates],
      );
      if (!unused.length) return 0;
      await client.query(
        `SET LOCAL lock_timeout = ${pathLockTimeoutMs}; SET LOCAL statement_timeout = ${pathStatementTimeoutMs};
LOCK TABLE analytics_paths IN SHARE MODE`,
      );
      const { rowCount } = await client.query(
        `DELETE FROM analytics_paths p WHERE p.id = ANY($1::int[]) AND ${unusedPath("p.id")}`,
        [unused.map(({ id }) => id)],
      );
      return rowCount ?? 0;
    });
  } catch {
    return 0;
  }
}

export async function refreshStatistics(pool: Pool) {
  try {
    return await bounded(pool, Date.now() + maintenanceTimeoutMs, async (client) => {
      // PostgreSQL reports a skipped ANALYZE as a warning with a successful command tag.
      let warned = false;
      const onWarning = () => {
        warned = true;
      };
      client.on("notice", onWarning);
      try {
        await client.query("SET LOCAL client_min_messages = warning; ANALYZE analytics_daily");
        return !warned;
      } finally {
        client.off("notice", onWarning);
      }
    });
  } catch {
    return false;
  }
}
