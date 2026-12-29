import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Client } from "pg";
import * as oldAnalytics from "analytics-stable";
import * as oldCrm from "crm-stable";
import * as analytics from "@7ovr/analytics";
import * as crm from "@7ovr/crm";
import { hashAdminPassword } from "@7ovr/core/auth";
import * as editor from "@7ovr/cms/editor";
import * as postgres from "@7ovr/cms/postgres";

const origin = "https://editor.example.test";
const site = {
  locales: ["en", "pl"],
  defaultLocale: "en",
  pages: {
    home: {
      title: { type: "text", localized: true, required: true },
      cover: { type: "image", localized: true },
    },
  },
};

function request(path, cookie = "", body) {
  return new Request(origin + path, {
    method: body ? "POST" : "GET",
    headers: { origin, cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function manifest(name) {
  const entry = import.meta.resolve(name);
  return JSON.parse(await readFile(new URL("../package.json", entry), "utf8"));
}

async function isolatedDatabase(t) {
  const database = new URL(process.env.CMS_TEST_DATABASE_URL);
  const schema = "cms_upgrade_" + randomBytes(12).toString("hex");
  const client = new Client({ connectionString: database.href });
  await client.connect();
  t.after(async () => {
    try {
      await client.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    } finally {
      await client.end();
    }
  });
  await client.query("CREATE SCHEMA " + schema);
  await client.query("SET search_path TO " + schema);
  database.searchParams.set("options", "-c search_path=" + schema);
  const url = database.href;
  return { client, url };
}

test("upgrading a shared inbox and dashboard retains consent, visits and access", async (t) => {
  const { url } = await isolatedDatabase(t);
  const password = randomUUID();
  const options = { databaseUrl: url, origin, secret: randomBytes(32).toString("hex") };
  const credentials = { ...options, passwordHash: await hashAdminPassword(password) };
  const forms = {
    newsletter: {
      label: "Newsletter",
      fields: {
        email: { type: "email", label: "Email", required: true },
        consent: { type: "consent", label: "Send me the newsletter", required: true },
      },
    },
  };
  const shared = { sharedAuth: true };
  await oldCrm.migrate(url);
  await oldAnalytics.migrate(url, shared);
  const before = oldCrm.createCrm(forms, credentials);
  const dashboard = oldAnalytics.createAnalytics({
    ...options,
    enabled: true,
    isBot: false,
    authNamespace: "crm",
    authorizeAdmin: before.authorizeAdmin,
  });
  let session;
  try {
    const login = await before.authHandler(request("/api/crm/auth/password", "", { password }));
    assert.equal(login.status, 200);
    session = login.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; ");
    const submission = await before.submit("newsletter")(
      request("/newsletter", "", { email: "reader@example.test", consent: true }),
    );
    assert.equal(submission.status, 202);
    const grant = await dashboard.consentHandler(
      request("/api/analytics/consent", "", { decision: "granted" }),
    );
    assert.equal(grant.status, 200);
    const visitor = grant.headers.get("set-cookie").split(";")[0];
    const view = await dashboard.viewHandler(
      request("/api/analytics/view", visitor, dashboard.page("/news")),
    );
    assert.equal(view.status, 204);
  } finally {
    await Promise.all([before.close(), dashboard.close()]);
  }
  for (let pass = 0; pass < 2; pass++) {
    await crm.migrate(url);
    await analytics.migrate(url, shared);
  }
  const after = crm.createCrm(forms, credentials);
  const report = analytics.createAnalytics({
    ...options,
    authNamespace: "crm",
    authorizeAdmin: after.authorizeAdmin,
  });
  try {
    const inbox = await after.adminHandler(request("/api/crm/inbox", session));
    assert.equal(inbox.status, 200);
    const { items } = await inbox.json();
    assert.equal(items.length, 1);
    const detail = await after.adminHandler(request("/api/crm/inbox?id=" + items[0].id, session));
    assert.deepEqual((await detail.json()).answers, [
      { name: "email", label: "Email", value: "reader@example.test" },
      { name: "consent", label: "Send me the newsletter", value: true },
    ]);
    const stats = await report.adminHandler(request("/api/analytics/stats", session));
    assert.equal(stats.status, 200);
    assert.deepEqual((await stats.json()).totals, { visitors: 1, views: 1 });
  } finally {
    await Promise.all([after.close(), report.close()]);
  }
});

for (const name of ["cms-stable", "cms-before-workspace"]) {
  test(`upgrade and roll back from ${name} with a live session and unpublished edits`, async (t) => {
    const previous = await manifest(name);
    const current = await manifest("@7ovr/cms");
    for (const [path, entry] of Object.entries(previous.exports)) {
      assert.deepEqual(current.exports[path], entry);
    }
    const { "cms-migrate-media": mediaCommand, ...oldCommands } = current.bin;
    assert.deepEqual(oldCommands, previous.bin);
    assert.equal(mediaCommand, "./dist/editor/migrate-media-cli.js");
    const old = await import(name + "/postgres");
    const oldEditor = await import(name + "/editor");
    const { client, url } = await isolatedDatabase(t);
    const password = randomUUID();
    const options = {
      databaseUrl: url,
      origin,
      secret: randomBytes(32).toString("hex"),
      passwordHash: await oldEditor.hashEditorPassword(password),
    };
    const migrations = async () =>
      (await client.query("SELECT name FROM cms_migrations ORDER BY name")).rows;
    const tables = async () =>
      (
        await client.query(
          "SELECT tablename FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename",
        )
      ).rows;

    await old.migrate(url);
    await client.query("CREATE TABLE site_data AS SELECT 42 AS value");
    const originalTables = await tables();
    const originalMigrations = await migrations();
    const image = randomUUID();
    await client.query(
      "INSERT INTO cms_media(id,pathname,url,width,height,bytes) VALUES ($1,'cms/media/'||$1::uuid::text||'.webp','/api/cms/media/'||$1::uuid::text,20,10,200)",
      [image],
    );
    const snapshot = (title) => ({
      path: "/",
      content: { title, cover: { id: image, alt: title } },
    });
    const store = old.openStore(site, url);
    const before = oldEditor.openEditor(site, options);
    let cookie, en, pl, history, draft, media;
    try {
      const login = await before.authHandler(request("/api/cms/auth/password", "", { password }));
      assert.equal(login.status, 200);
      cookie = login.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ");
      const entryId = await store.createEntry("pages", "home");
      en = { entryId, locale: "en" };
      pl = { entryId, locale: "pl" };
      for (const [scope, title] of [
        [en, "Hello"],
        [pl, "Witaj"],
      ]) {
        const revision = await store.saveDraft(scope, 0, snapshot(title));
        await store.publish(scope, revision);
      }
      const live = await store.readDraft(en);
      await store.saveDraft(en, live.revision, snapshot("Unpublished"));
      draft = await store.readDraft(en);
      history = await before.history(request("/api/cms/edit", cookie), en);
      media = await store.readMedia(image);
    } finally {
      await Promise.all([before.close(), store.close()]);
    }

    await client.query(
      "ALTER TABLE cms_entries ADD CONSTRAINT site_kind_check CHECK (kind <> 'posts' OR model <> 'internal')",
    );
    await Promise.all([postgres.migrate(url), postgres.migrate(url)]);
    const checks = await client.query(
      "SELECT conname FROM pg_constraint WHERE conrelid='cms_entries'::regclass AND contype='c' ORDER BY conname",
    );
    assert.deepEqual(
      checks.rows.map((row) => row.conname).filter((check) => /kind|trash/.test(check)),
      ["cms_entries_kind_check", "cms_entries_trash_check", "site_kind_check"],
    );
    const updatedTables = await tables();
    assert.deepEqual(
      updatedTables.filter(
        ({ tablename }) =>
          ![
            "cms_media_migrations",
            "cms_media_transfers",
            "cms_library_migrations",
            "cms_image_fingerprints",
            "cms_collections_migrations",
          ].includes(tablename),
      ),
      originalTables,
    );
    const ledger = await client.query("SELECT name FROM cms_media_migrations ORDER BY name");
    assert.equal(ledger.rowCount, 3);
    assert.match(ledger.rows[2].name, /^003-responsive-images\.sql:[0-9a-f]{64}$/);
    assert.match(ledger.rows[1].name, /^002-private-transfers\.sql:[0-9a-f]{64}$/);
    assert.match(ledger.rows[0].name, /^001-live-images\.sql:[0-9a-f]{64}$/);
    const indexes = await client.query(
      "SELECT indexdef FROM pg_indexes WHERE schemaname=current_schema() AND tablename='cms_history' AND indexname='cms_history_image_ids'",
    );
    assert.match(indexes.rows[0].indexdef, /USING gin/);
    assert.deepEqual(await migrations(), originalMigrations);
    assert.deepEqual((await client.query("SELECT * FROM site_data")).rows, [{ value: 42 }]);
    const upgraded = editor.openEditor(site, options);
    const reader = postgres.openStore(site, url);
    const get = () => request("/api/cms/edit", cookie);
    try {
      assert.deepEqual(await upgraded.readDraft(get(), en), draft);
      assert.deepEqual(await upgraded.history(get(), en), history);
      assert.deepEqual(await reader.readMedia(image), media);
      assert.equal(await reader.isPublishedImage(image), true);
      assert.deepEqual((await reader.readPublished(en)).content, snapshot("Hello").content);
      assert.deepEqual((await reader.readPublished(pl)).content, snapshot("Witaj").content);
      await upgraded.saveDraft(
        request("/api/cms/edit", cookie, {}),
        en,
        draft.revision,
        snapshot("Revised"),
      );
    } finally {
      await Promise.all([upgraded.close(), reader.close()]);
    }
    const shop = {
      ...site,
      collections: {
        products: {
          fields: {
            name: { type: "text", localized: true, required: true },
            setup: { type: "number" },
            price: { type: "computed", operation: "sum", operands: ["setup"] },
          },
        },
      },
    };
    const products = async () => {
      const items = postgres.openStore(shop, url);
      try {
        return await items.readCollection("products", "en");
      } finally {
        await items.close();
      }
    };
    const seller = postgres.openStore(shop, url);
    let live;
    try {
      const ids = [];
      for (const name of ["Gear", "Knob"]) {
        const entryId = await seller.createCollectionItem("products");
        ids.push(entryId);
        const shared = { entryId, locale: null };
        await seller.publish(
          shared,
          await seller.saveDraft(shared, 0, { content: { setup: 8 }, path: null }),
        );
        const item = { entryId, locale: "en" };
        await seller.publish(
          item,
          await seller.saveDraft(item, 0, { content: { name }, path: null }),
        );
      }
      await seller.reorderCollection("products", ids.toReversed());
      live = [
        { id: ids[1], name: "Knob", setup: 8, price: 8 },
        { id: ids[0], name: "Gear", setup: 8, price: 8 },
      ];
    } finally {
      await seller.close();
    }
    assert.deepEqual(await products(), live);

    await old.migrate(url);
    const rollback = oldEditor.openEditor(site, options);
    try {
      assert.deepEqual((await rollback.readDraft(get(), en)).content, snapshot("Revised").content);
      const logout = await rollback.authHandler(request("/api/cms/auth/sign-out", cookie, {}));
      assert.equal(logout.status, 200);
    } finally {
      await rollback.close();
    }
    const previousStore = old.openStore(site, url);
    try {
      assert.deepEqual(
        [...new Set((await previousStore.listEntries()).map((row) => row.kind))],
        ["pages"],
      );
      const revised = await previousStore.readDraft(en);
      await previousStore.publish(en, revised.revision);
      assert.deepEqual(
        (await previousStore.readPublished(en)).content,
        snapshot("Revised").content,
      );
      assert.deepEqual(await previousStore.reconcileRoutes(), []);
    } finally {
      await previousStore.close();
    }
    assert.deepEqual(await products(), live);
    const restarted = editor.openEditor(site, options);
    try {
      await assert.rejects(restarted.readDraft(get(), en), { status: 401 });
    } finally {
      await restarted.close();
    }
  });
}
