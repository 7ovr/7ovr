import { test } from "node:test";
import assert from "node:assert/strict";
import { read } from "@7ovr/cms";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { openStore, migrate, RevisionConflict } from "@7ovr/cms/postgres";

const databaseUrl = process.env.CMS_TEST_DATABASE_URL;
test("Postgres publishes and restores one scope atomically", { skip: !databaseUrl }, async (t) => {
  const schema = "cms_store_" + randomUUID().replaceAll("-", "");
  const admin = new Client({ connectionString: databaseUrl });
  await admin.connect();
  await admin.query("CREATE SCHEMA " + schema);
  t.after(async () => {
    try {
      await admin.query("DROP SCHEMA " + schema + " CASCADE");
    } finally {
      await admin.end();
    }
  });
  const isolated = new URL(databaseUrl);
  isolated.searchParams.set("options", "-c search_path=" + schema);
  const url = isolated.href;
  await Promise.all([migrate(url), migrate(url)]);
  const config = {
    locales: ["pl", "en"],
    defaultLocale: "pl",
    pages: {
      services: {
        title: { type: "text", localized: true, required: true },
        price: { type: "number", required: true },
        gallery: { type: "array", localized: true, fields: { cover: { type: "image" } } },
      },
    },
  };
  const store = openStore(config, url);
  t.after(() => store.close());
  await assert.rejects(store.createEntry("pages", "constructor"), /Unknown model: constructor/);
  const entryId = await store.createEntry("pages", "services");
  const pl = { entryId, locale: "pl" },
    en = { entryId, locale: "en" },
    shared = { entryId, locale: null };
  const path = "/services-" + randomUUID();
  await store.saveDraft(pl, 0, { content: { title: "A" }, path });
  await assert.rejects(store.publish(pl, 1, randomUUID()), /required/);
  assert.deepEqual(await store.listPendingRefreshes(), []);
  await store.saveDraft(shared, 0, { content: { price: 70 }, path: null });
  await store.publish(shared, 1);
  await store.saveDraft(en, 0, { content: { title: "English draft" }, path });
  const initialRefresh = randomUUID();
  await store.publish(pl, 1, initialRefresh);
  assert.deepEqual(await store.translationSource(en, "pl"), {
    content: { title: "A" },
    changed: false,
  });
  assert.deepEqual(await store.translationSource(pl, "en"), {
    content: { title: "English draft" },
    changed: true,
  });
  await assert.rejects(store.translationSource(pl, "pl"), /source language/);
  await assert.rejects(store.translationSource(pl, "fr"), /source language/);
  assert.deepEqual(await store.listPendingRefreshes(), [{ ...pl, title: "A" }]);
  const typed = { store, model: "pages.services", origin: "https://example.com" };
  assert.deepEqual((await read(path, typed)).content, { title: "A", price: 70 });
  const overlapping = openStore({ ...config, posts: { services: config.pages.services } }, url);
  t.after(() => overlapping.close());
  const postId = await overlapping.createEntry("posts", "services");
  await overlapping.deletePage(postId);
  assert.ok((await overlapping.listEntries()).some((row) => row.id === postId));
  const trashRefresh = randomUUID();
  await overlapping.trashPost(postId, trashRefresh);
  assert.ok(
    (await overlapping.listPendingRefreshes()).some(
      (row) => row.entryId === postId && row.locale === null,
    ),
  );
  await overlapping.completeRefresh({ entryId: postId, locale: null }, trashRefresh);
  await overlapping.deleteEntry("posts", postId);
  assert.ok(!(await overlapping.listEntries()).some((row) => row.id === postId));
  assert.deepEqual(await read(path, { ...typed, store: overlapping, model: "posts.services" }), {
    status: 404,
  });
  const changedConfig = openStore(
    {
      ...config,
      pages: { services: { ...config.pages.services, title: { type: "number", localized: true } } },
    },
    url,
  );
  t.after(() => changedConfig.close());
  await assert.rejects(read(path, { ...typed, store: changedConfig }), /Invalid value: title/);
  assert.deepEqual(await store.readMediaByIds([]), []);
  const otherConfig = openStore({ ...config, pages: {} }, url);
  t.after(() => otherConfig.close());
  assert.deepEqual(await otherConfig.listEntries(), []);
  assert.deepEqual((await otherConfig.publishedRoutes()).paths, []);
  await store.saveDraft(shared, 2, { content: { price: 80 }, path: null });
  assert.equal((await store.readPreview(pl)).content.price, 80);
  assert.equal((await store.readPreview(pl, true)).content.price, 70);
  assert.equal((await store.readPreviewDocument(pl, true)).content.price, 70);
  const review = await store.publicationReview(pl, true);
  assert.deepEqual(review.shared, { revision: 2, content: { price: 70 }, path: null });
  assert.deepEqual(review.translation, { revision: 2, content: { title: "A" }, path });
  assert.deepEqual(review.locales, ["pl"]);
  assert.ok(review.targets.some((target) => target.id === entryId && target.locale === "pl"));
  assert.deepEqual((await store.publicationReview(shared)).targets, []);
  await assert.rejects(
    store.publish(shared, 3, undefined, { locales: ["en", "pl"], sharedRevision: 2 }),
    /Published translations changed/,
  );
  await store.publish(shared, 3, undefined, { locales: review.locales, sharedRevision: 2 });
  await assert.rejects(
    store.publish(pl, 2, undefined, { locales: review.locales, sharedRevision: 2 }),
    /Shared fields changed/,
  );
  assert.equal((await store.readPreview(pl, true)).content.price, 80);
  assert.equal(await store.readPublished(en), null);
  assert.deepEqual((await store.readPublished(pl)).content, { title: "A", price: 80 });
  const edits = await Promise.allSettled(
    ["B", "C"].map((title) => store.saveDraft(pl, 2, { content: { title }, path: path + "-new" })),
  );
  assert.equal(edits.filter((e) => e.status === "fulfilled").length, 1);
  assert.ok(edits.find((e) => e.status === "rejected").reason instanceof RevisionConflict);
  const newerRefresh = randomUUID();
  await store.publish(pl, 3, newerRefresh);
  await store.completeRefresh(pl, initialRefresh);
  assert.equal(await store.pendingRefreshToken(pl), newerRefresh);
  await store.completeRefresh(pl, newerRefresh);
  assert.equal(await store.pendingRefreshToken(pl), undefined);
  assert.deepEqual(await store.listPendingRefreshes(), []);
  const before = await store.readPublished(pl);
  await store.restoreDraft(pl, 4, 2);
  assert.deepEqual(await store.readPublished(pl), before);
  assert.equal((await store.readDraft(pl)).content.title, "A");
  assert.deepEqual((await store.publishedRoutes()).resolve(path), {
    status: 308,
    location: path + "-new",
  });
  await store.publish(pl, 5);
  assert.deepEqual(
    (await store.history(pl)).map((h) => h.revision),
    [6, 4, 2],
  );
  assert.equal((await store.publishedRoutes()).resolve(path).status, 200);
  await migrate(url);
  const history = await store.history(pl);
  assert.deepEqual(await store.readPublished(pl), {
    content: { price: 80, title: "A" },
    path,
    firstPublishedAt: history.at(-1).publishedAt,
    publishedAt: history[0].publishedAt,
  });
  const other = { entryId: await store.createEntry("pages", "services"), locale: "pl" };
  const otherShared = { ...other, locale: null };
  await assert.rejects(
    store.saveDraft(en, 1, {
      path: "/en-photo",
      content: {
        title: "Unknown photo",
        gallery: [{ id: randomUUID(), cover: { id: randomUUID(), alt: "Cover" } }],
      },
    }),
    /Unknown or incomplete image upload/,
  );
  await store.saveDraft(otherShared, 0, { content: { price: 1 }, path: null });
  await store.publish(otherShared, 1);
  await store.saveDraft(other, 0, { content: { title: "Duplicate" }, path });
  await assert.rejects(store.publish(other, 1), { code: "23505" });
  assert.deepEqual(await store.history(other), []);
  assert.equal((await store.readDraft(other)).revision, 1);
  assert.equal(await store.readPublished(other), null);
  const rename = async (target, revision, nextPath) => {
    const saved = await store.saveDraft(target, revision, {
      content: { title: "Updated" },
      path: nextPath,
    });
    return store.publish(target, saved);
  };
  const middle = path + "-middle",
    latest = path + "-latest";
  await rename(pl, 6, middle);
  await rename(pl, 8, latest);
  assert.deepEqual(
    new Set(await store.publicationPaths(entryId)),
    new Set([path, path + "-new", middle, latest]),
  );
  let routes = await store.publishedRoutes();
  for (const previous of [path, path + "-new", middle]) {
    assert.deepEqual(routes.resolve(previous), { status: 308, location: latest });
    assert.ok(!routes.paths.includes(previous));
  }
  await rename(other, 1, path);
  routes = await store.publishedRoutes();
  assert.equal(routes.resolve(path).route.entryId, other.entryId);
  const replacement = path + "-replacement";
  await rename(other, 3, replacement);
  routes = await store.publishedRoutes();
  assert.deepEqual(routes.resolve(path), { status: 308, location: replacement });
  assert.deepEqual(routes.resolve(middle), { status: 308, location: latest });

  const renamedConfig = openStore(
    {
      ...config,
      prefixDefaultLocale: true,
      hostPages: ["navigation"],
      pages: {
        ...config.pages,
        navigation: { label: { type: "text", localized: true, required: true } },
      },
    },
    url,
  );
  t.after(() => renamedConfig.close());
  const plan = await renamedConfig.reconcileRoutes();
  assert.equal(plan.length, 2);
  assert.deepEqual(await renamedConfig.reconcileRoutes(true), plan);
  assert.deepEqual(await renamedConfig.reconcileRoutes(), []);
  assert.equal(await renamedConfig.redirectForPath(latest), "/pl" + latest);
  assert.equal(await otherConfig.redirectForPath(middle), null);
  assert.equal(await otherConfig.readPublished(pl), null);
  const [global, duplicate] = await Promise.all(
    [1, 2].map(() => renamedConfig.createEntry("pages", "navigation")),
  );
  assert.equal(global, duplicate);
  const globalScope = { entryId: global, locale: "en" };
  await renamedConfig.saveDraft(globalScope, 0, { path: null, content: { label: "Menu" } });
  await renamedConfig.publish(globalScope, 1);
  assert.deepEqual(await renamedConfig.readHostPage("navigation", "en"), { label: "Menu" });
  assert.equal(await renamedConfig.readHostPage("navigation", "pl"), null);
  assert.equal((await renamedConfig.publishedRoutes()).paths.length, 2);
  assert.equal((await renamedConfig.readPreviewDocument(globalScope)).kind, "pages");
  const withdrawalRefresh = randomUUID();
  await renamedConfig.unpublish(globalScope, 2, withdrawalRefresh);
  assert.equal(await renamedConfig.pendingRefreshToken(globalScope), withdrawalRefresh);
  assert.equal(await renamedConfig.readHostPage("navigation", "en"), null);
  assert.equal((await renamedConfig.history(globalScope)).length, 1);
  await assert.rejects(renamedConfig.unpublish(pl, 2), RevisionConflict);
  await renamedConfig.unpublish(pl, 10);
  assert.equal((await renamedConfig.publishedRoutes()).resolve(latest).status, 404);
  await renamedConfig.deletePage(other.entryId);
  await renamedConfig.deletePage(other.entryId);
  assert.equal(
    (await renamedConfig.listEntries()).some((row) => row.id === other.entryId),
    false,
  );
  assert.deepEqual(await renamedConfig.history(other), []);
  assert.equal(await renamedConfig.readDraft(otherShared), null);
  assert.equal(await renamedConfig.redirectForPath(path), null);
  assert.equal((await renamedConfig.publishedRoutes()).paths.length, 0);
});

test(
  "reapplies the development baseline safely and reconciles the original root atomically",
  { skip: !databaseUrl },
  async (t) => {
    const schema = "cms_upgrade_" + randomUUID().replaceAll("-", "");
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query("CREATE SCHEMA " + schema);
    t.after(async () => {
      try {
        await admin.query("DROP SCHEMA " + schema + " CASCADE");
      } finally {
        await admin.end();
      }
    });
    const url = new URL(databaseUrl);
    url.searchParams.set("options", "-c search_path=" + schema);
    await admin.query("SET search_path TO " + schema);
    await migrate(url.href);
    const id = randomUUID();
    await admin.query("INSERT INTO cms_entries VALUES ($1,'pages','home')", [id]);
    await admin.query("INSERT INTO cms_history VALUES ($1,'en',2,'{}','/',now())", [id]);
    await admin.query("INSERT INTO cms_drafts VALUES ($1,'en',2,'{}','/',2,'/')", [id]);
    await admin.query("INSERT INTO cms_route_redirects VALUES ('/welcome',$1,'en')", [id]);
    await migrate(url.href);
    const config = {
      locales: ["en", "pl"],
      defaultLocale: "en",
      prefixDefaultLocale: true,
      pages: { home: {} },
    };
    const store = openStore(config, url.href);
    t.after(() => store.close());
    const invalid = openStore(
      { ...config, pages: { home: { title: { type: "text", localized: true, required: true } } } },
      url.href,
    );
    t.after(() => invalid.close());
    await assert.rejects(invalid.reconcileRoutes(true), new RegExp(id + "/en.*title"));
    const changes = await store.reconcileRoutes();
    assert.deepEqual(changes, [{ entryId: id, locale: "en", previous: "/", next: "/en" }]);
    assert.equal(
      (await admin.query("SELECT public_path FROM cms_drafts")).rows[0].public_path,
      "/",
    );
    const directory = await mkdtemp(join(tmpdir(), "cms-route-upgrade-"));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const configFile = join(directory, "site.mjs");
    await writeFile(configFile, "export const site = " + JSON.stringify(config));
    function command(...args) {
      const result = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../dist/postgres/routes-cli.js", import.meta.url)),
          configFile,
          ...args,
        ],
        { cwd: directory, env: { ...process.env, DATABASE_URL: url.href }, encoding: "utf8" },
      );
      assert.equal(result.status, 0, result.stderr);
      return JSON.parse(result.stdout);
    }
    assert.deepEqual(command(), { applied: false, changes });
    assert.equal(
      (await admin.query("SELECT public_path FROM cms_drafts")).rows[0].public_path,
      "/",
    );
    assert.deepEqual(command("--apply"), { applied: true, changes });
    assert.deepEqual(command(), { applied: false, changes: [] });
    for (const source of ["/", "/welcome", "/EN"])
      assert.deepEqual(await store.redirect(source), { status: 308, location: "/en" });
    assert.equal((await store.publishedRoutes()).resolve("/en").status, 200);
    const plScope = { entryId: id, locale: "pl" };
    await store.saveDraft(plScope, 0, { path: "/", content: {} });
    await store.publish(plScope, 1);
    const unprefixedEn = openStore({ ...config, prefixDefaultLocale: false }, url.href);
    t.after(() => unprefixedEn.close());
    await unprefixedEn.reconcileRoutes(true);
    const switched = openStore(
      { ...config, prefixDefaultLocale: false, defaultLocale: "pl" },
      url.href,
    );
    t.after(() => switched.close());
    await assert.rejects(switched.publish(plScope, 2), /cms-routes/);
    const swap = await switched.reconcileRoutes();
    assert.equal(swap.find((change) => change.previous === "/").reusedBy, id + "/pl");
    assert.deepEqual(await switched.reconcileRoutes(true), swap);
    assert.equal((await switched.publishedRoutes()).resolve("/").route.locale, "pl");
    assert.equal(await switched.redirect("/"), null);
    assert.deepEqual(await switched.redirect("/pl"), { status: 308, location: "/" });
    assert.deepEqual(await switched.redirect("/welcome"), { status: 308, location: "/en" });
    async function checkLookups(active, paths) {
      const all = await active.publishedRoutes();
      for (const input of paths) {
        const indexed = await active.routesForPath(input);
        const match = all.resolve(input);
        assert.deepEqual(indexed.resolve(input), match, input);
        if (match.status === 200)
          assert.deepEqual(
            indexed.seo("https://site.test").forPath(input),
            all.seo("https://site.test").forPath(input),
          );
      }
    }
    const probes = ["/", "/en", "/pl", "/EN", "/PL", "/welcome", "/unknown", "/de", "/%ff"];
    await checkLookups(switched, probes);
    await store.reconcileRoutes(true);
    await checkLookups(store, probes);
    const duplicate = await store.createEntry("pages", "home");
    const scope = { entryId: duplicate, locale: "en" };
    await store.saveDraft(scope, 0, { path: "/Case", content: {} });
    await store.publish(scope, 1);
    const competing = { entryId: await store.createEntry("pages", "home"), locale: "en" };
    await store.saveDraft(competing, 0, { path: "/CASE", content: {} });
    await assert.rejects(store.publish(competing, 1), { code: "23505" });
    assert.equal(await store.readPublished(competing), null);
    await admin.query("UPDATE cms_migrations SET name='000-unknown' WHERE name LIKE '001-%'");
    await assert.rejects(migrate(url.href), /applied CMS migration/);
    assert.equal((await store.readPublished(scope)).path, "/Case");
  },
);

test(
  "collection items keep a manual order and publish per language without a path",
  { skip: !databaseUrl },
  async (t) => {
    const schema = "cms_items_" + randomUUID().replaceAll("-", "");
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query("CREATE SCHEMA " + schema);
    t.after(async () => {
      try {
        await admin.query("DROP SCHEMA " + schema + " CASCADE");
      } finally {
        await admin.end();
      }
    });
    const isolated = new URL(databaseUrl);
    isolated.searchParams.set("options", "-c search_path=" + schema);
    const url = isolated.href;
    const legacy = {
      locales: ["pl", "en"],
      defaultLocale: "pl",
      pages: { home: { title: { type: "text", localized: true, required: true } } },
    };
    await migrate(url);
    const before = openStore(legacy, url);
    const home = { entryId: await before.createEntry("pages", "home"), locale: "pl" };
    await before.saveDraft(home, 0, { content: { title: "Start" }, path: "/" });
    await before.publish(home, 1);
    await before.close();
    await Promise.all([migrate(url), migrate(url)]);
    const config = {
      ...legacy,
      collections: {
        products: {
          rowLabel: "name",
          fields: {
            name: { type: "text", localized: true, required: true },
            setup: { type: "number", required: true },
            printing: { type: "number" },
            delivery: { type: "number" },
            price: {
              type: "computed",
              operation: "sum",
              operands: ["setup", "printing", "delivery"],
            },
            promo: { type: "checkbox" },
          },
        },
        faq: { fields: { question: { type: "text" } } },
      },
    };
    const store = openStore(config, url);
    t.after(() => store.close());
    await assert.rejects(store.createCollectionItem("missing"), /Unknown collection: missing/);
    await assert.rejects(store.readCollection("missing", "pl"), /Unknown collection: missing/);
    const seeded = "7b1d4c5e-3f1a-4f0e-8a6b-0c9d2e4f6a10";
    const gear = await store.createCollectionItem("products", seeded);
    assert.equal(gear, seeded);
    assert.equal(await store.createCollectionItem("products", seeded.toUpperCase()), seeded);
    await assert.rejects(store.createCollectionItem("faq", seeded), /Invalid collection item ID/);
    await assert.rejects(
      store.createCollectionItem("products", "11111111-1111-1111-1111-111111111111"),
      /Invalid collection item ID/,
    );
    const first = { entryId: randomUUID(), locale: null };
    const create = { kind: "collections", model: "products" };
    const draft = (content) => ({ content, path: null });
    await assert.rejects(store.saveDraft(first, 0, draft({ other: 1 }), { create }), /other/);
    await assert.rejects(store.saveDraft(first, 0, draft({ setup: 8 })), /Unknown entry/);
    await assert.rejects(
      store.saveDraft(first, 0, draft({}), { create: { ...create, model: "missing" } }),
      /Unknown/,
    );
    assert.equal(await store.saveDraft(first, 0, draft({ setup: 8 }), { create }), 1);
    await assert.rejects(store.saveDraft(first, 0, draft({}), { create }), RevisionConflict);
    await assert.rejects(
      store.saveDraft({ ...first, locale: "pl" }, 0, draft({}), {
        create: { ...create, model: "faq" },
      }),
      /Unknown entry/,
    );
    await store.deleteEntry("collections", first.entryId);
    const planter = await store.createCollectionItem("products");
    const knob = await store.createCollectionItem("products");
    const question = await store.createCollectionItem("faq");
    const items = async () =>
      (await store.listEntries()).filter((row) => row.kind === "collections").map((row) => row.id);
    assert.deepEqual([...new Set(await items())], [question, gear, planter, knob]);

    const shared = (entryId) => ({ entryId, locale: null });
    const pl = (entryId) => ({ entryId, locale: "pl" });
    const en = (entryId) => ({ entryId, locale: "en" });
    await assert.rejects(
      store.saveDraft(shared(gear), 0, { content: { setup: 8, price: 1 }, path: null }),
      /Invalid value for computed field: price/,
    );
    await assert.rejects(
      store.saveDraft(pl(gear), 0, { content: { name: "Koło" }, path: "/gear" }),
      /Invalid path for a collection item/,
    );
    await store.saveDraft(pl(gear), 0, { content: { name: "Koło zębate" }, path: null });
    await assert.rejects(store.publish(pl(gear), 1), /Missing required field: setup/);
    await store.saveDraft(shared(gear), 0, {
      content: { setup: 8, printing: 38, delivery: 15, promo: true },
      path: null,
    });
    assert.deepEqual(await store.readCollection("products", "pl"), []);
    await store.publish(shared(gear), 1);
    await store.publish(pl(gear), 1);
    const live = {
      id: gear,
      name: "Koło zębate",
      setup: 8,
      printing: 38,
      delivery: 15,
      promo: true,
      price: 61,
    };
    assert.deepEqual(await store.readCollection("products", "pl"), [live]);
    assert.deepEqual(await store.readCollection("products", "en"), []);
    assert.deepEqual(await store.readCollection("products", "de"), []);
    assert.deepEqual(await store.readCollectionItem("products", gear, "pl"), live);
    assert.equal(await store.readCollectionItem("products", gear, "en"), null);
    assert.equal(await store.readCollectionItem("products", "not-an-id", "pl"), null);
    assert.equal(await store.readCollectionItem("faq", gear, "pl"), null);

    await store.saveDraft(shared(gear), 2, { content: { setup: 0.1, printing: 0.2 }, path: null });
    await store.saveDraft(en(gear), 0, { content: { name: "Herringbone gear" }, path: null });
    assert.deepEqual(await store.readCollection("products", "pl"), [live]);
    assert.deepEqual(await store.listCollectionDrafts("products", "en"), [
      { id: gear, content: { setup: 0.1, printing: 0.2, name: "Herringbone gear", price: 0.3 } },
      { id: planter, content: { price: 0 } },
      { id: knob, content: { price: 0 } },
    ]);
    await store.restoreDraft(shared(gear), 3, 2);
    await admin.query(
      `UPDATE ${schema}.cms_drafts SET content=content||'{"price":5}' WHERE entry_id=$1 AND scope=''`,
      [gear],
    );
    await admin.query(
      `UPDATE ${schema}.cms_history SET content=content||'{"price":5}' WHERE entry_id=$1 AND scope=''`,
      [gear],
    );
    assert.equal("price" in (await store.readDraft(shared(gear))).content, false);
    await store.saveDraft(pl(gear), 2, { content: { name: "Koło zębate" }, path: null });
    await store.publish(pl(gear), 3);
    await store.publish(shared(gear), 4);
    assert.equal("price" in (await store.history(shared(gear)))[0].content, false);
    assert.equal((await store.readCollectionItem("products", gear, "pl")).price, 61);
    await store.restoreDraft(shared(gear), 5, 2);
    assert.equal("price" in (await store.readDraft(shared(gear))).content, false);
    await store.publish(shared(gear), 6);

    for (const [id, name] of [
      [planter, "Osłonka"],
      [knob, "Gałka"],
    ]) {
      await store.saveDraft(shared(id), 0, { content: { setup: 8 }, path: null });
      await store.publish(shared(id), 1);
      await store.saveDraft(pl(id), 0, { content: { name }, path: null });
      await store.publish(pl(id), 1);
    }
    const order = async () => (await store.readCollection("products", "pl")).map((item) => item.id);
    assert.deepEqual(await order(), [gear, planter, knob]);
    const token = randomUUID();
    await assert.rejects(
      store.reorderCollection("products", [knob, gear], { expected: [planter, gear, knob] }),
      /Collection order changed/,
    );
    assert.deepEqual(await order(), [gear, planter, knob]);
    await store.reorderCollection("products", [knob, gear], {
      expected: [gear, planter, knob],
      refreshToken: token,
    });
    assert.deepEqual(await order(), [knob, gear, planter]);
    assert.deepEqual(
      (await store.listPendingRefreshes()).map((row) => [row.entryId, row.title]),
      [[knob, "Gałka"]],
    );
    await store.completeRefresh(shared(knob), token);
    await assert.rejects(
      store.reorderCollection("products", [question]),
      /Unknown collection item/,
    );
    await assert.rejects(
      store.reorderCollection("products", [gear, gear]),
      /Invalid collection order/,
    );
    assert.deepEqual([...new Set(await items())], [question, knob, gear, planter]);

    assert.deepEqual((await store.publishedRoutes()).paths, ["/"]);
    assert.deepEqual(await store.reconcileRoutes(), []);
    await store.saveDraft(home, 2, { content: { title: "Nowy start" }, path: "/" });
    await store.publish(home, 3);

    await store.unpublish(pl(gear), 4);
    assert.deepEqual(await order(), [knob, planter]);
    await store.publish(pl(gear), 5);
    await store.trashCollectionItem(knob);
    assert.deepEqual(await order(), [gear, planter]);
    assert.deepEqual(await store.listTrashedCollectionItems("products", "pl", 0), [
      { id: knob, title: "Gałka" },
    ]);
    assert.deepEqual(await store.listTrashedPosts("pl", 0), []);
    assert.equal(await store.createCollectionItem("products", knob), null);
    await assert.rejects(store.reorderCollection("products", [knob]), /Unknown collection item/);
    await store.reorderCollection("products", [planter, gear]);
    await store.recoverPost(knob);
    assert.equal((await items()).includes(knob), false);
    await store.recoverCollectionItem(knob);
    assert.equal(await store.createCollectionItem("products", knob), knob);
    assert.deepEqual([...new Set(await items())], [question, planter, gear, knob]);
    assert.deepEqual(await order(), [planter, gear]);

    const older = openStore(legacy, url);
    t.after(() => older.close());
    assert.deepEqual(
      (await older.listEntries()).map((row) => row.kind),
      ["pages"],
    );
    assert.equal((await older.readPublished(home)).content.title, "Nowy start");
    assert.deepEqual(await older.reconcileRoutes(), []);
  },
);
