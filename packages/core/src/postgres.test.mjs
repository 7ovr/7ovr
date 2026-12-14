import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, openDatabase, runMigrations, transaction } from "@7ovr/core/postgres";
import { randomBytes } from "node:crypto";

test("hosted connection strings preserve credentials, pooling and options while requiring verified TLS", async () => {
  const url = new URL(
    "postgresql://role:p%40ss%23%25@ep-example-pooler.eu-central-1.aws.neon.tech/site?sslmode=require&channel_binding=require&uselibpqcompat=true",
  );
  const pool = connect(url.href);
  try {
    const actual = new URL(pool.options.connectionString);
    url.searchParams.set("sslmode", "verify-full");
    assert.equal(actual.href, url.href);
    assert.equal(pool.options.enableChannelBinding, true);
    assert.equal(openDatabase(pool).pool, pool);
  } finally {
    await pool.end();
  }
});

test("pg rejects remote plaintext and unverified TLS before dialing", async () => {
  for (const host of ["192.0.2.1", "10.0.0.1", "[2001:db8::1]", "[fd01::1]"]) {
    for (const mode of ["disable", "no-verify"]) {
      const pool = connect(`postgresql://${host}/unused?sslmode=${mode}`);
      try {
        await assert.rejects(pool.query("SELECT 1"), /requires verified TLS/);
      } finally {
        await pool.end();
      }
    }
  }
});

test("invalid sources, namespaces and unordered migrations fail before database access", async () => {
  assert.throws(() => connect(""));
  assert.throws(() => openDatabase(undefined));
  assert.throws(() => openDatabase({ connect() {}, query() {} }), /verified database/);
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

test(
  "online migrations reject index drift on resume and recheck completed plans",
  {
    skip: !process.env.CMS_TEST_DATABASE_URL,
  },
  async (t) => {
    const url = new URL(process.env.CMS_TEST_DATABASE_URL);
    const schema = "index_test_" + randomBytes(10).toString("hex");
    const owner = connect(url.href);
    url.searchParams.set("options", "-c search_path=" + schema);
    const pool = connect(url.href);
    t.after(async () => {
      await pool.end();
      try {
        await owner.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      } finally {
        await owner.end();
      }
    });
    await owner.query("CREATE SCHEMA " + schema);
    const plan = [
      {
        name: "001-directory.sql",
        sql: "CREATE TABLE people(email text, label text, active boolean)",
        online: {
          indexes: [
            "CREATE INDEX by_email ON people(lower(email) DESC) WHERE active",
            "CREATE INDEX by_label ON people(label)",
          ],
        },
      },
    ];
    const migrate = (progress) => runMigrations(pool, "example", plan, progress);
    await assert.rejects(
      migrate((message) => {
        if (message === "Checking by_email") throw new Error("interrupt");
      }),
      /interrupt/,
    );
    const pending = async () =>
      (await pool.query("SELECT name LIKE '%:pending' AS pending FROM example_migrations")).rows[0]
        .pending;
    for (const definition of [
      "(lower(label) DESC) WHERE active",
      "(lower(email)) WHERE active",
      "(lower(email) DESC) WHERE NOT active",
      "USING hash(lower(email)) WHERE active",
    ]) {
      await pool.query("CREATE INDEX by_email ON people " + definition);
      await assert.rejects(migrate(), /Unexpected definition for index by_email/);
      assert.equal(await pending(), true);
      await pool.query("DROP INDEX by_email");
    }
    await assert.rejects(
      migrate((message) => {
        if (message === "Checking by_label") throw new Error("interrupt");
      }),
      /interrupt/,
    );
    await migrate();
    assert.equal(await pending(), false);
    await migrate();
    await pool.query("DROP INDEX by_label; CREATE INDEX by_label ON people USING hash(label)");
    await assert.rejects(migrate(), /Unexpected definition for index by_label/);
  },
);
