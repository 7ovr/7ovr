import assert from "node:assert/strict";
import { test } from "node:test";
import { readCollection, writeCollection } from "../../dist/admin/collection-location.js";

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
