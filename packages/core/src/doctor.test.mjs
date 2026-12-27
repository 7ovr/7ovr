import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect } from "@7ovr/core/postgres";
const dist = new URL(".", import.meta.resolve("@7ovr/core/postgres"));
const { configuration, example, includeOwner, inspectDatabase, products } = await import(
  new URL("doctor.js", dist)
);

const env = {
  DATABASE_URL: "postgresql://localhost/app",
  SITE_URL: "https://site.test",
  BETTER_AUTH_SECRET: "s".repeat(32),
  CMS_ADMIN_PASSWORD_HASH: "a".repeat(32) + ":" + "b".repeat(128),
};
test("doctor checks only the chosen auth owners without printing credentials", () => {
  assert.deepEqual(configuration(products, false, env), []);
  assert.deepEqual(includeOwner(["crm"], products), ["cms", "crm"]);
  assert.deepEqual(includeOwner(["analytics"], ["analytics", "crm"]), ["crm", "analytics"]);
  assert.equal(
    configuration(products, false, {
      ...env,
      CMS_ORIGIN: "https://admin.test",
      CMS_LOCAL_MEDIA_DIRECTORY: "tmp",
    }).length,
    2,
  );
  assert.equal(configuration(products, true, env).length, 2);
  const errors = configuration(products, false, {
    ...env,
    ANALYTICS_TIME_ZONE: "bad-zone",
    SITE_URL: "https://site.test/path",
    BETTER_AUTH_SECRET: "a-secret",
    CMS_ADMIN_PASSWORD_HASH: "bad-hash",
  });
  assert.equal(errors.length, 4);
  assert.doesNotMatch(errors.join(" "), /a-secret|bad-hash|bad-zone|site.test/);
  assert.match(example(["crm", "analytics"], false), /authNamespace: "crm"/);
  assert.doesNotMatch(example(products, true), /--shared-auth|authorizeAdmin/);
});
test("doctor resolves product dependencies, rejects bad flags and never connects by default", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "doctor-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL("doctor-cli.js", dist));
  function run(...args) {
    return spawnSync(process.execPath, [cli, "doctor", ...args], { cwd, encoding: "utf8", env });
  }
  for (const name of ["core", "ui", "cms"]) {
    const dir = join(cwd, "node_modules/@7ovr", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "@7ovr/" + name,
        version: "1",
        peerDependencies: { react: "^19.0.0" },
        peerDependenciesMeta: { react: { optional: true } },
        dependencies: { "@7ovr/core": "1", "@7ovr/ui": "1" },
      }),
    );
  }
  assert.equal(run().status, 0);
  writeFileSync(join(cwd, "next.config.ts"), 'throw new Error("Do not execute the host config")');
  const next = run();
  assert.equal(next.status, 0);
  assert.match(next.stdout, /Cache Components/);
  assert.doesNotMatch(next.stdout, /contact\/sent/);
  writeFileSync(join(cwd, "package.json"), JSON.stringify({ dependencies: { "@7ovr/crm": "1" } }));
  const subset = run("crm");
  assert.match(subset.stdout, /with crm sign-in/);
  assert.match(subset.stdout, /contact\/sent/);
  assert.doesNotMatch(subset.stdout, /cms/);
  assert.equal(run("cms", "--unknown").status, 2);
  assert.equal(run("cms", "--site", "missing.json").status, 2);
  assert.equal(subset.status, 1);
  mkdirSync(join(cwd, "node_modules/react"));
  writeFileSync(
    join(cwd, "node_modules/react/package.json"),
    JSON.stringify({ name: "react", version: "18.0.0" }),
  );
  assert.match(run("cms").stderr, /requires react/);
  writeFileSync(
    join(cwd, "node_modules/@7ovr/ui/package.json"),
    JSON.stringify({ name: "@7ovr/ui", version: "2" }),
  );
  assert.match(run("cms").stderr, /ui compatibility/);
});
test(
  "the read-only database check flags missing and in-progress migrations without creating tables",
  { skip: !process.env.CMS_TEST_DATABASE_URL },
  async () => {
    const url = new URL(process.env.CMS_TEST_DATABASE_URL);
    const schema = "doctor_" + randomUUID().replaceAll("-", "");
    const pool = connect(url.href);
    await pool.query("CREATE SCHEMA " + schema);
    try {
      url.searchParams.set("options", "-c search_path=" + schema);
      const check = () =>
        inspectDatabase(url.href, ["analytics"], false, false, {
          issues: [],
          ledgers: {
            analytics: ["001-page-views.sql", "002-consent.sql"],
            analytics_auth: ["001-admin.sql"],
          },
        });
      assert.equal((await check()).issues.length, 2);
      await pool.query("CREATE TABLE " + schema + ".analytics_migrations(name text PRIMARY KEY)");
      await pool.query("INSERT INTO " + schema + ".analytics_migrations VALUES ($1),($2)", [
        "001-page-views.sql:" + "a".repeat(64),
        "002-consent.sql:" + "b".repeat(64) + ":pending",
      ]);
      assert.equal((await check()).issues.length, 2);
      await pool.query(
        "UPDATE " + schema + ".analytics_migrations SET name=replace(name,':pending','')",
      );
      assert.deepEqual((await check()).issues, [
        "Missing table analytics_auth_migrations with analytics-migrate.",
      ]);
    } finally {
      await pool.query("DROP SCHEMA " + schema + " CASCADE");
      await pool.end();
    }
  },
);

test("doctor checks Analytics startup limits without echoing values", () => {
  for (const [name, max] of Object.entries({
    ANALYTICS_RETENTION_DAYS: 3650,
    ANALYTICS_CONSENT_DAYS: 400,
    ANALYTICS_CONSENT_VERSION: 2147483647,
    ANALYTICS_STORAGE_BUDGET_MB: 1048576,
  })) {
    for (const value of [undefined, "", "1", String(max)])
      assert.deepEqual(configuration(products, false, { ...env, [name]: value }), []);
    for (const value of ["0", "-1", "1.5", "private-setting", String(max + 1)]) {
      const errors = configuration(products, false, { ...env, [name]: value });
      assert.deepEqual(errors, ["Expected " + name + " between 1 and " + max]);
      assert.deepEqual(configuration(["cms"], false, { ...env, [name]: value }), []);
    }
  }
});
