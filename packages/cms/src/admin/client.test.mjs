import assert from "node:assert/strict";
import test from "node:test";
import { api, label, pathLabel } from "../../dist/admin/client.js";

test("labels keep numbered content slots readable", () => {
  assert.equal(label("project12Title"), "Project 12 title");
  assert.equal(label("contactEmail"), "Contact email");
  assert.equal(label("seoTitle"), "SEO title");
  assert.equal(label("constructor"), "Constructor");
});

test("page names preserve acronyms in path segments", () => {
  assert.equal(pathLabel("/services/ai-search"), "Services / AI search");
  assert.equal(pathLabel("/services/seo"), "Services / SEO");
  assert.equal(pathLabel("/training"), "Training");
});

test("only the known editor setup error is explained on service failures", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch");
  fetch.mock.mockImplementation(async () =>
    Response.json({ error: "editor_not_configured" }, { status: 503 }),
  );
  await assert.rejects(
    api("/api/cms/edit"),
    /cms-credentials.*CMS_ADMIN_PASSWORD_HASH.*BETTER_AUTH_SECRET/,
  );
  fetch.mock.mockImplementation(async () =>
    Response.json({ error: "private details" }, { status: 503 }),
  );
  await assert.rejects(api("/api/cms/edit"), /temporarily unavailable/);
});
