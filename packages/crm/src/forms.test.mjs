import assert from "node:assert/strict";
import { test } from "node:test";
import { defineForms } from "@7ovr/crm/forms";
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
  const response = await handler(new Request(origin, { method: "POST", headers: { origin } }));
  assert.equal(response.status, 503);
  assert.equal(await response.text(), '{"error":"unavailable"}');
  await crm.close();
});
