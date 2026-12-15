# Pools and Migrations

## Private database access

Use one PostgreSQL database per site. The CMS, CRM and Analytics can share the database. Each has its own tables and migration history. A managed service such as Neon Free works over the internet. Private networking is optional.

1. Store the provider’s connection string in `DATABASE_URL` on the server. Keep it out of browser bundles, logs and version control. Require authentication at the provider and limit the application role to the tables it needs.
2. Use the pooled URL for the app. For migrations, set `DATABASE_URL` on the runner to the **direct URL for the same database**, such as Neon’s `DATABASE_URL_UNPOOLED`. Use a role with migration privileges. See [Online upgrades](#online-upgrades).
3. Use `sslmode=verify-full` for remote connections. You can paste Neon’s `sslmode=require` URL unchanged. Core upgrades that mode to verify the server certificate and hostname and enables channel binding when offered. Plaintext connections are limited to loopback and local Unix sockets.
4. Only give the production connection string to trusted code. When local development or a preview uses the same database, edits, test submissions and deletions affect live records. Keep credentials away from untrusted builds. Use a disposable local database for automated tests and restore drills.

## Share a Pool

Create a pool using the [Quick Start](../../README.md#quick-start) and pass it to the products that use the database. Closing a store or editor that borrowed a pool leaves the pool open. The creator calls `pool.end()` when the server shuts down.

Use `connect()` from `@7ovr/core/postgres` for injected pools. A raw `pg.Pool` lacks the private socket checks and is rejected. Use `openDatabase(source)` in a library that accepts either a database URL or an existing pool. Its returned `close()` ends only the pool the helper created from a URL.

For a site with all three products, [Share Sign-In and Connections](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html) shows where to pass the same pool. Sharing a pool alone does not share sessions. Choose one sign-in provider and run each product’s migration command against the same database.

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

## Online upgrades

Run the commands from a trusted runner with a **direct PostgreSQL connection** or a session pool. Transaction pooling cannot hold the migration lock across statements. Back up first and use a single runner per environment. Run migrations before deploying code that reads the new fields.

The CMS builds its image lookup index concurrently. The CRM adds columns in a short transaction, keeps new submissions current with a trigger, and updates existing rows in batches of 500. The commands report progress. A busy table can briefly block schema changes. The runner retries short lock timeouts, and concurrent index builds can wait for older transactions. Allow time and disk space for the index build.

The migration role needs the database’s `TEMPORARY` privilege. Core builds the expected index on an empty temporary table to verify existing indexes, including their expressions, sort order and filters. If a same-named index has a different definition, the migration stops and leaves it untouched. Inspect it with `pg_get_indexdef` and resolve the discrepancy before retrying.

If interrupted, rerun the same package version and command. Completed batches stay committed. Core skips filled rows and rebuilds interrupted indexes that match the expected definition. It records completion only after all steps finish. A checksum mismatch means the migration plan changed. Restore the matching package, finish its migration, then upgrade. Never edit the ledger or delete a pending marker to force a retry.

## CLI database configuration

The CMS, CRM and Analytics migration commands call `databaseUrl()` from `@7ovr/core/cli` at startup. It checks `DATABASE_URL` first, then loads `.env.local` and `.env` from the working directory until the value is set. Importing the module does not read files. Keep this helper in Node.js command-line tools because loading these files updates the process environment.
