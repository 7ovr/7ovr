import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, openDatabase, runMigrations, transaction } from "@7ovr/core/postgres";

test("invalid sources, namespaces and unordered migrations fail before database access", async () => {
  assert.throws(() => connect(""));
  assert.throws(() => openDatabase(undefined));
  await assert.rejects(runMigrations(null, "bad name", []), /namespace/);
  const migration = { name: "001-first.sql", sql: "SELECT 1" };
  await assert.rejects(runMigrations(null, "example", [migration, migration]), /ordered/);
});

test("failed rollback discards the connection and preserves the original error", async () => {
  const statements = [];
  let discarded;
  const pool = {
    async connect() {
      return {
        async query(sql) {
          statements.push(sql);
          if (sql === "ROLLBACK") throw new Error("disconnected");
        },
        release(discard) {
          discarded = discard;
        },
      };
    },
  };
  await assert.rejects(
    transaction(pool, async () => {
      throw new Error("original");
    }),
    /original/,
  );
  assert.deepEqual(statements, ["BEGIN", "ROLLBACK"]);
  assert.equal(discarded, true);
});
