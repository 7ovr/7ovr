import assert from "node:assert/strict";
import test from "node:test";
import { createRouteIndex, defineConfig } from "@7ovr/cms";
import { reconciledRoutes } from "../dist/routing.js";

const config = defineConfig({ locales: ["en", "pl", "de"], defaultLocale: "en" });
const home = { entryId: "home", locale: "en", path: "/" };

test("SEO links include the published translations of each entry", () => {
  const origin = "https://example.test";
  const index = createRouteIndex({ ...config, prefixDefaultLocale: true }, [
    home,
    { ...home, locale: "pl", path: "/start" },
    { entryId: "other", locale: "de", path: "/neu" },
    { ...home, locale: "fr", path: "/accueil" },
  ]);
  const seo = index.seo(origin);
  const languages = { en: origin + "/en", pl: origin + "/pl/start", "x-default": origin + "/en" };
  assert.deepEqual(seo.forPath("/pl/start"), { canonical: origin + "/pl/start", languages });
  assert.deepEqual(seo.forPath("/de/neu").languages, { de: origin + "/de/neu" });
  assert.equal(seo.forPath("/"), null);
  assert.equal(seo.forPath("/fr/accueil"), null);
  assert.deepEqual(
    seo.sitemap().map((entry) => entry.url),
    index.paths.map((path) => origin + path),
  );
  assert.deepEqual(seo.sitemap()[0].alternates, { languages });
  assert.throws(() => index.seo(origin + "/path"));
});

test("an unprefixed site can launch with one language and add translations", () => {
  const single = defineConfig({ ...config, locales: ["en"] });
  assert.deepEqual(createRouteIndex(single, [home]).paths, ["/"]);
  const routes = createRouteIndex(config, [home, { ...home, locale: "pl", path: "/cześć" }]);
  assert.equal(routes.resolve("/").status, 200);
  assert.equal(routes.resolve("/de").status, 404);
  assert.deepEqual(routes.resolve("/en"), { status: 308, location: "/" });
  assert.deepEqual(routes.resolve("/PL/cześć/"), { status: 308, location: "/pl/cze%C5%9B%C4%87" });
  assert.equal(routes.resolve(routes.paths[1]).route.locale, "pl");
});
test("prefixes all languages and omits withdrawn locales", () => {
  const routes = createRouteIndex({ ...config, prefixDefaultLocale: true }, [
    home,
    { ...home, locale: "fr" },
  ]);
  assert.deepEqual(routes.resolve("/"), { status: 307, location: "/en" });
  assert.deepEqual(routes.paths, ["/en"]);
  assert.equal(routes.resolve("/fr").status, 404);
});
test("checks final URLs across content types, locale prefixes and host routes", () => {
  for (const path of ["/pl/about", "/de", "/admin/edit", "/api", "/_next/static", "/checkout/cart"])
    assert.throws(() =>
      createRouteIndex({ ...config, reservedPaths: ["/checkout"] }, [{ ...home, path }]),
    );
  assert.throws(() => createRouteIndex(config, [home, { ...home, entryId: "post" }]));
  assert.throws(() => createRouteIndex(config, [home, { ...home, path: "/another" }]));
});

test("malformed visitor paths return a miss and invalid published paths fail validation", () => {
  const routes = createRouteIndex(config, [home]);
  for (const path of ["/%ff", "/one%2ftwo", "/%00", "//", "relative", "/%2e%2e"]) {
    assert.deepEqual(routes.resolve(path), { status: 404 });
    assert.throws(() => createRouteIndex(config, [{ ...home, path }]));
  }
});

test("route reconciliation skips pathless collection items", () => {
  const site = defineConfig({
    ...config,
    pages: { home: { title: { type: "text", localized: true } } },
    collections: { products: { fields: { name: { type: "text", localized: true } } } },
  });
  const page = { ...home, kind: "pages", model: "home", previous: "/" };
  const item = {
    entryId: "gear",
    locale: "en",
    path: null,
    kind: "collections",
    model: "products",
    previous: null,
  };
  assert.deepEqual(reconciledRoutes(site, [item, page]), [page]);
});
