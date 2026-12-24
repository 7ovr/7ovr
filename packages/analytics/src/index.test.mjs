import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { connect } from "@7ovr/core/postgres";
import { hashAdminPassword } from "@7ovr/core/auth";
import { AccessError } from "@7ovr/core/security";
import { createAnalytics, migrate } from "@7ovr/analytics";

const database = process.env.CMS_TEST_DATABASE_URL;
const origin = "https://example.test";
const secret = "s".repeat(40);
const addDays = (day, days) =>
  new Date(Date.parse(day + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
const unreachable = () => connect("postgresql://analytics@127.0.0.1:1/none");

function request(path, { method = "POST", body, headers = {} } = {}) {
  return new Request(origin + path, {
    method,
    headers: {
      origin,
      ...(body !== undefined && { "content-type": "application/json" }),
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0",
      ...headers,
    },
    ...(body !== undefined && { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

async function consent(analytics) {
  const response = await analytics.consentHandler(
    request("/api/analytics/consent", { body: { decision: "granted" } }),
  );
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

function view(analytics, page, cookie, headers = {}) {
  return analytics.viewHandler(
    request("/api/analytics/view", { body: page, headers: { cookie, ...headers } }),
  );
}

test("configuration errors fail before any request is served", () => {
  const pool = unreachable();
  try {
    assert.throws(() => createAnalytics({ pool, databaseUrl: "postgresql://x" }), /either/);
    assert.throws(
      () =>
        createAnalytics({
          authorizeAdmin: async () => {},
          passwordHash: "x",
          authNamespace: "cms",
        }),
      /one admin authentication mode/,
    );
    assert.throws(() => createAnalytics({ authorizeAdmin: async () => {} }), /authNamespace/);
    assert.throws(() => createAnalytics({ authNamespace: "cms" }), /requires authorizeAdmin/);
    assert.throws(() => createAnalytics({ timeZone: "Nowhere/City" }), /time zone/);
    assert.throws(() => createAnalytics({ retentionDays: 0 }), /RETENTION/);
    assert.throws(() => createAnalytics({ consentDays: 401 }), /CONSENT/);
    assert.throws(() => createAnalytics({ excludedPaths: ["admin"] }), TypeError);
    assert.throws(() => createAnalytics({ timeouts: { collectionMs: 50 } }), /collectionMs/);
    assert.throws(() => createAnalytics({ timeouts: { reportMs: 60000 } }), /reportMs/);
    assert.throws(() => createAnalytics({ traffic: { concurrentRequests: 0 } }), RangeError);
    assert.deepEqual(createAnalytics({}).settings().timeouts, {
      collectionMs: 2000,
      reportMs: 5000,
    });
  } finally {
    void pool.end();
  }
});

test("pages are signed canonical descriptors and never break rendering", () => {
  const warnings = [];
  const analytics = createAnalytics({ origin, secret, onWarning: (m) => warnings.push(m) });
  const page = analytics.page("/en/news/");
  assert.equal(page.path, "/en/news");
  assert.equal(page.signature.length, 22);
  assert.deepEqual(analytics.page("/en/news"), page);
  assert.equal(analytics.page("/admin/analytics"), null);
  assert.equal(analytics.page("/cms-preview/en"), null);
  assert.equal(analytics.page("/api/analytics/view"), null);
  assert.equal(analytics.page("/news?draft=1"), null);
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(warnings[0], /news|draft/);
  assert.equal(analytics.page("/%61dmin/analytics"), null);
  assert.equal(analytics.page("/x/%2e%2e/api/analytics"), null);
  const extra = createAnalytics({ origin, secret, excludedPaths: ["/private"] });
  assert.equal(extra.page("/private/a"), null);
  assert.equal(extra.page("/admin"), null);
  assert.equal(extra.page("/public").path, "/public");
  assert.equal(createAnalytics({ origin }).page("/"), null);
  assert.equal(createAnalytics({ origin, secret, enabled: false }).page("/"), null);
  const previous = process.env.ANALYTICS_ENABLED;
  process.env.ANALYTICS_ENABLED = "false";
  try {
    assert.equal(createAnalytics({ origin, secret }).page("/"), null);
  } finally {
    if (previous === undefined) delete process.env.ANALYTICS_ENABLED;
    else process.env.ANALYTICS_ENABLED = previous;
  }
});

test("collection rejects invalid, disabled or unconsented requests without the database", async () => {
  const pool = unreachable();
  const analytics = createAnalytics({ pool, origin, secret });
  try {
    const page = analytics.page("/");
    const cookie = await consent(analytics);
    const statuses = async (cases) => {
      for (const [name, response, status] of cases)
        assert.equal((await response()).status, status, name);
    };
    await statuses([
      [
        "method",
        () => analytics.viewHandler(request("/api/analytics/view", { method: "GET" })),
        405,
      ],
      ["origin", () => view(analytics, page, cookie, { origin: "https://evil.test" }), 403],
      ["cross site", () => view(analytics, page, cookie, { "sec-fetch-site": "cross-site" }), 403],
      [
        "content type",
        () =>
          analytics.viewHandler(
            request("/api/analytics/view", {
              body: JSON.stringify(page),
              headers: { cookie, "content-type": "text/plain" },
            }),
          ),
        415,
      ],
      [
        "prefetch",
        () => view(analytics, page, cookie, { "sec-purpose": "prefetch;prerender" }),
        204,
      ],
      ["bot", () => view(analytics, page, cookie, { "user-agent": "Googlebot/2.1" }), 204],
      [
        "mixed purpose",
        () => view(analytics, page, cookie, { "sec-purpose": "other", purpose: "prefetch" }),
        204,
      ],
      [
        "combined purpose",
        () => view(analytics, page, cookie, { purpose: "other, Prerender" }),
        204,
      ],
      ["empty agent", () => view(analytics, page, cookie, { "user-agent": "" }), 204],
      ["too large", () => view(analytics, { ...page, extra: "x".repeat(1100) }, cookie), 413],
      ["invalid json", () => view(analytics, "{", cookie), 400],
      ["unknown field", () => view(analytics, { ...page, referrer: "x" }, cookie), 400],
      ["forged", () => view(analytics, { path: "/other", signature: page.signature }, cookie), 400],
      ["multibyte", () => view(analytics, { path: "/", signature: "ż".repeat(22) }, cookie), 400],
      [
        "padded",
        () => view(analytics, { path: "/", signature: "a".repeat(21) + "=" }, cookie),
        400,
      ],
      [
        "noncanonical",
        () => view(analytics, { path: "/./", signature: page.signature }, cookie),
        400,
      ],
    ]);
    const missing = await view(analytics, page, "");
    assert.equal(missing.status, 204);
    assert.equal(missing.headers.get("x-7ovr-analytics"), "consent-required");
    const forged = await view(
      analytics,
      page,
      cookie.slice(0, -1) + (cookie.endsWith("A") ? "B" : "A"),
    );
    assert.equal(forged.headers.get("x-7ovr-analytics"), "consent-required");
    const disabled = createAnalytics({ pool, origin, secret, enabled: false });
    const off = await view(disabled, page, cookie);
    assert.equal(off.status, 204);
    assert.equal(off.headers.get("x-7ovr-analytics"), "paused");
    assert.equal(off.headers.get("retry-after"), "3600");
    const unsigned = await view(createAnalytics({ pool, origin }), page, cookie);
    assert.equal(unsigned.status, 503);
    assert.equal(unsigned.headers.get("x-7ovr-analytics"), "paused");
    assert.equal(pool.totalCount, 0);
  } finally {
    await pool.end();
  }
});

test("consent issues a fresh host-only identity and a first refusal avoids the database", async () => {
  const pool = unreachable();
  const analytics = createAnalytics({ pool, origin, secret, consentDays: 30 });
  try {
    const before = Date.now();
    const granted = await analytics.consentHandler(
      request("/api/analytics/consent", { body: { decision: "granted" } }),
    );
    assert.equal(granted.status, 200);
    assert.equal(granted.headers.get("cache-control"), "private, no-store");
    const body = await granted.json();
    assert.ok(body.expiresAt >= before + 30 * 86400000 - 1000);
    const cookie = granted.headers.get("set-cookie");
    assert.match(
      cookie,
      /^__Host-7ovr-analytics=[0-9a-f-]{36}\.\d+\.\d+\.1\.[\w-]{22}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure$/,
    );
    const again = await consent(analytics);
    assert.notEqual(again.split(".")[0], cookie.split(".")[0]);
    const revoked = await analytics.consentHandler(
      request("/api/analytics/consent", { method: "DELETE" }),
    );
    assert.equal(revoked.status, 204);
    assert.equal(
      revoked.headers.get("set-cookie"),
      "__Host-7ovr-analytics=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure",
    );
    const local = createAnalytics({ pool, origin: "http://localhost:3000", secret });
    const localGrant = await local.consentHandler(
      new Request("http://localhost:3000/api/analytics/consent", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "content-type": "application/json" },
        body: '{"decision":"granted"}',
      }),
    );
    assert.match(localGrant.headers.get("set-cookie"), /^7ovr-analytics=.*SameSite=Lax$/);
    const disabled = createAnalytics({ pool, origin, secret, enabled: false });
    const paused = await disabled.consentHandler(
      request("/api/analytics/consent", { body: { decision: "granted" } }),
    );
    assert.equal(paused.status, 503);
    assert.equal(paused.headers.get("set-cookie"), null);
    assert.equal(paused.headers.get("x-7ovr-analytics"), "paused");
    const previousSite = process.env.SITE_URL;
    const previousSecret = process.env.BETTER_AUTH_SECRET;
    delete process.env.SITE_URL;
    delete process.env.BETTER_AUTH_SECRET;
    try {
      const unconfigured = createAnalytics({ pool });
      const withdrawn = await unconfigured.consentHandler(
        request("/api/analytics/consent", { method: "DELETE" }),
      );
      assert.equal(withdrawn.status, 204);
      assert.match(withdrawn.headers.get("set-cookie"), /^__Host-7ovr-analytics=; .*Max-Age=0/);
      const unsigned = createAnalytics({ pool, origin: "http://localhost:3000" });
      const local = await unsigned.consentHandler(
        new Request("http://localhost:3000/api/analytics/consent", {
          method: "DELETE",
          headers: { origin: "http://localhost:3000" },
        }),
      );
      assert.equal(local.status, 204);
      assert.match(local.headers.get("set-cookie"), /^7ovr-analytics=; .*Max-Age=0/);
      assert.equal(
        (
          await unsigned.consentHandler(
            new Request("http://localhost:3000/api/analytics/consent", {
              method: "DELETE",
              headers: { origin: "https://evil.test" },
            }),
          )
        ).status,
        403,
      );
    } finally {
      if (previousSite !== undefined) process.env.SITE_URL = previousSite;
      if (previousSecret !== undefined) process.env.BETTER_AUTH_SECRET = previousSecret;
    }
    for (const [response, status] of [
      [analytics.consentHandler(request("/api/analytics/consent", { method: "GET" })), 405],
      [
        analytics.consentHandler(
          request("/api/analytics/consent", { body: { decision: "denied" } }),
        ),
        400,
      ],
      [
        analytics.consentHandler(
          request("/api/analytics/consent", {
            body: { decision: "granted" },
            headers: { origin: "https://evil.test" },
          }),
        ),
        403,
      ],
      [
        analytics.consentHandler(
          request("/api/analytics/consent", {
            body: "decision=granted",
            headers: { "content-type": "application/x-www-form-urlencoded" },
          }),
        ),
        415,
      ],
    ])
      assert.equal((await response).status, status);
    assert.equal(pool.totalCount, 0);
  } finally {
    await pool.end();
  }
});

test("a failing database answers once, then backs off without new connections", async () => {
  const pool = unreachable();
  const analytics = createAnalytics({ pool, origin, secret });
  try {
    const cookie = await consent(analytics);
    const page = analytics.page("/");
    const first = await view(analytics, page, cookie);
    assert.equal(first.status, 204);
    assert.equal(first.headers.get("x-7ovr-analytics"), "paused");
    assert.equal(first.headers.get("retry-after"), "1");
    const attempts = pool.totalCount + pool.idleCount + pool.waitingCount;
    const second = await view(analytics, page, cookie);
    assert.equal(second.headers.get("x-7ovr-analytics"), "paused");
    assert.equal(pool.totalCount + pool.idleCount + pool.waitingCount, attempts);
  } finally {
    await pool.end();
  }
});

test("speculative and cancelled reports skip the database", async () => {
  const pool = unreachable();
  let calls = 0;
  const controller = new AbortController();
  const analytics = shared(pool, {
    async authorizeAdmin() {
      calls++;
      controller.abort();
    },
  });
  try {
    const url = origin + "/api/analytics/stats";
    for (const headers of [{ "sec-purpose": "prefetch" }, { purpose: "prerender" }]) {
      const response = await analytics.adminHandler(new Request(url, { headers }));
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
    }
    for (const query of [
      "?pageSize=7",
      "?from=2001-01-01&to=2001-01-01",
      "?from=9999-12-31&to=9999-12-31",
    ]) {
      const invalid = await analytics.adminHandler(new Request(url + query));
      assert.equal(invalid.status, 400);
    }
    assert.equal(calls, 0);
    const get = () => analytics.adminHandler(new Request(url, { signal: controller.signal }));
    assert.equal((await get()).status, 204);
    assert.equal((await get()).status, 204);
    assert.equal(calls, 1);
  } finally {
    await pool.end();
  }
});

test("shared reports authorize every request and keep the product sign-in", async () => {
  const pool = unreachable();
  let allowed = false;
  const analytics = createAnalytics({
    pool,
    origin,
    secret,
    authNamespace: "cms",
    async authorizeAdmin(req, method) {
      assert.equal(method, "GET");
      if (!allowed) throw new AccessError(401);
    },
  });
  try {
    const denied = await analytics.adminHandler(request("/api/analytics/stats", { method: "GET" }));
    assert.equal(denied.status, 401);
    assert.deepEqual(await denied.json(), { error: "request_denied", auth: "cms" });
    assert.equal(denied.headers.get("cache-control"), "private, no-store");
    assert.equal((await analytics.adminHandler(request("/api/analytics/stats"))).status, 405);
    allowed = true;
    const invalid = await analytics.adminHandler(
      request("/api/analytics/stats?from=2026-02-30&to=2026-03-01", { method: "GET" }),
    );
    assert.equal(invalid.status, 400);
    const offline = await analytics.adminHandler(
      request("/api/analytics/stats", { method: "GET" }),
    );
    assert.equal(offline.status, 503);
    assert.equal(
      (await analytics.authHandler(request("/api/analytics/auth/password", { body: {} }))).status,
      404,
    );
  } finally {
    await pool.end();
  }
});

async function isolated(t, sharedAuth = false) {
  const schema = "analytics_test_" + randomBytes(10).toString("hex");
  const owner = connect(database);
  const url = new URL(database);
  url.searchParams.set("options", "-c search_path=" + schema);
  const pool = connect(url.href);
  const extra = [];
  t.after(async () => {
    await Promise.all([pool, ...extra].map((item) => item.end()));
    try {
      await owner.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    } finally {
      await owner.end();
    }
  });
  await owner.query("CREATE SCHEMA " + schema);
  await Promise.all([migrate(pool, { sharedAuth }), migrate(pool, { sharedAuth })]);
  return {
    pool,
    open(max) {
      const other = connect(url.href);
      other.options.max = max;
      extra.push(other);
      return other;
    },
  };
}

function shared(pool, options = {}) {
  return createAnalytics({
    pool,
    origin,
    secret,
    authNamespace: "crm",
    authorizeAdmin: async () => {},
    ...options,
  });
}

async function stats(analytics, query = "") {
  const response = await analytics.adminHandler(
    request("/api/analytics/stats" + query, { method: "GET" }),
  );
  assert.equal(response.status, 200, await response.clone().text());
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return response.json();
}

function status(analytics, query) {
  return analytics
    .adminHandler(request("/api/analytics/stats" + query, { method: "GET" }))
    .then((response) => response.status);
}

const count = async (pool, sql = "SELECT count(*)::int AS n FROM analytics_daily") =>
  (await pool.query(sql)).rows[0].n;

test(
  "migrations are idempotent, constrain counts and shared installs skip the auth tables",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const tables = await pool.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema=current_schema() ORDER BY 1",
    );
    assert.deepEqual(
      tables.rows.map((row) => row.table_name),
      [
        "analytics_daily",
        "analytics_gaps",
        "analytics_migrations",
        "analytics_paths",
        "analytics_revoked",
      ],
    );
    const columns = await pool.query(
      `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
       WHERE i.indrelid='analytics_daily'::regclass AND i.indisprimary ORDER BY array_position(i.indkey, a.attnum)`,
    );
    assert.deepEqual(
      columns.rows.map((row) => row.attname),
      ["day", "path_id", "visitor"],
    );
    assert.equal(
      await count(
        pool,
        "SELECT count(*)::int AS n FROM pg_indexes WHERE tablename='analytics_daily' AND schemaname=current_schema()",
      ),
      1,
    );
    await pool.query("INSERT INTO analytics_paths(path) VALUES ('/')");
    await assert.rejects(
      pool.query("INSERT INTO analytics_daily VALUES (current_date, 0, 1, gen_random_uuid())"),
      /check constraint/,
    );
    await migrate(pool, { sharedAuth: true });
  },
);

test(
  "views upsert one row per day, path and consenting browser and stop at the integer limit",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const analytics = shared(pool);
    const first = await consent(analytics);
    const second = await consent(analytics);
    const home = analytics.page("/");
    const news = analytics.page("/en/news");
    for (const [cookie, page] of [
      [first, home],
      [first, home],
      [first, home],
      [first, news],
      [second, news],
    ])
      assert.equal((await view(analytics, page, cookie)).status, 204);
    const rows = await pool.query(
      "SELECT p.path, d.views FROM analytics_daily d JOIN analytics_paths p ON p.id=d.path_id ORDER BY p.path, d.views",
    );
    assert.deepEqual(
      rows.rows.map((row) => [row.path, row.views]),
      [
        ["/", 3],
        ["/en/news", 1],
        ["/en/news", 1],
      ],
    );
    const report = await stats(analytics);
    assert.equal(report.auth, "crm");
    assert.equal(report.timeZone, "UTC");
    assert.deepEqual(report.range, {
      from: addDays(report.today, -29),
      to: report.today,
      preset: "30d",
      clamped: false,
    });
    assert.equal(report.retainedFrom, addDays(report.today, -364));
    assert.equal(report.days.length, 30);
    assert.deepEqual(report.days.at(-1), { day: report.today, visitors: 2, views: 5 });
    assert.ok(report.days.slice(0, -1).every((day) => day.visitors === 0 && day.views === 0));
    assert.deepEqual(report.totals, { visitors: 2, views: 5 });
    assert.deepEqual(report.paths, {
      items: [
        { path: "/", visitors: 1, views: 3 },
        { path: "/en/news", visitors: 2, views: 2 },
      ],
      total: 2,
      complete: true,
    });
    const byVisitors = await stats(analytics, "?sort=visitors&direction=desc&preset=7d");
    assert.equal(byVisitors.paths.items[0].path, "/en/news");
    assert.equal(byVisitors.days.length, 7);
    const todayOnly = await stats(analytics, "?preset=today");
    assert.deepEqual(todayOnly.days, [{ day: report.today, visitors: 2, views: 5 }]);
    const yesterday = await stats(analytics, "?preset=yesterday");
    assert.deepEqual(yesterday.totals, { visitors: 0, views: 0 });
    assert.deepEqual(yesterday.days, [{ day: addDays(report.today, -1), visitors: 0, views: 0 }]);
    await pool.query("UPDATE analytics_daily SET views = 2147483647 WHERE views = 3");
    assert.equal((await view(analytics, home, first)).status, 204);
    assert.equal(await count(pool, "SELECT max(views)::int AS n FROM analytics_daily"), 2147483647);
    const columns = await pool.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='analytics_daily' AND table_schema=current_schema() ORDER BY ordinal_position",
    );
    assert.deepEqual(
      columns.rows.map((row) => row.column_name),
      ["day", "views", "path_id", "visitor", "granted_at", "consent_version"],
    );
  },
);

test(
  "concurrent first batches across instances share one dictionary entry",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const instances = Array.from({ length: 6 }, () => shared(pool));
    const page = instances[0].page("/launch");
    const cookies = await Promise.all(
      Array.from({ length: 24 }, (_, index) => consent(instances[index % instances.length])),
    );
    const results = await Promise.all(
      cookies.map((cookie, index) => view(instances[index % instances.length], page, cookie)),
    );
    assert.deepEqual(new Set(results.map((r) => r.status)), new Set([204]));
    const counts = await pool.query(
      "SELECT (SELECT count(*) FROM analytics_paths)::int AS paths, (SELECT count(*) FROM analytics_daily)::int AS rows",
    );
    assert.deepEqual(counts.rows[0], { paths: 1, rows: 24 });
  },
);

test(
  "short history excludes prior-only pages from JSON and CSV and supports Polish path search",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const analytics = shared(pool);
    const { today } = await stats(analytics);
    const path = "/" + encodeURIComponent("zaŻółĆ");
    await pool.query(
      "INSERT INTO analytics_paths(path) VALUES ($1),('/old'),('/extra'),('/o%CC%81')",
      [path],
    );
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
 SELECT CASE WHEN path='/old' THEN $1::date ELSE $2::date END, 1,id,$3 FROM analytics_paths`,
      [addDays(today, -35), addDays(today, -1), randomUUID()],
    );
    const range = `?from=${addDays(today, -30)}&to=${addDays(today, -1)}&comparePages=1`;
    const result = await stats(analytics, range);
    assert.equal(result.comparison.status, "insufficient_history");
    assert.equal(result.paths.total, 3);
    const exact = await stats(analytics, range + "&filter=" + encodeURIComponent("/o%CC%81"));
    assert.deepEqual(exact.paths.items, [{ path: "/o%CC%81", visitors: 1, views: 1 }]);
    assert.ok(result.paths.items.every((row) => row.views === 1 && !("previous" in row)));
    for (const filter of [
      "",
      "&filter=" + encodeURIComponent("zażółć".normalize("NFD")),
      "&filter=" + encodeURIComponent("ZAŻÓŁĆ"),
      "&filter=" + encodeURIComponent(path),
    ]) {
      const filtered = await stats(analytics, range + filter);
      if (filter) assert.deepEqual(filtered.paths.items, [{ path, visitors: 1, views: 1 }]);
      const response = await analytics.adminHandler(
        request("/api/analytics/stats" + range + filter + "&format=csv", { method: "GET" }),
      );
      assert.equal(response.status, 200);
      const csv = await response.text();
      assert.ok(csv.includes(path) && !csv.includes("/old"));
      assert.equal(csv.includes("/extra"), !filter);
    }
  },
);

test(
  "reports count distinct browsers independently per range, day and path",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const analytics = shared(pool, { timeZone: "Europe/Warsaw" });
    const today = (await stats(analytics)).today;
    const day = (offset) => addDays(today, offset - 10);
    const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
    await pool.query("INSERT INTO analytics_paths(path) VALUES ('/'), ('/offer'), ('/blog')");
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT v.day::date, v.views, p.id, v.visitor::uuid FROM (VALUES
         ($4, 2, '/', $1), ($4, 1, '/offer', $1), ($5, 4, '/', $1),
         ($5, 1, '/', $2), ($6, 1, '/blog', $3), ($7, 9, '/', $3)
       ) AS v(day, views, path, visitor) JOIN analytics_paths p ON p.path = v.path`,
      [a, b, c, day(1), day(2), day(4), day(-3)],
    );
    await pool.query("INSERT INTO analytics_gaps(day, reason) VALUES ($1, 'unavailable')", [
      day(3),
    ]);
    const report = await stats(analytics, `?from=${day(1)}&to=${day(4)}&sort=path&direction=asc`);
    const pages = await stats(analytics, `?from=${day(1)}&to=${day(4)}&comparePages=1&filter=OFF`);
    assert.deepEqual(pages.totals, report.totals);
    assert.deepEqual(pages.paths.items, [
      { path: "/offer", visitors: 1, views: 1, previous: { visitors: 0, views: 0 } },
    ]);
    const home = await stats(
      analytics,
      `?from=${day(1)}&to=${day(4)}&comparePages=1&sort=path&direction=asc`,
    );
    assert.deepEqual(home.paths.items[0].previous, { visitors: 1, views: 9 });
    const csv = await analytics.adminHandler(
      request(`/api/analytics/stats?from=${day(1)}&to=${day(4)}&format=csv&filter=offer`, {
        method: "GET",
      }),
    );
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type"), /^text\/csv/);
    const text = await csv.text();
    assert.ok(
      text.includes('"/offer"') && !text.includes('"/blog"') && text.includes('"unavailable"'),
    );
    assert.equal(report.timeZone, "Europe/Warsaw");
    assert.deepEqual(report.range, { from: day(1), to: day(4), preset: null, clamped: false });
    assert.deepEqual(report.totals, { visitors: 3, views: 9 });
    assert.deepEqual(report.days, [
      { day: day(1), visitors: 1, views: 3 },
      { day: day(2), visitors: 2, views: 5 },
      { day: day(3), visitors: 0, views: 0 },
      { day: day(4), visitors: 1, views: 1 },
    ]);
    assert.deepEqual(report.paths.items, [
      { path: "/", visitors: 2, views: 7 },
      { path: "/blog", visitors: 1, views: 1 },
      { path: "/offer", visitors: 1, views: 1 },
    ]);
    assert.deepEqual(report.gaps, [{ day: day(3), reason: "unavailable" }]);
    assert.ok(report.storage.bytes > 0);
    assert.ok(report.storage.allocatedBytes >= report.storage.bytes);
    assert.equal(report.storage.state, "ok");
  },
);

test(
  "reports exclude history past retention before cleanup and reject future ranges",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const analytics = shared(pool, { retentionDays: 30 });
    const today = (await stats(analytics)).today;
    await pool.query("INSERT INTO analytics_paths(path) VALUES ('/'), ('/old')");
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT $1::date - n, 1, CASE WHEN n >= 30 THEN 2 ELSE 1 END, gen_random_uuid()
       FROM generate_series(0, 59) n`,
      [today],
    );
    await pool.query(
      "INSERT INTO analytics_gaps VALUES ($1::date - 45, 'storage'), ($1::date - 5, 'overloaded')",
      [today],
    );
    const year = await stats(analytics, "?preset=365d");
    assert.deepEqual(year.range, {
      from: addDays(today, -29),
      to: today,
      preset: "365d",
      clamped: true,
    });
    assert.deepEqual(year.comparison, { status: "retention" });
    assert.equal(year.retainedFrom, addDays(today, -29));
    assert.equal(year.days.length, 30);
    assert.deepEqual(year.totals, { visitors: 30, views: 30 });
    assert.deepEqual(
      year.paths.items.map((item) => item.path),
      ["/"],
    );
    assert.deepEqual(year.gaps, [{ day: addDays(today, -5), reason: "overloaded" }]);
    const partly = await stats(analytics, `?from=${addDays(today, -50)}&to=${addDays(today, -20)}`);
    assert.equal(partly.range.from, addDays(today, -29));
    assert.equal(partly.range.clamped, true);
    assert.equal(partly.comparison.status, "retention");
    assert.equal(partly.totals.views, 10);
    for (const [query, end] of [
      ["preset=365d", today],
      ["from=" + addDays(today, -50) + "&to=" + addDays(today, -20), addDays(today, -20)],
    ]) {
      const res = await analytics.adminHandler(
        request("/api/analytics/stats?format=csv&" + query, { method: "GET" }),
      );
      assert.equal(res.status, 200);
      const csv = await res.text();
      for (const row of csv
        .trim()
        .split("\r\n")
        .filter((line) => /^"(site|page)"/.test(line))) {
        const cells = row.split('","');
        assert.equal(cells[2], addDays(today, -29));
        assert.equal(cells[3], end);
        assert.ok(cells[7].split("|").includes("retention"));
        assert.equal(cells[12], 'retention"');
      }
    }
    for (const query of [
      `?from=${addDays(today, -50)}&to=${addDays(today, -40)}`,
      `?from=${today}&to=${addDays(today, 1)}`,
    ])
      assert.equal(await status(analytics, query), 400, query);
    const brief = shared(pool, { retentionDays: 1 });
    assert.equal(await status(brief, "?preset=yesterday"), 400);
    assert.equal((await stats(brief, "?preset=today")).totals.views, 1);
  },
);

test(
  "repeat reports reauthorize and see other connections' commits and cleanup",
  { skip: !database },
  async (t) => {
    const { pool, open } = await isolated(t, true);
    const writer = open(1);
    let allowed = true;
    const analytics = shared(pool, {
      async authorizeAdmin() {
        if (!allowed) throw new AccessError(401);
      },
    });
    const query = "?preset=365d";
    const initial = await stats(analytics, query);
    const day = initial.today;
    assert.deepEqual(await stats(analytics, query), initial);
    allowed = false;
    assert.equal(await status(analytics, query), 401);
    allowed = true;
    const other = shared(writer);
    const cookie = await consent(other);
    const page = other.page("/public");
    assert.equal((await view(other, page, cookie)).status, 204);
    const first = await stats(analytics, query);
    assert.deepEqual(first.totals, { visitors: 1, views: 1 });
    const connection = await writer.connect();
    try {
      await connection.query("BEGIN");
      await connection.query("UPDATE analytics_daily SET views = 7");
      await connection.query("INSERT INTO analytics_gaps VALUES ($1, 'overloaded')", [day]);
      assert.deepEqual((await stats(analytics, query)).totals, first.totals);
      await connection.query("COMMIT");
    } finally {
      connection.release(true);
    }
    const updated = await stats(analytics, query);
    assert.deepEqual(updated.totals, { visitors: 1, views: 7 });
    assert.deepEqual(updated.days.at(-1), { day, visitors: 1, views: 7 });
    assert.deepEqual(updated.paths.items, [{ path: "/public", visitors: 1, views: 7 }]);
    assert.deepEqual(updated.gaps, [{ day, reason: "overloaded" }]);
    await writer.query("DELETE FROM analytics_daily; DELETE FROM analytics_gaps");
    const cleared = await stats(analytics, query);
    assert.deepEqual(cleared.totals, initial.totals);
    assert.deepEqual(cleared.paths, initial.paths);
    assert.deepEqual(cleared.gaps, []);
    await writer.query("DROP TABLE analytics_daily");
    assert.equal(await status(analytics, query), 503);
  },
);

test("large path lists are sorted and paged on the server", { skip: !database }, async (t) => {
  const { pool } = await isolated(t, true);
  const analytics = shared(pool);
  const today = (await stats(analytics)).today;
  await pool.query(
    `INSERT INTO analytics_paths(path) SELECT '/p' || lpad(n::text, 3, '0') FROM generate_series(1, 520) n;
       INSERT INTO analytics_paths(path) VALUES ('/P-upper'), ('/_under');
       INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT '${today}'::date, id, id, gen_random_uuid() FROM analytics_paths`,
  );
  const first = await stats(analytics);
  assert.equal(first.paths.total, 522);
  assert.equal(first.paths.complete, false);
  assert.equal(first.paths.items.length, 25);
  assert.equal(first.paths.items[0].path, "/_under");
  assert.deepEqual((await stats(analytics, "?page=99")).paths, first.paths);
  const ascending = await stats(analytics, "?sort=path&direction=asc&pageSize=10");
  assert.deepEqual(
    ascending.paths.items.slice(0, 3).map((item) => item.path),
    ["/P-upper", "/_under", "/p001"],
  );
  const third = await stats(analytics, "?pageSize=25&page=3&sort=path&direction=asc");
  assert.equal(third.paths.items[0].path, "/p049");
  assert.equal(await status(analytics, "?pageSize=7"), 400);
  assert.equal(await status(analytics, "?preset=30d&from=2026-01-01&to=2026-01-02"), 400);
});

test(
  "retention cleanup previews exactly, skips locked rows without spinning and deletes unused paths",
  { skip: !database },
  async (t) => {
    const { pool, open } = await isolated(t, true);
    const analytics = shared(pool, { retentionDays: 30 });
    const today = (await stats(analytics)).today;
    await pool.query("INSERT INTO analytics_paths(path) VALUES ('/'), ('/retired')");
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT ($1::date - n), 1, 1, gen_random_uuid()
       FROM generate_series(0, 39) n, generate_series(1, 3)`,
      [today],
    );
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT ($1::date - 35 - n), 1, 2, gen_random_uuid() FROM generate_series(0, 2) n`,
      [today],
    );
    await pool.query("INSERT INTO analytics_gaps VALUES ($1::date - 35, 'overloaded')", [today]);
    const summary = ({ matched, deleted, paths, more, remaining, analyzed }) => ({
      matched,
      deleted,
      paths,
      more,
      remaining,
      analyzed,
    });
    const preview = await analytics.purgeExpired({ limit: 20 });
    assert.equal(preview.cutoff, addDays(today, -29));
    assert.deepEqual(summary(preview), {
      matched: 20,
      deleted: 0,
      paths: 0,
      more: true,
      remaining: true,
      analyzed: false,
    });
    assert.deepEqual(summary(await analytics.purgeExpired({ limit: 33 })), {
      matched: 33,
      deleted: 0,
      paths: 0,
      more: false,
      remaining: true,
      analyzed: false,
    });
    assert.equal(await count(pool), 123);
    const locker = await open(1).connect();
    try {
      await locker.query("BEGIN");
      await locker.query(
        "SELECT 1 FROM analytics_daily WHERE path_id = 2 AND day = $1::date - 37 FOR UPDATE",
        [today],
      );
      assert.deepEqual(summary(await analytics.purgeExpired({ limit: 32, apply: true })), {
        matched: 32,
        deleted: 32,
        paths: 0,
        more: false,
        remaining: true,
        analyzed: true,
      });
    } finally {
      await locker.query("ROLLBACK");
      locker.release();
    }
    assert.deepEqual(summary(await analytics.purgeExpired({ limit: 1, apply: true })), {
      matched: 1,
      deleted: 1,
      paths: 1,
      more: false,
      remaining: false,
      analyzed: true,
    });
    assert.deepEqual(summary(await analytics.purgeExpired({ limit: 1, apply: true })), {
      matched: 0,
      deleted: 0,
      paths: 0,
      more: false,
      remaining: false,
      analyzed: false,
    });
    const left = await pool.query(
      `SELECT min(day)::text AS oldest, count(*)::int AS n, (SELECT count(*) FROM analytics_gaps)::int AS gaps,
        (SELECT array_agg(path ORDER BY path) FROM analytics_paths) AS paths,
        (SELECT reltuples::int FROM pg_class WHERE oid = 'analytics_daily'::regclass) AS estimate
       FROM analytics_daily`,
    );
    assert.deepEqual(left.rows[0], {
      oldest: preview.cutoff,
      n: 90,
      gaps: 0,
      paths: ["/"],
      estimate: 90,
    });
    await assert.rejects(analytics.purgeExpired({ limit: 0 }), RangeError);
  },
);

test(
  "path cleanup takes the share lock in bounded batches and gives up quickly when it is busy",
  { skip: !database },
  async (t) => {
    const { pool, open } = await isolated(t, true);
    const analytics = shared(pool, { retentionDays: 1 });
    await pool.query(
      `INSERT INTO analytics_paths(path) SELECT '/old-' || n FROM generate_series(1, 250) n;
       INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT current_date - 5, 1, id, gen_random_uuid() FROM analytics_paths`,
    );
    const locker = await open(1).connect();
    try {
      await locker.query("BEGIN; LOCK TABLE analytics_paths IN ROW EXCLUSIVE MODE");
      const started = Date.now();
      const busy = await analytics.purgeExpired({ limit: 1000, apply: true });
      const elapsed = Date.now() - started;
      assert.equal(busy.deleted, 250);
      assert.equal(busy.paths, 0);
      assert.ok(elapsed < 6000, elapsed + " ms");
    } finally {
      await locker.query("ROLLBACK");
      locker.release();
    }
    assert.equal(await count(pool, "SELECT count(*)::int AS n FROM analytics_paths"), 250);
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT current_date - 5, 1, id, gen_random_uuid() FROM analytics_paths`,
    );
    let locks = 0;
    const wrapped = new WeakSet();
    pool.on("acquire", (client) => {
      if (wrapped.has(client)) return;
      wrapped.add(client);
      const query = client.query;
      client.query = function (text, ...rest) {
        if (typeof text === "string" && text.includes("LOCK TABLE analytics_paths")) locks++;
        return query.call(this, text, ...rest);
      };
    });
    const cleaned = await analytics.purgeExpired({ limit: 1000, apply: true });
    assert.equal(cleaned.paths, 250);
    assert.equal(locks, 3);
    assert.equal(await count(pool, "SELECT count(*)::int AS n FROM analytics_paths"), 0);
  },
);

for (const cleanupFirst of [true, false]) {
  const order = cleanupFirst ? "cleanup first" : "view first";
  test(
    `unused path cleanup never orphans a concurrent view (${order})`,
    { skip: !database },
    async (t) => {
      const { pool, open } = await isolated(t, true);
      const analytics = shared(pool, { retentionDays: 1 });
      const page = analytics.page("/again");
      const cookie = await consent(analytics);
      await pool.query(
        `WITH old AS (INSERT INTO analytics_paths(path) VALUES ('/again') RETURNING id)
         INSERT INTO analytics_daily(day, views, path_id, visitor)
         SELECT current_date - 3, 1, id, gen_random_uuid() FROM old`,
      );
      const gate = await open(1).connect();
      async function waitForLock(mode) {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const { rowCount } = await gate.query(
            `SELECT 1 FROM pg_locks WHERE relation = 'analytics_paths'::regclass
             AND NOT granted AND mode = $1`,
            [mode],
          );
          if (rowCount) return;
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        assert.fail(`No queued ${mode} on analytics_paths`);
      }
      let cleanup;
      let writing;
      try {
        await gate.query("BEGIN; LOCK TABLE analytics_paths IN SHARE ROW EXCLUSIVE MODE");
        if (cleanupFirst) {
          cleanup = analytics.purgeExpired({ apply: true });
          await waitForLock("ShareLock");
          writing = view(analytics, page, cookie);
          await waitForLock("RowExclusiveLock");
        } else {
          writing = view(analytics, page, cookie);
          await waitForLock("RowExclusiveLock");
          cleanup = analytics.purgeExpired({ apply: true });
          await waitForLock("ShareLock");
        }
      } finally {
        await gate.query("ROLLBACK");
        gate.release();
      }
      const [purged, response] = await Promise.all([cleanup, writing]);
      assert.equal(purged.deleted, 1);
      assert.equal(purged.paths, cleanupFirst ? 1 : 0);
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("x-7ovr-analytics"), null);
      const { rows } = await pool.query(
        `SELECT p.path, d.views FROM analytics_daily d
         LEFT JOIN analytics_paths p ON p.id = d.path_id`,
      );
      assert.deepEqual(rows, [{ path: "/again", views: 1 }]);
    },
  );
}

test(
  "simultaneous views share one checkout and count once each, including on the storage check",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const analytics = shared(pool);
    const cookie = await consent(analytics);
    const page = analytics.page("/first");
    let acquired = 0;
    pool.on("acquire", () => acquired++);
    const responses = await Promise.all(
      Array.from({ length: 4 }, () => view(analytics, page, cookie)),
    );
    assert.equal(acquired, 1);
    for (const response of responses) {
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("x-7ovr-analytics"), null);
    }
    assert.deepEqual((await stats(analytics)).totals, { visitors: 1, views: 4 });
    await pool.query("UPDATE analytics_daily SET views = 2147483646");
    acquired = 0;
    await Promise.all([view(analytics, page, cookie), view(analytics, page, cookie)]);
    assert.equal(acquired, 1);
    assert.equal((await stats(analytics)).totals.views, 2147483647);
  },
);

test(
  "batches filter revoked browsers individually, combine repeats and resolve new and existing paths",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const analytics = shared(pool);
    const first = await consent(analytics);
    const second = await consent(analytics);
    const revoked = await consent(analytics);
    await withdraw(shared(pool), revoked);
    const home = analytics.page("/");
    const news = analytics.page("/news");
    const blocked = analytics.page("/blocked");
    const burst = async (requests) => {
      const responses = await Promise.all(
        requests.map(([page, cookie]) => view(analytics, page, cookie)),
      );
      for (const response of responses) {
        assert.equal(response.status, 204);
        assert.equal(response.headers.get("x-7ovr-analytics"), null);
      }
    };
    await burst([
      [home, first],
      [blocked, revoked],
      [home, second],
      [home, first],
    ]);
    await burst([
      [news, second],
      [home, first],
      [news, first],
      [blocked, revoked],
    ]);
    const report = await stats(analytics);
    assert.deepEqual(report.totals, { visitors: 2, views: 6 });
    assert.deepEqual(report.paths.items, [
      { path: "/", visitors: 2, views: 4 },
      { path: "/news", visitors: 2, views: 2 },
    ]);
    assert.equal((await pool.query("SELECT * FROM analytics_paths")).rowCount, 2);
    await withdraw(analytics, first);
    assert.deepEqual((await stats(analytics)).totals, { visitors: 1, views: 2 });
  },
);

test("a shared write waits for commit and backs off every participant if commit fails", async () => {
  const pool = unreachable();
  const commit = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let acquired = 0;
  pool.connect = async () => {
    acquired++;
    return {
      release() {},
      async query(sql) {
        if (sql === "COMMIT") {
          entered.resolve();
          return commit.promise;
        }
        return { rows: [{ allocated: 0, used: 0 }] };
      },
    };
  };
  const analytics = shared(pool);
  try {
    const cookie = await consent(analytics);
    const send = () => view(analytics, analytics.page("/"), cookie);
    let returned = 0;
    const requests = [send(), send(), send()].map((result) => result.finally(() => returned++));
    await entered.promise;
    assert.equal(returned, 0);
    commit.reject(new Error("commit failed"));
    for (const response of [...(await Promise.all(requests)), await send()])
      assert.equal(response.headers.get("x-7ovr-analytics"), "paused");
    assert.equal(acquired, 1);
  } finally {
    await pool.end();
  }
});

test(
  "a cold instance checks storage before writing, records the gap at once and resumes after pruning",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    await pool.query("INSERT INTO analytics_paths(path) VALUES ('/')");
    await pool.query(
      `INSERT INTO analytics_daily(day, views, path_id, visitor)
       SELECT current_date - (n % 300), 1, 1, gen_random_uuid() FROM generate_series(1, 15000) n;
       SELECT pg_stat_force_next_flush()`,
    );
    const warnings = [];
    const analytics = shared(pool, {
      storageBudgetMb: 1,
      retentionDays: 11,
      onWarning: (m) => warnings.push(m),
    });
    const page = analytics.page("/");
    const cookies = await Promise.all([consent(analytics), consent(analytics)]);
    const responses = await Promise.all(
      cookies.map((cookie, index) =>
        view(analytics, index ? page : analytics.page("/new"), cookie),
      ),
    );
    for (const response of responses) {
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("x-7ovr-analytics"), "paused");
      assert.ok(Number(response.headers.get("retry-after")) >= 599);
    }
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /paused collection/);
    assert.equal(await count(pool), 15000);
    assert.equal(await count(pool, "SELECT count(*)::int AS n FROM analytics_paths"), 1);
    const gaps = await pool.query("SELECT day::text, reason FROM analytics_gaps");
    assert.deepEqual(gaps.rows, [{ day: (await stats(analytics)).today, reason: "storage" }]);
    const full = await stats(analytics);
    assert.equal(full.storage.state, "full");
    assert.equal(full.storage.budgetBytes, 1048576);
    let deleted = 0;
    for (;;) {
      const batch = await analytics.purgeExpired({ apply: true, limit: 10000 });
      deleted += batch.deleted;
      if (!batch.more) {
        assert.equal(batch.analyzed, true);
        break;
      }
    }
    assert.equal(deleted, 15000 - 11 * 50);
    const pruned = await stats(analytics);
    assert.equal(pruned.storage.state, "ok");
    assert.ok(pruned.storage.allocatedBytes >= 1048576);
    assert.ok(pruned.storage.bytes < 1048576 * 0.8);
    assert.match(warnings.at(-1), /back under the budget/);
    assert.equal((await view(analytics, page, cookies[0])).headers.get("x-7ovr-analytics"), null);
    assert.equal(
      await count(pool, "SELECT count(*)::int AS n FROM analytics_daily WHERE day = current_date"),
      51,
    );
    const fresh = shared(pool, { storageBudgetMb: 1 });
    assert.equal((await view(fresh, page, cookies[1])).headers.get("x-7ovr-analytics"), null);
  },
);

test(
  "a statistics reset cannot make a large table look empty until pruning refreshes them",
  { skip: !database },
  async (t) => {
    for (const analyzed of [true, false]) {
      const { pool } = await isolated(t, true);
      const connection = await pool.connect();
      try {
        for (const sql of [
          "ALTER TABLE analytics_daily SET (autovacuum_enabled = false)",
          "INSERT INTO analytics_paths(path) VALUES ('/')",
          `INSERT INTO analytics_daily(day, views, path_id, visitor)
           SELECT current_date - (n % 300), 1, 1, gen_random_uuid() FROM generate_series(1, 15000) n`,
          ...(analyzed ? ["ANALYZE analytics_daily"] : []),
          "SELECT pg_stat_force_next_flush()",
          "SELECT pg_stat_reset_single_table_counters('analytics_daily'::regclass)",
          "INSERT INTO analytics_daily(day, views, path_id, visitor) VALUES (current_date, 1, 1, gen_random_uuid())",
          `UPDATE analytics_daily SET views = views + 1
           WHERE ctid = (SELECT ctid FROM analytics_daily WHERE day = current_date - 1 LIMIT 1)`,
          "SELECT pg_stat_force_next_flush()",
          "SELECT pg_stat_clear_snapshot()",
        ])
          await connection.query(sql);
        const live = await connection.query(
          "SELECT pg_stat_get_live_tuples('analytics_daily'::regclass)::int AS n",
        );
        assert.ok(live.rows[0].n <= 1, "statistics were reset");
      } finally {
        connection.release();
      }
      const analytics = shared(pool, { storageBudgetMb: 1, retentionDays: 11, onWarning() {} });
      const full = await stats(analytics);
      assert.equal(full.storage.state, "full", analyzed ? "analyzed" : "never analyzed");
      assert.ok(full.storage.bytes >= 1048576);
      const cookie = await consent(analytics);
      const paused = await view(analytics, analytics.page("/"), cookie);
      assert.equal(paused.headers.get("x-7ovr-analytics"), "paused");
      for (;;) if (!(await analytics.purgeExpired({ apply: true, limit: 10000 })).more) break;
      const pruned = await stats(analytics);
      assert.equal(pruned.storage.state, "ok");
      assert.ok(pruned.storage.allocatedBytes >= 1048576);
      const resumed = await view(shared(pool, { storageBudgetMb: 1 }), analytics.page("/"), cookie);
      assert.equal(resumed.headers.get("x-7ovr-analytics"), null);
    }
  },
);

test(
  "statement timeouts cancel blocked writes and reports in PostgreSQL without leaking settings",
  { skip: !database },
  async (t) => {
    const { pool, open } = await isolated(t, true);
    const analytics = shared(pool, { timeouts: { reportMs: 1000 } });
    const page = analytics.page("/");
    const cookie = await consent(analytics);
    assert.equal((await view(analytics, page, cookie)).status, 204);
    const locker = await open(1).connect();
    try {
      await locker.query("BEGIN; LOCK TABLE analytics_daily IN ACCESS EXCLUSIVE MODE");
      let started = Date.now();
      const blocked = await view(analytics, page, cookie);
      const viewMs = Date.now() - started;
      assert.equal(blocked.status, 503);
      assert.equal(blocked.headers.get("x-7ovr-analytics"), "paused");
      assert.ok(viewMs >= 1500 && viewMs < 3500, viewMs + " ms");
      started = Date.now();
      const report = await analytics.adminHandler(
        request("/api/analytics/stats", { method: "GET" }),
      );
      const reportMs = Date.now() - started;
      assert.equal(report.status, 503);
      assert.ok(reportMs >= 700 && reportMs < 2500, reportMs + " ms");
      const waiting = await locker.query(
        "SELECT count(*)::int AS n FROM pg_locks WHERE relation = 'analytics_daily'::regclass AND NOT granted",
      );
      assert.equal(waiting.rows[0].n, 0);
    } finally {
      await locker.query("ROLLBACK");
      locker.release();
    }
    const settings = await Promise.all(
      Array.from({ length: pool.totalCount || 1 }, () => pool.query("SHOW statement_timeout")),
    );
    assert.ok(settings.every(({ rows }) => rows[0].statement_timeout === "0"));
    assert.equal(pool.waitingCount, 0);
  },
);

test(
  "a full pool answers within the deadline and returns late connections",
  { skip: !database },
  async (t) => {
    const { open } = await isolated(t, true);
    const tiny = open(1);
    await tiny.query("SELECT 1");
    const analytics = shared(tiny, { timeouts: { collectionMs: 500 } });
    const page = analytics.page("/");
    const cookie = await consent(analytics);
    assert.equal((await view(analytics, page, cookie)).status, 204);
    const held = await tiny.connect();
    const started = Date.now();
    const response = await view(analytics, page, cookie);
    assert.equal(response.status, 503);
    assert.ok(Date.now() - started < 1200);
    assert.equal(tiny.waitingCount, 1);
    held.release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(tiny.waitingCount, 0);
    assert.equal(tiny.idleCount, 1);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal((await view(analytics, page, cookie)).status, 204);
    assert.equal(await count(tiny, "SELECT sum(views)::int AS n FROM analytics_daily"), 2);
  },
);

test(
  "a planned rotation keeps cached descriptors and earlier visitor cookies countable",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const before = shared(pool);
    const cached = before.page("/cached");
    const earlier = await consent(before);
    const rotated = shared(pool, { secret: "r".repeat(40), previousSecret: secret });
    const cookie = await consent(rotated);
    for (const [page, visitor] of [
      [cached, cookie],
      [cached, earlier],
      [rotated.page("/fresh"), earlier],
    ]) {
      const response = await view(rotated, page, visitor);
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("x-7ovr-analytics"), null);
    }
    assert.equal(
      rotated.page("/cached").signature,
      shared(pool, { secret: "r".repeat(40) }).page("/cached").signature,
    );
    const compromised = shared(pool, { secret: "r".repeat(40) });
    assert.equal((await view(compromised, cached, cookie)).status, 400);
    const stale = await view(compromised, compromised.page("/fresh"), earlier);
    assert.equal(stale.headers.get("x-7ovr-analytics"), "consent-required");
    assert.equal(await count(pool), 3);
  },
);

test(
  "standalone dashboards require the analytics password on every report",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, false);
    const password = randomUUID();
    const analytics = createAnalytics({
      pool,
      origin,
      secret,
      passwordHash: await hashAdminPassword(password),
    });
    const denied = await analytics.adminHandler(request("/api/analytics/stats", { method: "GET" }));
    assert.equal(denied.status, 401);
    assert.equal((await denied.json()).auth, "analytics");
    const wrong = await analytics.authHandler(
      request("/api/analytics/auth/password", { body: { password: "nope" } }),
    );
    assert.equal(wrong.status, 401);
    const login = await analytics.authHandler(
      request("/api/analytics/auth/password", {
        body: { password },
        headers: { "x-forwarded-for": "192.0.2.1" },
      }),
    );
    assert.equal(login.status, 200);
    const session = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    assert.match(session, /analytics-editor/);
    const metadata = await pool.query('SELECT "ipAddress", "userAgent" FROM analytics_session');
    assert.deepEqual(metadata.rows, [{ ipAddress: null, userAgent: null }]);
    const report = await analytics.adminHandler(
      request("/api/analytics/stats", { method: "GET", headers: { cookie: session } }),
    );
    assert.equal(report.status, 200);
    assert.equal((await report.json()).auth, "analytics");
    await analytics.authorizeAdmin(
      request("/api/analytics/stats", { method: "GET", headers: { cookie: session } }),
      "GET",
    );
    await assert.rejects(
      analytics.authorizeAdmin(request("/api/analytics/stats", { method: "GET" }), "GET"),
      AccessError,
    );
  },
);

test("a timed-out report holds its database slot until the late checkout settles", async () => {
  const pool = unreachable();
  const waiting = [];
  let released = 0;
  pool.connect = () =>
    new Promise((resolve) =>
      waiting.push(() =>
        resolve({
          release() {
            released++;
          },
        }),
      ),
    );
  const analytics = createAnalytics({
    pool,
    origin,
    secret,
    authNamespace: "cms",
    authorizeAdmin: async () => {},
    traffic: { concurrentRequests: 1 },
    timeouts: { reportMs: 100 },
  });
  try {
    assert.equal(await status(analytics, ""), 503);
    assert.equal(await status(analytics, ""), 429);
    assert.equal(waiting.length, 1);
    waiting.shift()();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(released, 1);
    assert.equal(await status(analytics, ""), 503);
    assert.equal(waiting.length, 1);
  } finally {
    for (const release of waiting) release();
    await pool.end();
  }
});

test("views sharing a slow first check get a fresh write budget without false backoff", async () => {
  const pool = unreachable();
  let writes = 0;
  let start, finish;
  const entered = new Promise((resolve) => (start = resolve));
  const check = new Promise((resolve) => (finish = resolve));
  pool.connect = async () => ({
    release() {},
    async query(sql) {
      if (sql.includes("INSERT INTO analytics_daily")) {
        writes++;
        if (writes === 1) {
          start();
          await check;
        }
      }
      return { rows: [{ allocated: 0, used: 0 }] };
    },
  });
  const analytics = createAnalytics({ pool, origin, secret, timeouts: { collectionMs: 500 } });
  const cookie = await consent(analytics);
  const send = () => view(analytics, analytics.page("/"), cookie);
  try {
    const first = send();
    await entered;
    const second = send();
    await new Promise((resolve) => setTimeout(resolve, 510));
    finish();
    for (const response of [await first, await second, await send()]) {
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("x-7ovr-analytics"), null);
    }
    assert.equal(writes, 3);
  } finally {
    finish();
    await pool.end();
  }
});

test("report authorization runs inside the bounded report gate", async () => {
  const pool = unreachable();
  let calls = 0;
  let release;
  const blocked = new Promise((resolve) => (release = resolve));
  const analytics = createAnalytics({
    pool,
    origin,
    secret,
    authNamespace: "cms",
    traffic: { concurrentRequests: 2 },
    async authorizeAdmin() {
      calls++;
      await blocked;
      throw new AccessError(401);
    },
  });
  try {
    const get = () => analytics.adminHandler(request("/api/analytics/stats", { method: "GET" }));
    const first = get();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal((await get()).status, 429);
    assert.equal(calls, 1);
    release();
    assert.equal((await first).status, 401);
    assert.equal(pool.totalCount, 0);
  } finally {
    await pool.end();
  }
});

test("a hung authorization answers at the report deadline and holds its slot until it settles", async () => {
  const pool = unreachable();
  let calls = 0;
  let settle;
  const hung = new Promise((_, reject) => (settle = reject));
  const analytics = createAnalytics({
    pool,
    origin,
    secret,
    authNamespace: "cms",
    traffic: { concurrentRequests: 2 },
    timeouts: { reportMs: 200 },
    authorizeAdmin() {
      calls++;
      return hung;
    },
  });
  const unhandled = [];
  const record = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", record);
  try {
    const get = () => analytics.adminHandler(request("/api/analytics/stats", { method: "GET" }));
    const started = Date.now();
    const timedOut = await get();
    const elapsed = Date.now() - started;
    assert.equal(timedOut.status, 503);
    assert.ok(elapsed >= 150 && elapsed < 1000, elapsed + " ms");
    assert.equal((await get()).status, 429);
    assert.equal(calls, 1);
    settle(new AccessError(401));
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal((await get()).status, 401);
    assert.equal(calls, 2);
    assert.deepEqual(unhandled, []);
    assert.equal(pool.totalCount, 0);
  } finally {
    process.off("unhandledRejection", record);
    await pool.end();
  }
});

test("authorization time counts against the report deadline", { skip: !database }, async (t) => {
  const { pool, open } = await isolated(t, true);
  const analytics = shared(pool, {
    timeouts: { reportMs: 1000 },
    async authorizeAdmin() {
      await new Promise((resolve) => setTimeout(resolve, 600));
    },
  });
  assert.equal(
    (await analytics.adminHandler(request("/api/analytics/stats", { method: "GET" }))).status,
    200,
  );
  const locker = await open(1).connect();
  try {
    await locker.query("BEGIN; LOCK TABLE analytics_daily IN ACCESS EXCLUSIVE MODE");
    const started = Date.now();
    const response = await analytics.adminHandler(
      request("/api/analytics/stats", { method: "GET" }),
    );
    const elapsed = Date.now() - started;
    assert.equal(response.status, 503);
    assert.ok(elapsed >= 900 && elapsed < 1450, elapsed + " ms");
  } finally {
    await locker.query("ROLLBACK");
    locker.release();
  }
});

test("collection admits a bounded number of concurrent requests and honors the traffic policy", async () => {
  const pool = unreachable();
  const operations = [];
  let open = true;
  const analytics = createAnalytics({
    pool,
    origin,
    secret,
    traffic: {
      concurrentRequests: 1,
      async allow(req, operation) {
        operations.push(operation);
        await new Promise((resolve) => setTimeout(resolve, 30));
        return open;
      },
    },
  });
  try {
    const cookie = await consent(analytics);
    const page = { ...analytics.page("/"), signature: "x".repeat(22) };
    const [first, second] = await Promise.all([
      view(analytics, page, cookie),
      view(analytics, page, cookie),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [400, 429]);
    open = false;
    assert.equal((await view(analytics, page, cookie)).status, 429);
    assert.deepEqual(new Set(operations), new Set(["consent", "view"]));
    assert.equal(pool.totalCount, 0);
  } finally {
    await pool.end();
  }
});

function withdraw(analytics, cookie, headers = {}) {
  return analytics.consentHandler(
    request("/api/analytics/consent", { method: "DELETE", headers: { cookie, ...headers } }),
  );
}

test(
  "withdrawal erases only this browser, invalidates cached reports and blocks replay even on another instance",
  { skip: !database },
  async (t) => {
    const { pool, open } = await isolated(t, true);
    const a = shared(pool),
      b = shared(open(2), { enabled: false, secret: "n".repeat(40), previousSecret: secret });
    const first = await consent(a),
      other = await consent(a);
    const page = a.page("/");
    const before = Date.now() - 1000;
    await view(a, page, first);
    await view(a, a.page("/other"), first);
    await view(a, page, other);
    await pool.query(
      "UPDATE analytics_daily SET day=day-1 WHERE path_id=(SELECT id FROM analytics_paths WHERE path='/other')",
    );
    const proof = await pool.query("SELECT granted_at,consent_version FROM analytics_daily");
    assert.equal(proof.rowCount, 3);
    assert.ok(
      proof.rows.every((row) => row.consent_version === 1 && row.granted_at.getTime() >= before),
    );
    assert.deepEqual((await stats(a)).totals, { visitors: 2, views: 3 });
    assert.equal((await withdraw(b, first, { origin: "https://other.test" })).status, 403);
    assert.equal((await withdraw(b, first + "x")).status, 204);
    assert.equal((await pool.query("SELECT 1 FROM analytics_revoked")).rowCount, 0);
    const response = await withdraw(b, first);
    assert.equal(response.status, 204);
    assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
    assert.equal((await withdraw(b, first)).status, 204);
    assert.deepEqual((await stats(a)).totals, { visitors: 1, views: 1 });
    await view(a, page, first);
    await view(shared(pool), a.page("/replay"), first);
    assert.equal(
      (await pool.query("SELECT 1 FROM analytics_paths WHERE path='/replay'")).rowCount,
      0,
    );
    assert.equal((await pool.query("SELECT 1 FROM analytics_daily")).rowCount, 1);
    assert.equal((await pool.query("SELECT 1 FROM analytics_revoked")).rowCount, 1);
    await pool.query("UPDATE analytics_revoked SET expires_at=now()-interval '1 second'");
    await a.purgeExpired({ apply: true });
    assert.equal((await pool.query("SELECT 1 FROM analytics_revoked")).rowCount, 0);
  },
);

test("withdrawal without a connection preserves the lookup cookie and returns a retryable failure", async () => {
  const pool = unreachable();
  try {
    const a = shared(pool);
    const res = await withdraw(a, await consent(a));
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("set-cookie"), null);
  } finally {
    await pool.end();
  }
});

test(
  "policy revisions fail closed for outdated views and old clients",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const a = shared(pool),
      b = shared(pool, { consentVersion: 2 });
    const old = await consent(a);
    assert.equal(
      (await view(b, b.page("/"), old)).headers.get("x-7ovr-analytics"),
      "consent-required",
    );
    const post = (version) =>
      b.consentHandler(request("/consent", { body: { decision: "granted", version } }));
    assert.equal((await post(1)).status, 409);
    const current = await post(2);
    await view(b, b.page("/"), current.headers.get("set-cookie").split(";")[0]);
    assert.deepEqual((await pool.query("SELECT consent_version FROM analytics_daily")).rows, [
      { consent_version: 2 },
    ]);
    assert.throws(() => shared(pool, { consentVersion: 0 }), /CONSENT_VERSION/);
  },
);

for (const { eraseFirst, batch } of [
  { eraseFirst: true, batch: false },
  { eraseFirst: false, batch: false },
  { eraseFirst: true, batch: true },
  { eraseFirst: false, batch: true },
]) {
  test(
    `withdrawal serializes with racing views, erase first = ${eraseFirst}, batch = ${batch}`,
    { skip: !database },
    async (t) => {
      const { pool, open } = await isolated(t, true);
      const a = shared(pool, { timeouts: { collectionMs: 9000 } }),
        b = shared(open(2));
      const page = a.page("/race"),
        cookie = await consent(a);
      const gate = await open(1).connect();
      async function blocked(type) {
        const until = Date.now() + 4000;
        while (Date.now() < until) {
          const lock = await gate.query(
            "SELECT 1 FROM pg_locks WHERE NOT granted AND locktype=$1 AND (relation='analytics_daily'::regclass OR classid=715721)",
            [type],
          );
          if (lock.rowCount) return;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.fail("Missing " + type + " lock");
      }
      const other = batch ? await consent(a) : null;
      const write = () =>
          other
            ? Promise.all([view(a, page, other), view(a, page, cookie)])
            : view(a, page, cookie),
        erase = () => withdraw(b, cookie);
      const ops = [];
      try {
        await gate.query("BEGIN; LOCK TABLE analytics_daily IN ACCESS EXCLUSIVE MODE");
        ops.push(eraseFirst ? erase() : write());
        await blocked("relation");
        ops.push(eraseFirst ? write() : erase());
        await blocked("advisory");
      } finally {
        await gate.query("ROLLBACK");
        gate.release();
      }
      for (const res of (await Promise.all(ops)).flat()) {
        assert.equal(res.status, 204);
        assert.equal(res.headers.get("x-7ovr-analytics"), null);
      }
      const { rows } = await pool.query("SELECT visitor FROM analytics_daily");
      assert.deepEqual(rows, other ? [{ visitor: other.split("=")[1].split(".")[0] }] : []);
    },
  );
}

test(
  "legacy cookies can erase old history but cannot count, and repeated grants preserve the lookup key",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const a = shared(pool);
    const id = randomUUID();
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const payload = id + "." + expires;
    const key = createHmac("sha256", secret).update("7ovr-analytics/visitor/v1").digest();
    const legacy =
      "__Host-7ovr-analytics=" +
      payload +
      "." +
      createHmac("sha256", key).update(payload).digest("base64url").slice(0, 22);
    await pool.query(
      "WITH p AS (INSERT INTO analytics_paths(path) VALUES ('/') RETURNING id) INSERT INTO analytics_daily(day,views,path_id,visitor) SELECT current_date,1,id,$1 FROM p",
      [id],
    );
    assert.equal(
      (await view(a, a.page("/"), legacy)).headers.get("x-7ovr-analytics"),
      "consent-required",
    );
    const renewed = await a.consentHandler(
      request("/consent", {
        headers: { cookie: legacy },
        body: { decision: "granted", version: 1 },
      }),
    );
    const updated = renewed.headers.get("set-cookie").split(";")[0];
    assert.ok(updated.startsWith("__Host-7ovr-analytics=" + payload + "."));
    assert.equal((await pool.query("SELECT 1 FROM analytics_daily")).rowCount, 1);
    assert.equal((await withdraw(a, legacy)).status, 204);
    await view(a, a.page("/"), updated);
    assert.equal((await pool.query("SELECT 1 FROM analytics_daily")).rowCount, 0);
  },
);

test("configuration warnings name settings once and never expose their values", async (t) => {
  const warnings = [];
  const make = (options) =>
    createAnalytics({ ...options, onWarning: (message) => warnings.push(message) });
  const pool = connect("postgresql://test@127.0.0.1:1/none");
  t.after(() => pool.end());
  for (const [options, setting] of [
    [{ origin: "https://private-value.test/path" }, "SITE_URL"],
    [{ origin, databaseUrl: "" }, "DATABASE_URL"],
    [{ origin, pool, secret: "private-value" }, "BETTER_AUTH_SECRET"],
    [
      { origin, pool, secret: "s".repeat(40), passwordHash: "private-value" },
      "ANALYTICS_ADMIN_PASSWORD_HASH",
    ],
  ]) {
    const admin = make(options);
    const before = warnings.length;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await admin.adminHandler(new Request(origin));
      assert.equal(result.status, 503);
      assert.deepEqual(await result.json(), { error: "unavailable" });
    }
    assert.equal(warnings.length, before + 1);
    assert.ok(warnings.at(-1).includes(setting));
    assert.doesNotMatch(warnings.at(-1), /private-value/);
  }
  assert.equal(pool.totalCount, 0);
});

test(
  "previous totals deduplicate across days and pages without changing the current report",
  { skip: !database },
  async (t) => {
    const { pool, open } = await isolated(t, true);
    const writer = open(1);
    const analytics = shared(pool, { timeZone: "Europe/Warsaw" });
    const empty = await stats(analytics, "?preset=365d");
    assert.deepEqual(empty.comparison, { status: "retention" });
    const date = (n) => addDays(empty.today, n);
    const query = `?from=${date(-7)}&to=${date(-1)}`;
    const prior = { from: date(-14), to: date(-8) };
    const missing = { ...prior, status: "insufficient_history" };
    assert.deepEqual((await stats(analytics, query)).comparison, missing);
    await pool.query("INSERT INTO analytics_paths(path) VALUES ('/current'), ('/old')");
    const a = randomUUID(),
      b = randomUUID();
    await pool.query(
      `INSERT INTO analytics_daily(day,views,path_id,visitor) VALUES
      ($1::date-365, 9,2,$2), ($1::date-13,1,2,$2), ($1::date-8,3,1,$2),
      ($1::date-8,2,2,$3), ($1::date-7,4,1,$2), ($1::date-1,2,1,$2), ($1::date,8,2,$3)`,
      [empty.today, a, b],
    );
    assert.deepEqual((await stats(analytics, query)).comparison, missing);
    await writer.query(
      "INSERT INTO analytics_daily(day,views,path_id,visitor) VALUES ($1,1,2,$2)",
      [prior.from, a],
    );
    const data = await stats(analytics, query);
    assert.deepEqual(data.comparison, {
      ...prior,
      status: "available",
      totals: { visitors: 2, views: 7 },
      gaps: [],
    });
    assert.deepEqual(data.totals, { visitors: 1, views: 6 });
    assert.deepEqual(data.paths.items, [{ path: "/current", visitors: 1, views: 6 }]);
    assert.equal(data.days.length, 7);
    assert.deepEqual(
      (await stats(analytics, query + "&sort=path&direction=asc&pageSize=10")).comparison,
      data.comparison,
    );
    await writer.query("INSERT INTO analytics_gaps VALUES ($1,'storage'), ($2,'unavailable')", [
      prior.from,
      prior.to,
    ]);
    const incomplete = await stats(analytics, query);
    assert.deepEqual(incomplete.gaps, []);
    assert.deepEqual(incomplete.comparison.gaps, [
      { day: prior.from, reason: "storage" },
      { day: prior.to, reason: "unavailable" },
    ]);
    await writer.query("DELETE FROM analytics_daily WHERE day=$1", [prior.from]);
    assert.deepEqual((await stats(analytics, query)).comparison, missing);
    await writer.query(
      "INSERT INTO analytics_daily(day,views,path_id,visitor) VALUES ($1,1,2,$2)",
      [date(-20), a],
    );
    const quiet = await stats(analytics, `?from=${date(-15)}&to=${date(-15)}`);
    assert.deepEqual(quiet.comparison.totals, { visitors: 0, views: 0 });
    assert.deepEqual((await stats(analytics, "?preset=today")).comparison.totals, {
      visitors: 1,
      views: 2,
    });
  },
);
