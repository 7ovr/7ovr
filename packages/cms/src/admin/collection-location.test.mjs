import assert from "node:assert/strict";
import { test } from "node:test";
import {
  readCollection,
  writeCollection,
  readList,
  writeList,
} from "../../dist/admin/collection-location.js";

test("CMS collection routes upgrade old bookmarks without losing list or editor state", () => {
  const url = new URL(
    "https://site.test/admin?collection=posts&entry=one&locale=pl&tab=history&q=idea#top",
  );
  assert.equal(readCollection(url, "/admin"), "posts");
  writeCollection(url, "posts", "/admin");
  assert.equal(
    url.href,
    "https://site.test/admin/posts?entry=one&locale=pl&tab=history&q=idea#top",
  );
  assert.equal(readCollection(url, "/admin"), "posts");
  writeCollection(url, "pages", "/admin");
  assert.equal(url.pathname, "/admin/pages");
  assert.equal(
    readCollection(new URL("https://site.test/team/editor/posts/"), "/team/editor/"),
    "posts",
  );
});

test("single-page CMS installs keep their current route", () => {
  const url = new URL("https://site.test/custom");
  writeCollection(url, "posts");
  assert.equal(url.href, "https://site.test/custom?collection=posts");
  assert.equal(readCollection(url), "posts");
  writeCollection(url, "pages");
  assert.equal(url.href, "https://site.test/custom");
});

test("translation filters round-trip with language and sorting, ignoring unknown values", () => {
  const params = new URLSearchParams("translation=changed&locale=en&sort=-languages");
  const parsed = readList(params, "posts");
  assert.equal(parsed.translation, "changed");
  writeList(params, { ...parsed, translation: "missing" });
  assert.equal(params.get("translation"), "missing");
  assert.equal(params.get("locale"), "en");
  assert.equal(params.get("sort"), "-languages");
  params.set("translation", "invalid");
  const clean = readList(params, "pages");
  assert.equal(clean.translation, "all");
  writeList(params, clean);
  assert.equal(params.has("translation"), false);
});

test("a configured collection opens from the shared collections route and sorts by its columns", () => {
  const url = new URL("https://site.test/admin/posts?entry=one");
  writeCollection(url, "products", "/admin");
  assert.equal(url.href, "https://site.test/admin/collections?entry=one&collection=products");
  assert.equal(readCollection(url, "/admin"), "products");
  writeCollection(url, "posts", "/admin");
  assert.equal(url.href, "https://site.test/admin/posts?entry=one");
  const single = new URL("https://site.test/custom");
  writeCollection(single, "products");
  assert.equal(single.href, "https://site.test/custom?collection=products");
  const params = new URLSearchParams("sort=-field:price");
  assert.equal(readList(params, "collections", ["price"]).sort, "-field:price");
  assert.equal(readList(new URLSearchParams("sort=model"), "collections", ["model"]).sort, "");
  assert.equal(readList(params, "collections").sort, "");
  assert.equal(readList(new URLSearchParams("sort=path"), "collections", ["price"]).sort, "");
});
