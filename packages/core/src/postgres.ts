import { createHash } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { validateNamespace } from "@/namespace";

export type { Pool, PoolClient } from "pg";

export function connect(url: string) {
  if (!url) throw new Error("A PostgreSQL connection URL is required");
  return new Pool({ connectionString: url });
}

export function openDatabase(source: string | Pool) {
  const pool = typeof source === "string" ? connect(source) : source;
  if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function")
    throw new Error("Expected a PostgreSQL pool or connection URL");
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
}

export async function runMigrations(
  pool: Pool,
  namespace: string,
  migrations: readonly Migration[],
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
