import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCms } from "@7ovr/cms/next";
import { migrate, openStore } from "@7ovr/cms/postgres";
import { Client } from "pg";

test("site configuration can be imported by a seed script before connecting to storage", () => {
  const config = {
    locales: ["en"],
    defaultLocale: "en",
    pages: { home: { title: { type: "text" } } },
  };
  assert.equal(createCms(config).config, config);
  assert.throws(() => createCms(config, { publicationCache: "" }), /publicationCache/);
  assert.throws(() => createCms(config, { publicationCache: "site/path" }), /publicationCache/);
  assert.throws(() => createCms({ ...config, defaultLocale: "pl" }), /Default locale/);
});

test("consumer types accept configured models and report each invalid read at its call site", async (t) => {
  const consumer = join(tmpdir(), randomUUID() + ".mts");
  const fixture = fileURLToPath(new URL("./next.test.mts", import.meta.url)).replaceAll("\\", "/");
  const calls = [
    `import { cms } from ${JSON.stringify(fixture)}`,
    'cms.read("/", "pages", "homepage")',
    'cms.read("/", "posts", "article")',
    'cms.read("/", "page", "homepage")',
    'cms.read("/", "pages", "article")',
    'cms.read("/", "posts", "unknown")',
    'cms.read("/", "globals", "footer")',
    'cms.readHostPage("homepage", "en")',
    'cms.readPage("article", "en")',
    'cms.pathFor("unknown", "en")',
    'cms.readCollection("products", "en")',
    'cms.readCollection("article", "en")',
    'cms.readCollectionItem("unknown", "id", "en")',
  ];
  await writeFile(consumer, calls.join("\n"));
  t.after(() => unlink(consumer));
  const compiler = fileURLToPath(
    new URL("bin/tsc", import.meta.resolve("typescript/package.json")),
  );
  const result = spawnSync(
    process.execPath,
    [
      compiler,
      "--ignoreConfig",
      "--strict",
      "--allowImportingTsExtensions",
      "--module",
      "nodenext",
      "--noEmit",
      "--pretty",
      "false",
      consumer,
    ],
    { encoding: "utf8" },
  );
  const diagnostics = [...result.stdout.matchAll(/^.*\.mts\((\d+),\d+\): error (TS\d+)/gm)];
  assert.deepEqual(
    diagnostics.map(([, line, code]) => [Number(line), code]),
    [
      [4, "TS2345"],
      [5, "TS2345"],
      [6, "TS2345"],
      [7, "TS2345"],
      [8, "TS2345"],
      [9, "TS2345"],
      [10, "TS2345"],
      [12, "TS2345"],
      [13, "TS2345"],
    ],
    result.stdout + result.stderr,
  );
});

test("the editor reports missing credentials without exposing server errors", async (t) => {
  const hash = process.env.CMS_ADMIN_PASSWORD_HASH;
  delete process.env.CMS_ADMIN_PASSWORD_HASH;
  t.after(() => {
    if (hash !== undefined) process.env.CMS_ADMIN_PASSWORD_HASH = hash;
  });
  const cms = createCms({
    locales: ["en"],
    defaultLocale: "en",
    pages: { home: { title: { type: "text" } } },
  });
  const response = await cms.adminHandler(new Request("https://example.com/api/cms/edit"));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "editor_not_configured" });
});

const databaseUrl = process.env.CMS_TEST_DATABASE_URL;
test(
  "named reads follow live translations without navigating",
  { skip: !databaseUrl },
  async (t) => {
    const schema = "cms_next_" + randomUUID().replaceAll("-", "");
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query("CREATE SCHEMA " + schema);
    const isolated = new URL(databaseUrl);
    isolated.searchParams.set("options", "-c search_path=" + schema);
    const previous = process.env.DATABASE_URL;
    const previousOrigin = process.env.SITE_URL;
    process.env.SITE_URL = "https://example.com";
    process.env.DATABASE_URL = isolated.href;
    t.after(async () => {
      if (previousOrigin === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = previousOrigin;
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      try {
        await admin.query("DROP SCHEMA " + schema + " CASCADE");
      } finally {
        await admin.end();
      }
    });
    await migrate(isolated.href);
    const title = { type: "text", localized: true, required: true };
    const config = {
      locales: ["en", "pl"],
      defaultLocale: "en",
      pages: { home: { title, price: { type: "number" } }, footer: { title } },
      hostPages: ["footer"],
      posts: { home: { title } },
    };
    const cms = createCms(config);
    const store = openStore(config, isolated.href);
    t.after(() => store.close());
    assert.deepEqual(await cms.staticParams(), []);
    assert.deepEqual(await cms.optionalCatchAllParams(), [{ cmsPath: [] }]);
    assert.deepEqual(await cms.paths("pages"), []);
    assert.deepEqual(await cms.sitemap(), []);
    const entryId = await store.createEntry("pages", "home");
    const shared = { entryId, locale: null };
    const en = { entryId, locale: "en" };
    const pl = { entryId, locale: "pl" };
    await store.saveDraft(shared, 0, { content: { price: 42 }, path: null });
    await store.publish(shared, 1);
    await store.saveDraft(en, 0, { content: { title: "Home" }, path: "/" });
    await store.publish(en, 1);
    await store.saveDraft(pl, 0, { content: { title: "Start" }, path: "/" });
    assert.equal(await cms.readPage("home", "pl"), null);
    assert.equal(await cms.pathFor("home", "pl"), undefined);
    assert.equal(await cms.pathFor("home", "en"), "/");
    await store.publish(pl, 1);
    assert.deepEqual(await cms.optionalCatchAllParams(), [{ cmsPath: [] }, { cmsPath: ["pl"] }]);
    const first = await cms.read("/pl", "pages", "home");
    assert.ok(first.publishedAt instanceof Date);
    assert.deepEqual(first.firstPublishedAt, first.publishedAt);
    await store.saveDraft(pl, 2, { content: { title: "Nowy" }, path: "/nowy" });
    assert.deepEqual((await cms.resolve("/pl")).publishedAt, first.publishedAt);
    assert.deepEqual(await cms.readPage("home", "pl"), { title: "Start", price: 42 });
    assert.equal(await cms.pathFor("home", "pl"), "/pl");
    await store.publish(pl, 3);
    const moved = await cms.resolve("/pl/nowy");
    assert.deepEqual(moved.firstPublishedAt, first.publishedAt);
    assert.deepEqual(moved.publishedAt, (await store.history(pl))[0].publishedAt);
    assert.ok(moved.publishedAt > first.publishedAt);
    assert.equal(await cms.pathFor("home", "pl"), "/pl/nowy");
    assert.equal((await cms.readPage("home", "pl")).title, "Nowy");
    await store.unpublish(pl, 4);
    assert.equal(await cms.readPage("home", "pl"), null);
    assert.equal(await cms.pathFor("home", "pl"), undefined);
    const footer = { entryId: await store.createEntry("pages", "footer"), locale: "en" };
    await store.saveDraft(footer, 0, { content: { title: "Footer" }, path: null });
    await store.publish(footer, 1);
    assert.deepEqual(await cms.readPage("footer", "en"), { title: "Footer" });
    assert.deepEqual(await cms.readHostPage("footer", "en"), { title: "Footer" });
    assert.equal(await cms.pathFor("footer", "en"), undefined);
    for (const kind of ["posts", "pages"]) {
      const other = { entryId: await store.createEntry(kind, "home"), locale: "en" };
      await store.saveDraft(other, 0, { content: { title: kind }, path: "/" + kind });
      await store.publish(other, 1);
      if (kind === "posts") {
        assert.equal((await cms.readPage("home", "en")).title, "Home");
        const post = await cms.read("/posts", "posts", "home");
        assert.deepEqual(post.firstPublishedAt, (await store.history(other))[0].publishedAt);
      }
    }
    await assert.rejects(cms.readPage("home", "en"), /Multiple published pages/);
    await assert.rejects(cms.pathFor("home", "en"), /Multiple published pages/);
    assert.equal(await cms.readPage("home", "pl"), null);

    const shop = {
      ...config,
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
    const site = createCms(shop);
    const items = openStore(shop, isolated.href);
    t.after(() => items.close());
    const gear = await items.createCollectionItem("products");
    const knob = await items.createCollectionItem("products");
    for (const [id, name] of [
      [gear, "Gear"],
      [knob, "Knob"],
    ]) {
      await items.saveDraft({ entryId: id, locale: null }, 0, {
        content: { setup: 8 },
        path: null,
      });
      await items.publish({ entryId: id, locale: null }, 1);
      await items.saveDraft({ entryId: id, locale: "en" }, 0, { content: { name }, path: null });
      await items.publish({ entryId: id, locale: "en" }, 1);
    }
    await items.reorderCollection("products", [knob, gear]);
    assert.deepEqual(await site.readCollection("products", "en"), [
      { id: knob, name: "Knob", setup: 8, price: 8 },
      { id: gear, name: "Gear", setup: 8, price: 8 },
    ]);
    assert.deepEqual(await site.readCollection("products", "pl"), []);
    assert.deepEqual(await site.readCollection("products", "de"), []);
    assert.equal(
      (await site.readCollectionItem("products", gear.toUpperCase(), "en")).name,
      "Gear",
    );
    assert.equal(await site.readCollectionItem("products", randomUUID(), "en"), null);
    await assert.rejects(site.readCollection("missing", "en"), /Unknown collection: missing/);
    const stricter = createCms({
      ...shop,
      collections: {
        products: {
          fields: {
            ...shop.collections.products.fields,
            setup: { type: "number", required: true },
          },
        },
      },
    });
    const bare = await items.createCollectionItem("products");
    await items.saveDraft({ entryId: bare, locale: "en" }, 0, {
      content: { name: "Bare" },
      path: null,
    });
    await items.publish({ entryId: bare, locale: "en" }, 1);
    const logged = t.mock.method(console, "error", () => {});
    assert.deepEqual(
      (await stricter.readCollection("products", "en")).map((item) => item.id),
      [knob, gear],
    );
    assert.equal(logged.mock.calls[0].arguments[1].entryId, bare);
    logged.mock.restore();
    assert.equal((await stricter.readCollectionItem("products", gear, "en")).price, 8);
    await assert.rejects(
      stricter.readCollectionItem("products", bare, "en"),
      /Missing required field: setup/,
    );
    assert.equal(await stricter.readCollectionItem("products", randomUUID(), "en"), null);
  },
);
