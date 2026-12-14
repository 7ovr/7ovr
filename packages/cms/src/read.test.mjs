import assert from "node:assert/strict";
import test from "node:test";
import { createRouteIndex, read } from "@7ovr/cms";

test("reads reject missing model definitions before interpreting stored content", async () => {
  const site = { locales: ["en"], defaultLocale: "en", pages: {} };
  const store = {
    site,
    publishedRoutes: async () =>
      createRouteIndex(site, [{ entryId: "home", locale: "en", path: "/" }]),
    readPublished: async () => ({ path: "/", content: {} }),
  };
  await assert.rejects(
    read("/", { store, origin: "https://example.test", model: "pages.constructor" }),
    /Unknown model: pages\.constructor/,
  );
});

test("reads a published translation with its canonical and alternate URLs", async () => {
  const routes = createRouteIndex({ locales: ["en", "pl"], defaultLocale: "en" }, [
    { entryId: "home", locale: "en", path: "/" },
    { entryId: "home", locale: "pl", path: "/" },
  ]);
  const origin = "https://example.com";
  const store = {
    publishedRoutes: async () => assert.fail("Public reads should only load matching routes"),
    routesForPath: async (path) => {
      assert.equal(path, "/pl");
      return routes;
    },
    readPublished: async ({ entryId, locale }) => {
      assert.equal(entryId, "home");
      assert.equal(locale, "pl");
      return { path: "/", content: { title: "Witamy" } };
    },
  };
  const page = await read("/pl", { store, origin });
  assert.equal(page.status, 200);
  assert.equal(page.content.title, "Witamy");
  assert.equal(page.locale, "pl");
  assert.equal(page.alternates.canonical, origin + "/pl");
  assert.equal(page.alternates.languages.en, origin + "/");
  for (const snapshot of [null, { path: "/moved", content: {} }])
    assert.deepEqual(
      await read("/pl", {
        store: { ...store, readPublished: async () => snapshot },
        routes,
        origin,
      }),
      { status: 404 },
    );
});

test("returns redirects and missing routes before loading content", async () => {
  const routes = createRouteIndex(
    { locales: ["pl"], defaultLocale: "pl", prefixDefaultLocale: true },
    [{ entryId: "home", locale: "pl", path: "/" }],
  );
  const options = {
    routes,
    origin: "https://example.com",
    store: {
      publishedRoutes: () => assert.fail("Route index already supplied"),
      readPublished: () => assert.fail("No publication to load"),
    },
  };
  assert.deepEqual(await read("/", options), { status: 307, location: "/pl" });
  assert.deepEqual(await read("/PL", options), { status: 308, location: "/pl" });
  assert.deepEqual(await read("/missing", options), { status: 404 });
});
