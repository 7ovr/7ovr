import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient, Migration } from "@/postgres";

export interface OnlineSteps {
  /** A committed batch returns the final UUID as id, or no rows when complete. */
  batch?: string;
  indexes: string[];
  /** A released or preview schema that already provides the same columns and indexes. */
  previousDigest?: string;
}

function indexParts(sql: string) {
  const match = /^CREATE INDEX ([a-z][a-z0-9_]*) ON ([a-z][a-z0-9_]*)[ (]/.exec(sql);
  if (!match || sql.includes(";")) throw new Error("Expected one named index");
  return {
    name: match[1]!,
    table: match[2]!,
    definition: sql.slice(match[0].length - 1),
    sql: sql.replace("CREATE INDEX ", "CREATE INDEX CONCURRENTLY "),
  };
}

type IndexPlan = ReturnType<typeof indexParts>;

// Ask PostgreSQL to normalize the requested expression and predicate on an
// empty copy. This avoids brittle comparisons of whitespace, casts and defaults.
async function expectedDefinition(client: PoolClient, index: IndexPlan) {
  const temp = "index_check_" + randomBytes(12).toString("hex");
  let definition: string | undefined;
  await atomic(client, async () => {
    await client.query(`CREATE TEMP TABLE ${temp} (LIKE ${index.table}) ON COMMIT DROP`);
    await client.query(`CREATE INDEX ON ${temp}${index.definition}`);
    const { rows } = await client.query<{ definition: string }>(
      "SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index WHERE indrelid=to_regclass($1)",
      [temp],
    );
    definition = rows[0]?.definition;
  });
  if (!definition) throw new Error("Cannot verify index " + index.name);
  return definition.slice(definition.indexOf(" USING "));
}

async function ensureIndex(client: PoolClient, index: IndexPlan, completed = false) {
  const state = async () =>
    (
      await client.query<{
        valid: boolean;
        expected: boolean;
        definition: string;
        unique_index: boolean;
      }>(
        `SELECT i.indisvalid AND i.indisready AND i.indislive AS valid,
           i.indrelid=to_regclass($2) AS expected, i.indisunique AS unique_index,
           pg_get_indexdef(i.indexrelid) AS definition
         FROM pg_index i WHERE i.indexrelid=to_regclass($1)`,
        [index.name, index.table],
      )
    ).rows[0];
  const found = await state();
  if (found) {
    if (!found.expected) throw new Error("Unexpected table for " + index.name);
    if (
      found.unique_index ||
      found.definition.slice(found.definition.indexOf(" USING ")) !==
        (await expectedDefinition(client, index))
    )
      throw new Error(
        "Unexpected definition for index " + index.name + ". Check the index before retrying.",
      );
    if (found.valid) return;
  }
  if (completed) throw new Error("Missing or invalid applied index " + index.name);
  // Only rebuild an interrupted index whose definition belongs to this plan.
  if (found) await client.query("DROP INDEX CONCURRENTLY " + index.name);
  await client.query(index.sql);
  if (!(await state())?.valid) throw new Error("Incomplete index " + index.name);
}

async function retryLocks<T>(work: () => Promise<T>) {
  for (let n = 0; ; n++) {
    try {
      return await work();
    } catch (error) {
      if (n === 3 || !(error instanceof Error && "code" in error && error.code === "55P03"))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 200 * (n + 1)));
    }
  }
}

async function atomic(client: PoolClient, action: () => Promise<void>) {
  await client.query("BEGIN");
  try {
    await client.query("SET LOCAL lock_timeout='500ms'");
    await action();
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

// A session lock spans the short schema transaction, independent batches and
// concurrent index builds. Migrations require a direct or session-pooled connection.
export async function runOnline(
  pool: Pool,
  namespace: string,
  migrations: readonly Migration[],
  progress?: (message: string) => void,
) {
  const table = namespace + "_migrations";
  const client = await pool.connect();
  try {
    // A blocking advisory lock can hold a snapshot that the concurrent index
    // builder must wait for. Release each waiting snapshot between attempts.
    while (
      !(
        await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS acquired", [
          "7ovr/" + namespace + ":migrations",
        ])
      ).rows[0].acquired
    )
      await new Promise((resolve) => setTimeout(resolve, 100));
    await client.query(`CREATE TABLE IF NOT EXISTS ${table} (name text PRIMARY KEY)`);
    const { rows } = await client.query<{ name: string }>(
      `SELECT name FROM ${table} ORDER BY name`,
    );
    if (rows.length > migrations.length)
      throw new Error("Unknown " + namespace.toUpperCase() + " migration");
    for (const [i, migration] of migrations.entries()) {
      const { name, online } = migration;
      const sql = migration.sql.replaceAll("\r\n", "\n");
      const source = online
        ? JSON.stringify([
            sql,
            online.batch?.replaceAll("\r\n", "\n") ?? null,
            online.indexes.map((s) => s.replaceAll("\r\n", "\n")),
          ])
        : sql;
      const fingerprint = name + ":" + createHash("sha256").update(source).digest("hex");
      const pending = fingerprint + ":pending";
      const applied = rows[i]?.name;
      if (
        applied === fingerprint ||
        (online?.previousDigest && applied === name + ":" + online.previousDigest)
      ) {
        for (const sql of online?.indexes ?? []) await ensureIndex(client, indexParts(sql), true);
        continue;
      }
      if (applied && (!online || applied !== pending))
        throw new Error(
          "The applied " + namespace.toUpperCase() + " migration differs from " + name,
        );
      const indexes = online?.indexes.map(indexParts) ?? [];
      if (!applied)
        await retryLocks(() =>
          atomic(client, async () => {
            for (const index of indexes) {
              const { rows } = await client.query("SELECT to_regclass($1) AS existing", [
                index.name,
              ]);
              if (rows[0].existing) throw new Error("Index name already in use: " + index.name);
            }
            if (sql) await client.query(sql);
            await client.query(`INSERT INTO ${table}(name) VALUES ($1)`, [
              online ? pending : fingerprint,
            ]);
          }),
        );
      if (!online) continue;
      progress?.(name + (applied ? " resuming" : " started"));
      const batch = online.batch;
      if (batch) {
        let after: string | null = null;
        await client.query("SET lock_timeout='500ms'");
        for (let n = 1; ; n++) {
          const result: { rows: { id: string }[] } = await retryLocks(() =>
            client.query(batch, [after]),
          );
          if (!result.rows.length) break;
          after = result.rows[0]!.id;
          if (n === 1 || n % 20 === 0) progress?.(name + " batch " + n);
        }
        await client.query("RESET lock_timeout");
      }
      for (const index of indexes) {
        progress?.("Checking " + index.name);
        await ensureIndex(client, index);
      }
      const result = await client.query(`UPDATE ${table} SET name=$1 WHERE name=$2`, [
        fingerprint,
        pending,
      ]);
      if (result.rowCount !== 1) throw new Error("Missing migration checkpoint");
    }
  } finally {
    // Do not return session settings, a failed transaction or a session lock to the pool.
    client.release(true);
  }
}
