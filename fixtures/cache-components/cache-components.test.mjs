import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { hashEditorPassword } from "@7ovr/cms/editor";
import { migrate, openStore } from "@7ovr/cms/postgres";
import { migrate as migrateCrm } from "@7ovr/crm";
import { availablePort, isolatedDatabase, withSite } from "./next-server.mjs";
import { site } from "./site.mjs";

test("Cache Components serve the first publication and refresh a prerendered homepage", async (t) => {
  const { database } = await isolatedDatabase(t);
  await migrate(database.href);
  await migrateCrm(database.href, { sharedAuth: true });
  const password = randomUUID();
  const origin = "http://localhost:" + (await availablePort());
  const env = {
    ...process.env,
    DATABASE_URL: database.href,
    SITE_URL: origin,
    CMS_ORIGIN: origin,
    CMS_ADMIN_PASSWORD_HASH: await hashEditorPassword(password),
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    NEXT_TELEMETRY_DISABLED: "1",
  };
  const store = openStore(site, database.href);
  t.after(() => store.close());

  async function live(title) {
    const response = await fetch(origin);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes("<title>" + title + "</title>"), "stale metadata");
    assert.ok(html.includes("<h1>" + title + "</h1>"), "stale heading");
  }
  async function cacheState(path) {
    const response = await fetch(origin + path);
    await response.text();
    return response.headers.get("x-nextjs-cache");
  }
  async function settled(path, title) {
    await delay(4000);
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, "a visit during publication left a missing page behind");
    assert.ok((await response.text()).includes("<h1>" + title + "</h1>"), "stale heading");
  }
  async function sitemap() {
    const response = await fetch(origin + "/sitemap.xml");
    assert.equal(response.status, 200);
    return response.text();
  }
  async function signIn() {
    const login = await fetch(origin + "/api/cms/auth/password", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    assert.equal(login.status, 200);
    return login.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
  }
  async function publish(scope, revision, cookie) {
    const response = await fetch(origin + "/api/cms/edit", {
      method: "POST",
      headers: { origin, cookie, "content-type": "application/json" },
      body: JSON.stringify({ operation: "publish", scope, revision }),
    });
    assert.equal(response.status, 200);
  }
  const scope = await withSite(env, async () => {
    assert.equal((await fetch(origin)).status, 404);
    assert.doesNotMatch(await sitemap(), /<loc>/);
    const scope = { entryId: await store.createEntry("pages", "home"), locale: "pl" };
    const revision = await store.saveDraft(scope, 0, { path: "/", content: { title: "First" } });
    assert.equal((await fetch(origin)).status, 404);
    const cookie = await signIn();
    const preview = origin + "/cms-preview?locale=pl&entryId=" + scope.entryId;
    const draft = await fetch(preview, { headers: { cookie } });
    assert.equal(draft.status, 200);
    assert.match(draft.headers.get("cache-control"), /private/);
    assert.match(draft.headers.get("cache-control"), /no-store/);
    assert.match(await draft.text(), /<h1>First<\/h1>/);
    const signedOut = await fetch(preview);
    assert.ok(signedOut.status === 200 || signedOut.status === 404);
    assert.match(signedOut.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(await signedOut.text(), /First/);
    await publish(scope, revision, cookie);
    await live("First");
    assert.ok((await sitemap()).includes("<loc>" + origin + "/</loc>"));
    const result = await fetch(origin + "/api/contact", {
      method: "POST",
      headers: { origin, accept: "text/html" },
      body: new URLSearchParams({ email: "reader@example.test", message: "Hello" }),
      redirect: "manual",
    });
    assert.equal(result.status, 303);
    assert.equal(new URL(result.headers.get("location"), origin).href, origin + "/contact/sent");
    assert.match(await (await fetch(origin + "/contact/sent")).text(), /<h1>Thanks<\/h1>/);
    return scope;
  });
  await withSite(env, async () => {
    for (const path of ["/", "/sitemap.xml"]) {
      const response = await fetch(origin + path);
      assert.equal(response.headers.get("x-nextjs-cache"), "HIT", path);
    }
    await live("First");
    const revision = await store.saveDraft(scope, 2, { path: "/", content: { title: "Updated" } });
    await live("First");
    const cookie = await signIn();
    await publish(scope, revision, cookie);
    await live("Updated");
    await live("Updated");
    assert.equal(await cacheState("/"), "HIT");
    await delay(4000);
    assert.notEqual(await cacheState("/"), "HIT", "publishing must refresh overlapping renders");
    await live("Updated");
    const missing = await fetch(origin + "/en");
    assert.ok(missing.status === 200 || missing.status === 404);
    assert.doesNotMatch(await missing.text(), /<h1>Updated<\/h1>/);
    const translation = { ...scope, locale: "en" };
    const english = await store.saveDraft(translation, 0, {
      path: "/",
      content: { title: "Welcome" },
    });
    await publish(translation, english, cookie);
    await settled("/en", "Welcome");
    assert.ok((await sitemap()).includes("<loc>" + origin + "/en</loc>"));
    await live("Updated");
  });
});
