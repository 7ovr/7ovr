import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Client } from "pg";
import { hashEditorPassword, openEditor } from "@7ovr/cms/editor";
import { migrate, openStore } from "@7ovr/cms/postgres";
import { createCrm, migrate as migrateCrm } from "@7ovr/crm";
import { createAnalytics, migrate as migrateAnalytics } from "@7ovr/analytics";
import { connect } from "@7ovr/core/postgres";
import { hashAdminPassword } from "@7ovr/core/auth";
import { site } from "./site.mjs";
import { checkAdmin } from "./admin-flow.mjs";
import { checkSignOut } from "./session-flow.mjs";
import { checkReturns } from "./return-flow.mjs";
import { checkPublication } from "./publication-flow.mjs";
import { checkFollowUp } from "./follow-up-flow.mjs";
import { checkAnalytics } from "./analytics-flow.mjs";

async function availablePort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

async function isolatedDatabase(t) {
  const database = new URL(process.env.CMS_TEST_DATABASE_URL);
  const schema = "cms_next_" + randomBytes(12).toString("hex");
  const client = new Client({ connectionString: database.href });
  await client.connect();
  await client.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    try {
      await client.query("DROP SCHEMA " + schema + " CASCADE");
    } finally {
      await client.end();
    }
  });
  database.searchParams.set("options", "-c search_path=" + schema);
  return { database, schema, client };
}

test("CRM owns the Analytics session without a CMS installation", async (t) => {
  const { database } = await isolatedDatabase(t);
  const pool = connect(database.href);
  const origin = "https://site.test";
  const password = randomUUID();
  const secret = randomBytes(32).toString("hex");
  try {
    await migrateCrm(pool);
    await migrateAnalytics(pool, { sharedAuth: true });
    const crm = createCrm(
      { contact: { label: "Contact", fields: { email: { type: "email", label: "Email" } } } },
      { pool, origin, secret, passwordHash: await hashAdminPassword(password) },
    );
    const analytics = createAnalytics({
      pool,
      origin,
      secret,
      authNamespace: "crm",
      authorizeAdmin: crm.authorizeAdmin,
    });
    function auth(path, body, cookie = "") {
      return crm.authHandler(
        new Request(origin + "/api/crm/auth/" + path, {
          method: "POST",
          headers: { origin, "content-type": "application/json", cookie },
          body: JSON.stringify(body),
        }),
      );
    }
    async function check(cookie, status) {
      const headers = { cookie };
      const inbox = await crm.adminHandler(new Request(origin + "/api/crm/inbox", { headers }));
      const stats = await analytics.adminHandler(
        new Request(origin + "/api/analytics/stats", { headers }),
      );
      assert.equal(inbox.status, status);
      assert.equal(stats.status, status);
      assert.equal((await stats.json()).auth, "crm");
    }
    await check("", 401);
    const login = await auth("password", { password });
    assert.equal(login.status, 200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    await check(cookie, 200);
    assert.equal((await auth("sign-out", {}, cookie)).status, 200);
    await check(cookie, 401);
  } finally {
    await pool.end();
  }
});

test("publishes a Polish draft and refreshes the public page independently of English", async (t) => {
  const { database, schema, client } = await isolatedDatabase(t);
  await migrate(database.href);
  await migrateCrm(database.href, { sharedAuth: true });
  await migrateAnalytics(database.href, { sharedAuth: true });
  const store = openStore(site, database.href);
  const entryId = await store.createEntry("pages", "home");
  const articleId = await store.createEntry("posts", "article");
  try {
    for (const [locale, title] of [
      ["pl", "Witamy"],
      ["en", "Welcome"],
    ]) {
      const scope = { entryId, locale };
      const revision = await store.saveDraft(scope, 0, { content: { title }, path: "/" });
      await store.publish(scope, revision);
      const article = { entryId: articleId, locale };
      await store.saveDraft(article, 0, {
        path: locale === "pl" ? "/wpis" : "/article",
        content: { title },
      });
      await store.publish(article, 1);
    }
  } finally {
    await store.close();
  }

  const password = randomUUID();
  const port = await availablePort();
  const origin = "http://localhost:" + port;
  const env = {
    ...process.env,
    DATABASE_URL: database.href,
    FIXTURE_CACHE: schema,
    CMS_ORIGIN: origin,
    SITE_URL: origin,
    CMS_LOCAL_MEDIA_DIRECTORY: ".cms-media",
    BLOB_READ_WRITE_TOKEN: "",
    CMS_ADMIN_PASSWORD_HASH: await hashEditorPassword(password),
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const directory = mkdtempSync(join(tmpdir(), "7ovr-site-"));
  try {
    const file = join(directory, "site.json");
    const doctor = () =>
      execFileSync(
        process.execPath,
        ["node_modules/@7ovr/core/dist/doctor-cli.js", "doctor", "--site", file, "--database"],
        { env, encoding: "utf8", stdio: "pipe" },
      );
    writeFileSync(file, JSON.stringify(site));
    assert.match(doctor(), /All requested checks passed/);
    for (const config of [
      { ...site, prefixDefaultLocale: true },
      { ...site, posts: {} },
      { ...site, hostPages: ["home"] },
    ]) {
      writeFileSync(file, JSON.stringify(config));
      assert.throws(doctor, (error) => error.status === 1 && error.stderr.includes("cms-routes"));
    }
    writeFileSync(file, JSON.stringify(site));
    assert.match(doctor(), /All requested checks passed/);
    writeFileSync(file, JSON.stringify({ ...site, reservedPaths: [...site.reservedPaths, "/en"] }));
    assert.throws(
      doctor,
      (error) => error.status === 1 && error.stderr.includes("Reserved locale prefix"),
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  execFileSync(process.execPath, [next, "build"], { env, stdio: "inherit", timeout: 180000 });
  const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", String(port)], {
    env,
    stdio: "inherit",
  });
  const stopped = once(server, "exit");
  try {
    const deadline = Date.now() + 30000;
    while (true) {
      try {
        await fetch(origin);
        break;
      } catch (error) {
        if (Date.now() > deadline || server.exitCode !== null) throw error;
        await delay(100);
      }
    }
    async function heading(path, locale, title) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.ok(html.includes('<html lang="' + locale + '">'));
      assert.ok(!html.includes("data-7ovr-field"));
      assert.ok(html.includes("<h1>" + title + "</h1>"));
    }
    function post(path, body, cookie = "") {
      return fetch(origin + path, {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    }
    assert.equal((await fetch(origin + "/cms-preview?locale=pl&entryId=" + entryId)).status, 404);
    for (const path of [
      "/admin",
      "/admin/inbox",
      "/admin/analytics",
      "/cms-preview",
      "/cms-preview/pl",
    ]) {
      const response = await fetch(origin + path, { redirect: "manual" });
      const preview = path.startsWith("/cms-preview");
      assert.equal(
        response.headers.get("content-security-policy"),
        preview ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
      );
      assert.equal(response.headers.get("x-frame-options"), preview ? "SAMEORIGIN" : "DENY");
      assert.equal(response.headers.get("referrer-policy"), "no-referrer");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    }
    assert.equal((await fetch(origin + "/privacy/unknown")).status, 404);
    await heading("/", "pl", "Witamy");
    await heading("/en", "en", "Welcome");
    assert.equal((await fetch(origin + "/unknown")).status, 404);
    await client.query("BEGIN");
    try {
      await client.query("LOCK TABLE " + schema + ".cms_drafts IN ACCESS EXCLUSIVE MODE");
      const missing = await fetch(origin + "/en/another-unknown", {
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(missing.status, 404);
    } finally {
      await client.query("ROLLBACK");
    }
    const scope = { entryId, locale: "pl" };
    const save = {
      operation: "save",
      scope,
      revision: 2,
      snapshot: { path: "/", content: { title: "Nowa oferta", seoTitle: "   " } },
    };
    assert.equal((await post("/api/cms/edit", save)).status, 401);
    const login = await post("/api/cms/auth/password", { password });
    assert.equal(login.status, 200);
    const cookie = login.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const saved = await post("/api/cms/edit", save, cookie);
    assert.equal(saved.status, 200);
    assert.equal((await post("/api/cms/edit", save, cookie)).status, 409);
    assert.equal((await fetch(origin + "/api/cms/edit")).status, 401);
    await heading("/", "pl", "Witamy");
    assert.ok((await markup("/blog")).includes('<a href="/">Witamy</a>'));
    const published = await post(
      "/api/cms/edit",
      { operation: "publish", scope, revision: await saved.json() },
      cookie,
    );
    assert.equal(published.status, 200);
    await heading("/", "pl", "Nowa oferta");
    assert.ok((await markup("/")).includes("<title>Nowa oferta</title>"));
    assert.ok((await markup("/blog")).includes('<a href="/">Nowa oferta</a>'));
    await heading("/en", "en", "Welcome");
    async function markup(path) {
      const response = await fetch(origin + path);
      assert.equal(response.status, 200);
      return response.text();
    }
    assert.ok((await markup("/blog")).includes('href="/en/article"'));
    assert.ok((await markup("/sitemap.xml")).includes("<loc>" + origin + "/en/article</loc>"));
    assert.ok((await markup("/wpis")).includes(origin + "/en/article"));
    const article = { entryId: articleId, locale: "en" };
    const edit = await post(
      "/api/cms/edit",
      {
        operation: "save",
        scope: article,
        revision: 2,
        snapshot: {
          path: "/news",
          content: { title: "News", seoTitle: "Latest news", seoDescription: "Updates in English" },
        },
      },
      cookie,
    );
    assert.equal(edit.status, 200);
    assert.equal((await fetch(origin + "/en/news")).status, 404);
    assert.equal(
      (
        await post(
          "/api/cms/edit",
          { operation: "publish", scope: article, revision: await edit.json() },
          cookie,
        )
      ).status,
      200,
    );
    const html = await markup("/en/news");
    assert.ok(html.includes("<title>Latest news</title>"));
    assert.ok(html.includes('name="description" content="Updates in English"'));
    assert.ok(html.includes('rel="canonical" href="' + origin + '/en/news"'));
    assert.ok(html.includes('hrefLang="pl" href="' + origin + '/wpis"'));
    assert.ok((await markup("/wpis")).includes('hrefLang="en" href="' + origin + '/en/news"'));
    const direct = await fetch(origin + "/en/article", { redirect: "manual" });
    assert.equal(direct.status, 308);
    assert.equal(new URL(direct.headers.get("location"), origin).href, origin + "/en/news");
    const moved = await fetch(origin + "/en/article?ref=archive", { redirect: "manual" });
    assert.equal(moved.status, 308);
    assert.equal(
      new URL(moved.headers.get("location"), origin).href,
      origin + "/en/news?ref=archive",
    );
    for (const [path, target] of [
      ["/EN/NEWS", "/en/news"],
      ["/EN/ARTICLE", "/en/news"],
      ["/PL", "/"],
    ]) {
      const bare = await fetch(origin + path, { redirect: "manual" });
      assert.equal(bare.status, 308);
      assert.equal(new URL(bare.headers.get("location"), origin).href, origin + target);
      const result = await fetch(origin + path + "?source=campaign", { redirect: "manual" });
      assert.equal(result.status, 308);
      assert.equal(
        new URL(result.headers.get("location"), origin).href,
        origin + target + "?source=campaign",
      );
    }
    assert.equal((await fetch(origin + "/%FF")).status, 404);
    const listing = await markup("/blog");
    assert.ok(listing.includes('href="/en/news"'));
    assert.ok(!listing.includes('href="/en/article"'));
    const sitemap = await markup("/sitemap.xml");
    assert.ok(sitemap.includes("<loc>" + origin + "/en/news</loc>"));
    assert.ok(!sitemap.includes(origin + "/en/article"));
    await checkAnalytics(origin, password, process.env.ANALYTICS_SCREENSHOTS, {
      seed: (today) =>
        client.query(
          `INSERT INTO ${schema}.analytics_daily(day,views,path_id,visitor)
        SELECT $1::date - last_day - (i % 7), CASE WHEN visitors=100 OR i<=60 THEN 3 ELSE 2 END,
          (SELECT id FROM ${schema}.analytics_paths WHERE path='/en'), gen_random_uuid()
        FROM (VALUES (100,8),(120,1)) periods(visitors,last_day),
          generate_series(1,visitors) AS i`,
          [today],
        ),
      gap: (today) =>
        client.query(
          `INSERT INTO ${schema}.analytics_gaps(day,reason) VALUES ($1::date-14,'storage')`,
          [today],
        ),
    });
    const failingEditor = openEditor(site, {
      databaseUrl: database.href,
      origin,
      passwordHash: env.CMS_ADMIN_PASSWORD_HASH,
      secret: env.BETTER_AUTH_SECRET,
      onPublished() {
        throw new Error("Refresh unavailable");
      },
    });
    try {
      await checkAdmin(origin, password, failingEditor.adminHandler);
      await checkSignOut(origin, password, articleId);
      await checkPublication(origin, password);
      await checkFollowUp(origin, password, client, schema);
      await checkReturns(origin, password, articleId);
    } finally {
      await failingEditor.close();
    }
  } finally {
    server.kill();
    await stopped;
  }
});
