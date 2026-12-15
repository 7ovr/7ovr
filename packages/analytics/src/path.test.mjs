import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalPath, defaultExcludedPaths, excludedPathList, isExcluded } from "../dist/path.js";

test("canonical paths drop trailing slashes and resolve dot segments", () => {
  assert.equal(canonicalPath("/"), "/");
  assert.equal(canonicalPath("/en/news/"), "/en/news");
  assert.equal(canonicalPath("/en/./a/../news"), "/en/news");
  assert.equal(canonicalPath("/zażółć"), "/za%C5%BC%C3%B3%C5%82%C4%87");
  assert.equal(canonicalPath("/za%c5%bc"), "/za%C5%BC");
  for (const value of ["/", "/en/news", "/za%C5%BC", "/a%20b", "/it's"])
    assert.equal(canonicalPath(canonicalPath(value)), canonicalPath(value));
});

test("percent-encoded aliases resolve before excluded prefixes are checked", () => {
  const excluded = excludedPathList();
  for (const alias of [
    "/%61dmin",
    "/%41DMIN/analytics",
    "/%2e%2e/admin",
    "/x/%2E%2E/api/analytics",
    "/%5Fnext/static",
    "/cms%2Dpreview/en",
  ])
    assert.ok(isExcluded(canonicalPath(alias), excluded), alias);
  for (const value of ["/admin%2Fx", "/a%5Cb", "/a%00", "/a%1f", "/a%7F", "/a%zz", "/a%4", "/%"])
    assert.throws(() => canonicalPath(value), TypeError, value);
});

test("paths with queries, fragments, controls or excess length are rejected", () => {
  for (const value of [
    "",
    "news",
    "//evil.test/x",
    "/a?b=1",
    "/a#top",
    "/a\\b",
    "/a b",
    "/a\u0000",
    "/a//b",
  ])
    assert.throws(() => canonicalPath(value), TypeError, value);
  assert.equal(canonicalPath("/" + "a".repeat(511)).length, 512);
  assert.throws(() => canonicalPath("/" + "a".repeat(512)), TypeError);
  assert.throws(() => canonicalPath("/" + "ż".repeat(100)), TypeError);
});

test("excluded prefixes match whole segments without case tricks", () => {
  const excluded = excludedPathList(["/private"]);
  assert.ok(isExcluded("/admin", excluded));
  assert.ok(isExcluded("/ADMIN/analytics", excluded));
  assert.ok(isExcluded("/api/analytics/view", excluded));
  assert.ok(!isExcluded("/administration", excluded));
  assert.ok(!isExcluded("/", excluded));
  assert.ok(isExcluded("/private/notes", excluded));
  assert.ok(isExcluded("/_next/data", excluded));
  assert.deepEqual(excludedPathList(), [...defaultExcludedPaths]);
  assert.deepEqual(excludedPathList(["/admin"]), [...defaultExcludedPaths]);
  assert.throws(() => excludedPathList(["/"]), TypeError);
  assert.throws(() => excludedPathList(["/admin/"]), TypeError);
  assert.throws(() => excludedPathList(["/%61"]), TypeError);
  assert.throws(() => excludedPathList(Array.from({ length: 33 }, (_, n) => "/p" + n)), TypeError);
});
