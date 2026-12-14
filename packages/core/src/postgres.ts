import { createHash } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { validateNamespace } from "@/namespace";
import { runOnline, type OnlineSteps } from "@/online";
import { postgresSocket } from "@/postgres-socket";

export type { Pool, PoolClient } from "pg";

export function connect(url: string) {
  if (!url) throw new Error("A PostgreSQL connection URL is required");
  // Neon supplies sslmode=require. Pin verification explicitly so pg's
  // libpq compatibility mode cannot turn off certificate or hostname checks.
  const parsed = URL.parse(url);
  if (parsed?.searchParams.getAll("sslmode").at(-1) === "require") {
    parsed.searchParams.set("sslmode", "verify-full");
    url = parsed.href;
  }
  return new Pool({
    connectionString: url,
    stream: postgresSocket,
    enableChannelBinding: true,
    connectionTimeoutMillis: 10000,
  });
}

export function openDatabase(source: string | Pool) {
  const pool = typeof source === "string" ? connect(source) : source;
  if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function")
    throw new Error("Expected a PostgreSQL pool or connection URL");
  if (pool.options?.stream !== postgresSocket)
    throw new Error("Use connect() from @7ovr/core/postgres for verified database connections");
  return { pool, close: () => (typeof source === "string" ? pool.end() : Promise.resolve()) };
}

export async function transaction<T>(
  pool: Pool,
  action: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export interface Migration {
  name: string;
  sql: string;
  online?: OnlineSteps;
}

export async function runMigrations(
  pool: Pool,
  namespace: string,
  migrations: readonly Migration[],
  progress?: (message: string) => void,
) {
  validateNamespace(namespace);
  const table = namespace + "_migrations";
  const product = namespace.toUpperCase();
  let previous = "";
  for (const { name } of migrations) {
    if (!/^\d{3}-[a-z0-9-]+\.sql$/.test(name) || name.slice(0, 3) <= previous)
      throw new Error("Expected ordered migrations with unique three-digit prefixes");
    previous = name.slice(0, 3);
  }
  const staged = migrations.findIndex((m) => m.online);
  if (staged >= 0) {
    return runOnline(pool, namespace, migrations, progress);
  }
  await transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "7ovr/" + namespace + ":migrations",
    ]);
    await client.query(`CREATE TABLE IF NOT EXISTS ${table} (name text PRIMARY KEY)`);
    const { rows } = await client.query<{ name: string }>(
      `SELECT name FROM ${table} ORDER BY name`,
    );
    if (rows.length > migrations.length) throw new Error("Unknown " + product + " migration");
    for (const [index, migration] of migrations.entries()) {
      const sql = migration.sql.replaceAll("\r\n", "\n");
      const fingerprint = migration.name + ":" + createHash("sha256").update(sql).digest("hex");
      if (rows[index]?.name === fingerprint) continue;
      if (rows[index])
        throw new Error("The applied " + product + " migration differs from " + migration.name);
      await client.query(sql);
      await client.query(`INSERT INTO ${table}(name) VALUES ($1)`, [fingerprint]);
    }
  });
}

class LimitReached extends Error {}

// Check the site and client in one transaction. A denied client must not spend a site attempt.
export async function consumeAttempts(
  pool: Pool,
  namespace: string,
  purpose: "login" | "submission",
  siteLimit: number,
  clientLimit?: { key: string; limit: number },
) {
  validateNamespace(namespace);
  const table = namespace + (purpose === "login" ? "_login_limits" : "_limits");
  const limits = [{ key: "site", limit: siteLimit }];
  if (clientLimit) limits.push(clientLimit);
  if (limits.some(({ limit }) => !Number.isSafeInteger(limit) || limit < 1 || limit > 2147483647))
    throw new RangeError("Invalid attempt limit");
  if (clientLimit && (!clientLimit.key || clientLimit.key === "site"))
    throw new RangeError("Invalid client key");
  const increment = (source: string, limit: string) => `
    INSERT INTO ${table} AS counter(key,attempts,expires_at) ${source}
    ON CONFLICT(key) DO UPDATE SET
      attempts=CASE WHEN counter.expires_at<=now() THEN 1 ELSE counter.attempts+1 END,
      expires_at=CASE WHEN counter.expires_at<=now() THEN excluded.expires_at ELSE counter.expires_at END
    WHERE counter.expires_at<=now() OR counter.attempts<${limit}
    RETURNING attempts`;
  const sql = `WITH site AS (
    ${increment("VALUES ('site',1,now()+interval '1 minute')", "$1")}
  ), visitor AS (
    ${increment("SELECT $2::text,1,now()+interval '1 minute' FROM site WHERE $2 IS NOT NULL", "$3")}
  ), cleanup AS (
    DELETE FROM ${table} WHERE expires_at<=now() AND key<>'site' AND key IS DISTINCT FROM $2
      AND EXISTS (SELECT 1 FROM site WHERE attempts=1)
  )
  SELECT 1 FROM site WHERE $2 IS NULL OR EXISTS (SELECT 1 FROM visitor)`;
  const params = [siteLimit, clientLimit?.key, clientLimit?.limit];
  if (!clientLimit) return (await pool.query(sql, params)).rowCount === 1;
  try {
    return await transaction(pool, async (client) => {
      if (!(await client.query(sql, params)).rowCount) throw new LimitReached();
      return true;
    });
  } catch (error) {
    if (error instanceof LimitReached) return false;
    throw error;
  }
}
