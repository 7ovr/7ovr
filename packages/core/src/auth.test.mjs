import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { adminMigration, createAdminAuth, hashAdminPassword } from "@7ovr/core/auth";
import { consumeAttempts, connect, runMigrations } from "@7ovr/core/postgres";
import { AccessError } from "@7ovr/core/security";

const origin = "https://admin.example.test";
const databaseUrl = process.env.CMS_TEST_DATABASE_URL;
const password = randomUUID();
const credentials = {
  origin,
  secret: randomBytes(32).toString("hex"),
  passwordHash: await hashAdminPassword(password),
};
function login(auth, namespace, body) {
  return auth.handler(
    new Request(origin + "/api/" + namespace + "/auth/password", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body,
    }),
  );
}

test("only configured admin endpoints accept credentials and oversized requests stop before database access", async (t) => {
  const pool = connect("postgresql://localhost/unused");
  t.after(() => pool.end());
  assert.throws(() => adminMigration("admin;"), /namespace/);
  const options = { ...credentials, namespace: "inbox" };
  assert.throws(() => createAdminAuth(pool, { ...options, secret: "short" }), /secret/);
  assert.throws(() => createAdminAuth(pool, { ...options, passwordHash: "plaintext" }), /hash/);
  assert.throws(() => createAdminAuth(pool, { ...options, namespace: "x/y" }), /namespace/);
  await assert.rejects(hashAdminPassword("a".repeat(1025)));
  const blocked = createAdminAuth(pool, {
    ...options,
    traffic: { allow: (_, operation) => operation !== "login" },
  });
  assert.equal((await login(blocked, "inbox", JSON.stringify({ password }))).status, 429);
  assert.throws(
    () => createAdminAuth(pool, { ...options, traffic: { loginsPerMinute: 0 } }),
    /Invalid login limit/,
  );
  const badAddress = createAdminAuth(pool, { ...options, clientAddress: () => "invalid" });
  assert.equal((await login(badAddress, "inbox", JSON.stringify({ password }))).status, 503);
  const auth = createAdminAuth(pool, options);
  assert.equal((await login(auth, "other", "{}")).status, 404);
  assert.equal(
    (await auth.handler(new Request(origin + "/api/inbox/auth/password", { method: "POST" })))
      .status,
    403,
  );
  const tooLarge = await login(auth, "inbox", "x".repeat(16385));
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.headers.get("cache-control"), "no-store");
  assert.equal(pool.totalCount, 0);
});

test(
  "independent admin namespaces isolate sessions, limits and migration history on one pool",
  { skip: !databaseUrl },
  async (t) => {
    const schema = "core_test_" + randomBytes(10).toString("hex");
    const owner = connect(databaseUrl);
    const url = new URL(databaseUrl);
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
    const migrate = (namespace) => runMigrations(pool, namespace, [adminMigration(namespace)]);
    await Promise.all([migrate("inbox"), migrate("inbox"), migrate("other")]);
    await assert.rejects(runMigrations(pool, "inbox", []), /Unknown INBOX migration/);
    await assert.rejects(
      runMigrations(pool, "inbox", [{ name: "001-admin.sql", sql: "SELECT 1" }]),
      /differs/,
    );
    const auth = (namespace) => createAdminAuth(pool, { ...credentials, namespace });
    const response = await login(auth("inbox"), "inbox", JSON.stringify({ password }));
    assert.equal(response.status, 200);
    assert.deepEqual(
      (await pool.query('SELECT "ipAddress", "userAgent" FROM inbox_session')).rows,
      [{ ipAddress: null, userAgent: null }],
    );
    const cookie = response.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const request = new Request(origin + "/private", { headers: { cookie } });
    await auth("inbox").authorize(request, "GET");
    await assert.rejects(
      auth("other").authorize(request, "GET"),
      (err) => err instanceof AccessError && err.status === 401,
    );
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM other_login_limits")).rows[0].n,
      0,
    );
    const rotated = createAdminAuth(pool, {
      ...credentials,
      namespace: "inbox",
      secret: randomBytes(32).toString("hex"),
    });
    await assert.rejects(rotated.authorize(request, "GET"), { status: 401 });
    await auth("inbox").authorize(request, "GET");
    await pool.query("UPDATE inbox_session SET \"expiresAt\"=now() - interval '1 day'");
    await assert.rejects(auth("inbox").authorize(request, "GET"), { status: 401 });
    let address = "2001:db8::1";
    const limited = createAdminAuth(pool, {
      ...credentials,
      namespace: "other",
      traffic: { clientLoginsPerMinute: 1 },
      clientAddress: (request) => (request.method === "POST" ? address : undefined),
    });
    const attempt = () => login(limited, "other", JSON.stringify({ password }));
    assert.equal((await attempt()).status, 200);
    address = "2001:db8::2";
    assert.equal((await attempt()).status, 429);
    address = "2001:db8:0:1::1";
    assert.equal((await attempt()).status, 200);
    assert.equal(
      (await pool.query("SELECT attempts FROM other_login_limits WHERE key='site'")).rows[0]
        .attempts,
      2,
    );
    const client = { key: "client-test", limit: 1 };
    assert.equal(await consumeAttempts(pool, "inbox", "login", 60, client), true);
    assert.equal(await consumeAttempts(pool, "inbox", "login", 60, client), false);
    assert.equal(
      (await pool.query("SELECT attempts FROM inbox_login_limits WHERE key='site'")).rows[0]
        .attempts,
      2,
    );
    await pool.query("UPDATE inbox_login_limits SET expires_at=now() WHERE key='client-test'");
    assert.equal(await consumeAttempts(pool, "inbox", "login", 60, client), true);
    await pool.query("UPDATE inbox_login_limits SET attempts=59 WHERE key='site'");
    const attempts = await Promise.all(
      [1, 2, 3].map(() => login(auth("inbox"), "inbox", JSON.stringify({ password: "wrong" }))),
    );
    assert.deepEqual(attempts.map((r) => r.status).sort(), [401, 429, 429]);
    const fresh = { key: "fresh", limit: 1 };
    assert.equal(await consumeAttempts(pool, "inbox", "login", 60, fresh), false);
    assert.equal(
      (await pool.query("SELECT 1 FROM inbox_login_limits WHERE key='fresh'")).rowCount,
      0,
    );
    await pool.query("UPDATE inbox_login_limits SET expires_at=now()");
    assert.equal(await consumeAttempts(pool, "inbox", "login", 60, client), true);
    assert.deepEqual(
      (await pool.query("SELECT key, attempts FROM inbox_login_limits ORDER BY key")).rows,
      [
        { key: "client-test", attempts: 1 },
        { key: "site", attempts: 1 },
      ],
    );
    await pool.query("UPDATE inbox_login_limits SET expires_at=now()");
    assert.equal(await consumeAttempts(pool, "inbox", "login", 1), true);
    assert.equal(await consumeAttempts(pool, "inbox", "login", 1), false);
    assert.deepEqual((await pool.query("SELECT key, attempts FROM inbox_login_limits")).rows, [
      { key: "site", attempts: 1 },
    ]);
    assert.equal((await login(auth("other"), "other", JSON.stringify({ password }))).status, 200);
  },
);

test(
  "the optional CMS recovery key requires a live same-origin session and changes on sign-in",
  { skip: !databaseUrl },
  async (t) => {
    const schema = "recovery_test_" + randomBytes(10).toString("hex");
    const owner = connect(databaseUrl);
    const url = new URL(databaseUrl);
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
    await runMigrations(pool, "cms", [adminMigration("cms")]);
    const options = { ...credentials, namespace: "cms" };
    const auth = createAdminAuth(pool, { ...options, draftRecovery: true });
    const endpoint = origin + "/api/cms/auth/recovery-key";
    const request = (cookie = "", source = origin) =>
      new Request(endpoint, { method: "POST", headers: { origin: source, cookie } });
    assert.equal((await createAdminAuth(pool, options).handler(request())).status, 404);
    assert.equal((await auth.handler(request())).status, 401);
    assert.equal((await auth.handler(request("", "https://other.example.test"))).status, 403);
    const signIn = async () => {
      const result = await login(auth, "cms", JSON.stringify({ password }));
      assert.equal(result.status, 200);
      return result.headers
        .getSetCookie()
        .map((item) => item.split(";")[0])
        .join("; ");
    };
    const cookie = await signIn();
    const response = await auth.handler(request(cookie));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const result = await response.json();
    assert.deepEqual(Object.keys(result).sort(), ["expiresAt", "key"]);
    assert.ok(result.expiresAt > Date.now());
    assert.equal(Buffer.from(result.key, "base64").length, 32);
    assert.deepEqual(await (await auth.handler(request(cookie))).json(), result);
    const next = await signIn();
    assert.notEqual((await (await auth.handler(request(next))).json()).key, result.key);
    await pool.query("DELETE FROM cms_session");
    assert.equal((await auth.handler(request(cookie))).status, 401);
  },
);
