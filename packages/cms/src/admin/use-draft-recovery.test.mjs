import assert from "node:assert/strict";
import test from "node:test";
import { afterSessionLoss, readRecovery } from "../../dist/admin/use-draft-recovery.js";

test("only a reload with a history marker can check a copy", () => {
  const copy = { expiresAt: Date.now() + 60000, value: "ciphertext" };
  const raw = JSON.stringify(copy);
  for (const navigation of ["navigate", "back_forward", undefined])
    assert.equal(readRecovery(raw, "marker", navigation).kind, "unverified");
  for (const missing of [undefined, null, ""])
    assert.equal(readRecovery(raw, missing, "reload").kind, "unverified");
  assert.deepEqual(readRecovery(raw, "marker", "reload"), {
    kind: "checking",
    marker: "marker",
    copy,
  });
});

test("rechecking a copy preserves its deadline and rejects expired or malformed storage", (t) => {
  const now = Date.now();
  const raw = JSON.stringify({ value: "ciphertext", expiresAt: now + 50 });
  const time = t.mock.method(Date, "now", () => now);
  assert.equal(readRecovery(raw, "marker", "reload").copy.expiresAt, now + 50);
  time.mock.mockImplementation(() => now + 50);
  for (const entry of [
    raw,
    "invalid",
    "null",
    "{}",
    JSON.stringify({ value: "", expiresAt: now + 200 }),
  ])
    assert.equal(readRecovery(entry, "marker", "reload").kind, "rejected");
});

test("a session ending before Restore reports a discarded copy, not a renewed opt-in", () => {
  const copy = { value: "encrypted", expiresAt: Date.now() + 10000 };
  for (const kind of ["checking", "retry", "active"]) {
    const next = afterSessionLoss({ kind, copy });
    assert.deepEqual(next, { kind: "revoked" });
    assert.deepEqual(afterSessionLoss(next), next);
  }
  assert.deepEqual(afterSessionLoss({ kind: "active", copy: null }), { kind: "reauthenticated" });
  assert.deepEqual(afterSessionLoss({ kind: "enabling" }), { kind: "reauthenticated" });
  assert.deepEqual(afterSessionLoss({ kind: "off" }), { kind: "off" });
});

test("a loss notice hidden by a draft load error survives sign-in", () => {
  for (const kind of ["unverified", "rejected"]) {
    assert.deepEqual(afterSessionLoss({ kind }), { kind });
  }
});
