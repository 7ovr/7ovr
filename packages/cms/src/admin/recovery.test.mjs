import assert from "node:assert/strict";
import test from "node:test";
import {
  openRecovery,
  recoveryFields,
  sealRecovery,
  recoverySession,
} from "../../dist/admin/recovery.js";
import { api } from "../../dist/admin/client.js";
import { responses } from "../../dist/admin/responses.js";

const scope = JSON.stringify(["https://example.test", "/admin", "article", "pl", "tab"]);
const baseline = {
  local: { revision: 4, path: "/a", content: { title: "Saved title" } },
  shared: { revision: 2, path: null, content: { credit: "Shared" } },
};
const drafts = {
  local: {
    ...baseline.local,
    content: { title: "Żółć 🗒", sources: [{ id: "1", name: "Sample" }] },
  },
  shared: { ...baseline.shared, content: { credit: "Private" } },
};
async function session() {
  return {
    key: await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
      "encrypt",
      "decrypt",
    ]),
    expiresAt: Date.now() + 3600000,
  };
}

test("encrypted edits retain both base revisions and require the original session, tab and document", async () => {
  const current = await session();
  const data = { baseline, drafts };
  const { value, expiresAt } = await sealRecovery(current, scope, data);
  assert.doesNotMatch(value, /Saved title|Private|Sample/);
  assert.notEqual((await sealRecovery(current, scope, data)).value, value);
  assert.deepEqual(await openRecovery(current, scope, value), { ...data, expiresAt });
  assert.equal(await openRecovery(await session(), scope, value), null);
  for (const item of JSON.parse(scope))
    assert.equal(await openRecovery(current, scope.replace(item, "other"), value), null);
  for (const altered of [value.slice(4), value + "bad", "invalid", "x".repeat(2100000)])
    assert.equal(await openRecovery(current, scope, altered), null);
});

test("copies expire after 15 minutes or at session expiry, whichever is earlier", async (t) => {
  const current = await session();
  const now = Date.now();
  const time = t.mock.method(Date, "now", () => now);
  const copy = await sealRecovery(current, scope, { baseline, drafts });
  assert.equal(copy.expiresAt, now + 900000);
  const short = { ...current, expiresAt: now + 30 };
  const earlier = await sealRecovery(short, scope, { baseline, drafts });
  assert.equal(earlier.expiresAt, short.expiresAt);
  time.mock.mockImplementation(() => now + 30);
  assert.equal(await openRecovery(short, scope, earlier.value), null);
  await assert.rejects(sealRecovery(short, scope, { baseline, drafts }));
  time.mock.mockImplementation(() => now + 900000);
  assert.equal(await openRecovery(current, scope, copy.value), null);
});

test("oversized edits, incompatible scopes and mismatched revisions fail closed", async () => {
  const current = await session();
  await assert.rejects(
    sealRecovery(current, scope, {
      baseline,
      drafts: { ...drafts, local: { ...drafts.local, content: { body: "x".repeat(1048576) } } },
    }),
  );
  for (const shared of [null, { ...drafts.shared, revision: 10 }]) {
    const { value } = await sealRecovery(current, scope, {
      baseline,
      drafts: { ...drafts, shared },
    });
    assert.equal(await openRecovery(current, scope, value), null);
  }
});

test("an image removed during editing produces actionable replacement guidance", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: "Unknown or incomplete image upload" }, { status: 422 }),
  );
  await assert.rejects(api(responses.revision, "/api/cms/edit"), /Replace or remove/);
});

test("recovery ignores presentation changes but binds field types, localization and nested constraints", () => {
  const text = { type: "text", localized: true, help: "Enter a title" };
  const select = { type: "select", options: [{ label: "English", value: "en" }] };
  const gallery = { type: "array", maxRows: 3, fields: { title: text } };
  const fields = { title: text, language: select, gallery };
  const scope = recoveryFields(fields);
  assert.deepEqual(
    recoveryFields({
      gallery: { ...gallery, fields: { title: { ...text, label: "New label" } } },
      language: { ...select, options: [{ label: "Angielski", value: "en" }] },
      title: { ...text, section: "Other", help: "Changed guidance" },
    }),
    scope,
  );
  for (const change of [
    { title: { ...text, localized: false } },
    { title: { ...text, format: "markdown" } },
    { language: { ...select, options: [{ label: "Polish", value: "pl" }] } },
    { gallery: { ...gallery, fields: { title: { type: "number" } } } },
    { gallery: { ...gallery, maxRows: 1 } },
  ])
    assert.notDeepEqual(recoveryFields({ ...fields, ...change }), scope);
});

test(
  "native and fallback Base64 readers can open each other's recovery copies",
  { skip: !Uint8Array.fromBase64 || !Uint8Array.prototype.toBase64 },
  async () => {
    const active = await session();
    const data = { baseline, drafts };
    const native = await sealRecovery(active, scope, data);
    const encode = Object.getOwnPropertyDescriptor(Uint8Array.prototype, "toBase64");
    const decode = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
    let legacy;
    try {
      delete Uint8Array.prototype.toBase64;
      delete Uint8Array.fromBase64;
      assert.deepEqual((await openRecovery(active, scope, native.value)).drafts, drafts);
      legacy = await sealRecovery(active, scope, data);
    } finally {
      if (encode) Object.defineProperty(Uint8Array.prototype, "toBase64", encode);
      if (decode) Object.defineProperty(Uint8Array, "fromBase64", decode);
    }
    assert.deepEqual((await openRecovery(active, scope, legacy.value)).drafts, drafts);
  },
);

test("a timed-out recovery key check is retryable", async (t) => {
  t.mock.method(globalThis, "fetch", async (_, options) => {
    options.signal.throwIfAborted();
    throw new Error("Missing cancellation");
  });
  await assert.rejects(
    recoverySession(AbortSignal.abort(new DOMException("Timed out", "TimeoutError"))),
    { status: 0 },
  );
});
