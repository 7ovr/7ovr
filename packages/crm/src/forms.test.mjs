import assert from "node:assert/strict";
import { test } from "node:test";
import { createSubmitter, defineForms } from "@7ovr/crm/forms";
import { createCrm } from "@7ovr/crm";

const forms = defineForms({
  contact: { label: "Contact", fields: { name: { type: "text", label: "Name", required: true } } },
});
test("definitions and routes reject invalid names, fields and external redirects", () => {
  for (const name of ["constructor", "__proto__", "prototype", "a.b", "_website", ""]) {
    assert.throws(() => defineForms({ [name]: forms.contact }));
    assert.throws(() =>
      defineForms({ contact: { label: "Contact", fields: { [name]: forms.contact.fields.name } } }),
    );
  }
  for (const field of [
    { type: "html", label: "Raw" },
    { type: "text", maxLength: -1, label: "Text" },
    { type: "consent", label: "" },
  ])
    assert.throws(() => defineForms({ contact: { label: "Contact", fields: { value: field } } }));
  assert.throws(() => createCrm(forms, { authorizeAdmin: undefined }));
  const crm = createCrm(forms);
  assert.throws(() => crm.submit("toString"));
  assert.throws(() => crm.submit("missing"));
  for (const path of [
    "https://example.test",
    "//example.test",
    "/\\example.test",
    "/\t/example.test",
  ])
    assert.throws(() => crm.submit("contact", { successPath: path }));
});

test("wrong origin, method and missing infrastructure fail closed", async () => {
  const origin = "https://example.test";
  const crm = createCrm(forms, {
    origin,
    secret: "short",
    databaseUrl: "postgresql://localhost/unused",
  });
  const denied = createCrm(forms, { origin, authorizeAdmin: async () => false });
  assert.equal((await denied.adminHandler(new Request(origin))).status, 403);
  const handler = crm.submit("contact");
  assert.equal((await handler(new Request(origin))).status, 405);
  assert.equal((await handler(new Request(origin, { method: "POST" }))).status, 403);
  const unsupported = await handler(new Request(origin, { method: "POST", headers: { origin } }));
  assert.equal(unsupported.status, 415);
  const response = await handler(
    new Request(origin, {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams({ name: "Alice" }),
    }),
  );
  assert.equal(response.status, 503);
  assert.equal(await response.text(), '{"error":"unavailable"}');
  await crm.close();
});

test("limits must be bounded positive integers and submission paths must stay local", () => {
  for (const value of [0, -5, 1.2, NaN, null, 2147483648, "10"]) {
    assert.throws(() => createCrm(forms, { rateLimit: { sitePerMinute: value } }));
    assert.throws(() => createCrm(forms, { rateLimit: { clientPerMinute: value } }));
  }
  assert.throws(() => createCrm(forms, { rateLimit: { perMinute: 1 } }));
  for (const path of ["https://other.example", "//example.com", "/\\x", "/\tx"])
    assert.throws(() => createSubmitter(forms.contact, path));
});

test("browser submits JSON and only returns validated errors for configured fields", async (t) => {
  const submit = createSubmitter(forms.contact, "/api/contact");
  const values = { name: "Alice" };
  let response;
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, "/api/contact");
    assert.equal(init.redirect, "error");
    assert.equal(init.mode, "same-origin");
    assert.equal(init.credentials, "omit");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.accept, "application/json");
    assert.equal(init.headers["content-type"], "application/json");
    assert.deepEqual(JSON.parse(init.body), values);
    if (!response) throw new Error("Offline");
    return response;
  });
  assert.deepEqual(await submit(values), { ok: false, error: "unavailable" });
  response = Response.json({ accepted: true }, { status: 202 });
  assert.deepEqual(await submit(values), { ok: true });
  for (const body of [{ accepted: false }, { success: true }, null]) {
    response = Response.json(body, { status: 202 });
    assert.deepEqual(await submit(values), { ok: false, error: "unavailable" });
  }
  response = Response.json(
    { error: "invalid_submission", fieldErrors: { name: "required", other: "invalid" } },
    { status: 422 },
  );
  assert.deepEqual(await submit(values), {
    ok: false,
    error: "invalid_submission",
    fieldErrors: { name: "required" },
  });
  response = Response.json(
    { error: "invalid_submission", fieldErrors: { name: "unexpected" } },
    { status: 422 },
  );
  assert.deepEqual(await submit(values), { ok: false, error: "unavailable" });
  response = new Response(null, { status: 429, headers: { "retry-after": "19" } });
  assert.deepEqual(await submit(values), { ok: false, error: "rate_limited", retryAfter: 19 });
  for (const [status, error] of [
    [413, "body_too_large"],
    [403, "request_denied"],
    [503, "unavailable"],
  ]) {
    response = new Response(null, { status });
    assert.deepEqual(await submit(values), { ok: false, error });
  }
});
