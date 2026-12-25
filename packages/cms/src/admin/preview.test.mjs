import assert from "node:assert/strict";
import test from "node:test";
import { previewPathname } from "../../dist/admin/preview.js";

test("accepts same-origin pathnames for the page preview", () => {
  assert.equal(previewPathname("/cms-preview"), "/cms-preview");
  assert.equal(previewPathname("/preview/../draft"), "/draft");
});

test("rejects missing, relative, and external preview paths", () => {
  for (const value of [
    undefined,
    "",
    "preview",
    "//evil.example/preview",
    "/\\evil.example",
    "https://evil.example/preview",
    "javascript:alert(1)",
    "/preview?entryId=1",
    "/preview#top",
    "/pre view",
  ])
    assert.equal(previewPathname(value), null, String(value));
});
