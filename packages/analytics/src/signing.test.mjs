import assert from "node:assert/strict";
import { test } from "node:test";
import {
  deriveKeys,
  issueVisitor,
  readCookie,
  signPage,
  verifyPage,
  verifyVisitor,
  visitorCookie,
} from "../dist/signing.js";

const keys = deriveKeys("s".repeat(32));
const other = deriveKeys("t".repeat(32));

test("page signatures are domain separated from visitor signatures", () => {
  const signature = signPage(keys, "/en/news");
  assert.ok(verifyPage(keys, "/en/news", signature));
  assert.ok(!verifyPage(keys, "/en/news/", signature));
  assert.ok(!verifyPage(other, "/en/news", signature));
  assert.ok(!verifyPage(keys, "/en/news", signature.slice(1)));
  const now = Date.now();
  const issued = issueVisitor(keys, now, 1);
  const cut = issued.value.lastIndexOf(".");
  assert.ok(!verifyPage(keys, issued.value.slice(0, cut), issued.value.slice(cut + 1)));
  assert.throws(() => deriveKeys("short"));
});

test("malformed signatures are rejected without throwing", () => {
  const signature = signPage(keys, "/");
  for (const forged of [
    "ż".repeat(22),
    "a".repeat(21) + "ż",
    "a".repeat(21) + "=",
    "a".repeat(21) + "+",
    signature + "a",
    null,
    22,
  ])
    assert.equal(verifyPage(keys, "/", forged), false);
  const issued = issueVisitor(keys, Date.now(), 1);
  const fields = issued.value.split(".");
  fields[fields.length - 1] = "ł".repeat(22);
  assert.equal(verifyVisitor(keys, fields.join("."), Date.now()), undefined);
});

test("a previous secret keeps cached descriptors and visitor cookies valid during rotation", () => {
  const rotated = deriveKeys("t".repeat(32), "s".repeat(32));
  const cachedSignature = signPage(keys, "/en/news");
  assert.ok(verifyPage(rotated, "/en/news", cachedSignature));
  assert.equal(signPage(rotated, "/en/news"), signPage(other, "/en/news"));
  assert.ok(!verifyPage(other, "/en/news", cachedSignature));
  const now = Date.now();
  const visitor = issueVisitor(keys, now, 1);
  assert.equal(verifyVisitor(rotated, visitor.value, now), visitor.visitor);
  assert.equal(verifyVisitor(other, visitor.value, now), undefined);
  const fresh = issueVisitor(rotated, now, 1);
  assert.equal(verifyVisitor(other, fresh.value, now), fresh.visitor);
  assert.equal(verifyVisitor(keys, fresh.value, now), undefined);
  assert.throws(() => deriveKeys("t".repeat(32), "short"));
});

test("visitor cookies expire on the server and reject tampering", () => {
  const now = Date.now();
  const issued = issueVisitor(keys, now, 365);
  assert.equal(issued.expiresAt, (Math.floor(now / 1000) + 365 * 86400) * 1000);
  assert.equal(verifyVisitor(keys, issued.value, now), issued.visitor);
  assert.equal(verifyVisitor(keys, issued.value, issued.expiresAt), undefined);
  assert.equal(verifyVisitor(other, issued.value, now), undefined);
  const fields = issued.value.split(".");
  fields[1] = String(Number(fields[1]) + 86400);
  assert.equal(verifyVisitor(keys, fields.join("."), now), undefined);
  assert.equal(verifyVisitor(keys, issued.value + ".x", now), undefined);
  assert.notEqual(issueVisitor(keys, now, 365).visitor, issued.visitor);
});

test("cookies are read by exact name and written host-only", () => {
  assert.equal(readCookie("a=1; 7ovr-analytics=v; b=2", "7ovr-analytics"), "v");
  assert.equal(readCookie("x7ovr-analytics=v", "7ovr-analytics"), undefined);
  assert.equal(
    visitorCookie("__Host-7ovr-analytics", "v", 60, true),
    "__Host-7ovr-analytics=v; Path=/; Max-Age=60; HttpOnly; SameSite=Lax; Secure",
  );
  assert.doesNotMatch(visitorCookie("7ovr-analytics", "v", 60, false), /Domain|Secure/);
});
