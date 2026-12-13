# Pools and Migrations

## Share a Pool

Create a pool using the [Quick Start](../../README.md#quick-start) and pass it to the products that use the database. Closing a store or editor that borrowed a pool leaves the pool open. The creator calls `pool.end()` when the server shuts down.

Use `openDatabase(source)` in a library that accepts either a database URL or an existing pool. Its returned `close()` ends only the pool the helper created from a URL.

## Run a Transaction

Use the client passed to the callback for every statement that belongs in the transaction. If the callback throws, Core rolls back and releases the client. A failed rollback discards the connection.

```ts
import { transaction, type Pool } from "@7ovr/core/postgres";

export function archiveReport(pool: Pool, id: string) {
  return transaction(pool, async (client) => {
    const result = await client.query(
      "UPDATE inbox_reports SET archived = true WHERE id = $1 AND NOT archived",
      [id],
    );
    return result.rowCount === 1;
  });
}
```

## Apply Migrations

For a custom tool with [Admin Access](../auth/admin-access.md), keep the original admin migration and append the reports table to the same list. Replace the original migration function with this version.

```ts
import { adminMigration } from "@7ovr/core/auth";
import { runMigrations, type Pool } from "@7ovr/core/postgres";

export function migrate(pool: Pool) {
  return runMigrations(pool, "inbox", [
    adminMigration("inbox"),
    {
      name: "002-reports.sql",
      sql: "CREATE TABLE inbox_reports (id uuid PRIMARY KEY, archived boolean NOT NULL DEFAULT false)",
    },
  ]);
}
```

Run the complete list on deployment. Use unique, increasing three-digit prefixes and lowercase filenames. Core serializes migrations for a namespace and checks the name and SQL fingerprint of each applied migration. If a check fails, restore the original migration and append the correction in a new file.

Keep using `cms-migrate` and `crm-migrate` for their respective products. Each has its own migration history.
