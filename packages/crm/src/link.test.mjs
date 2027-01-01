import { test } from "node:test";
import assert from "node:assert/strict";
import { webLink } from "../dist/link.js";

test("web links keep the full address and gain a missing protocol", () => {
  for (const [value, expected] of [
    ["https://example.com/a?b=c#d", "https://example.com/a?b=c#d"],
    [" http://example.com ", "http://example.com/"],
    ["example.com/files/part.stl", "https://example.com/files/part.stl"],
    ["example.com:8443/x", "https://example.com:8443/x"],
    ["HTTPS://Example.com/Case", "https://example.com/Case"],
    ["https://exаmple.com/", "https://xn--exmple-4nf.com/"],
  ])
    assert.equal(webLink(value), expected);
});

test("web links reject scripts, other protocols, credentials and plain words", () => {
  for (const value of [
    "",
    " ",
    "a file",
    "model",
    "javascript:alert(1)",
    "javascript://example.com/%0Aalert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "ftp://example.com/a",
    "mailto:reader@example.com",
    "reader@example.com",
    "https://example.com@evil.test/",
    "https://user:pass@example.com/",
    "https:///",
    "https://example.com\\@evil.test",
    "https://example.com/a b",
    "https://localhost/a",
    "https://.",
  ])
    assert.equal(webLink(value), undefined, value);
});
