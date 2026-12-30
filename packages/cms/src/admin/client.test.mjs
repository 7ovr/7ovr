import assert from "node:assert/strict";
import test from "node:test";
import { polish } from "../../dist/admin/polish.js";
import { responses } from "../../dist/admin/responses.js";
import { api, label, message, modelLabel, pathLabel } from "../../dist/admin/client.js";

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
    api(responses.catalog, "/api/cms/edit"),
    /cms-credentials.*CMS_ADMIN_PASSWORD_HASH.*BETTER_AUTH_SECRET/,
  );
  fetch.mock.mockImplementation(async () =>
    Response.json({ error: "private details" }, { status: 503 }),
  );
  await assert.rejects(api(responses.catalog, "/api/cms/edit"), /temporarily unavailable/);
});

test("invalid successes cannot become empty drafts or successful saves", async (t) => {
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("<html>sign in</html>"),
  );
  const read = (schema) => api(schema, "/api/cms/edit");
  await assert.rejects(read(responses.draft), /invalid response/);
  fetch.mock.mockImplementation(async () => Response.json(null));
  assert.equal(await read(responses.draft), null);
  await assert.rejects(read(responses.revision), /invalid response/);
  fetch.mock.mockImplementation(async () =>
    Response.json({ revision: "1", content: {}, path: null }),
  );
  await assert.rejects(read(responses.draft), /invalid response/);
  const draft = {
    revision: 1,
    content: { cards: [{ id: "first", headline: "Hello" }] },
    path: null,
  };
  fetch.mock.mockImplementation(async () => Response.json(draft));
  assert.deepEqual(await read(responses.draft), draft);
  const options = fetch.mock.calls.at(-1).arguments[1];
  assert.equal(options.redirect, "error");
  assert.equal(options.referrerPolicy, "no-referrer");
});

test("model labels reuse the configured wording and preserve the generated fallback", () => {
  const copy = { "News item": "Aktualność", Article: "Artykuł" };
  assert.equal(modelLabel("newsItem", copy), "Aktualność");
  assert.equal(modelLabel("article", copy), "Artykuł");
  assert.equal(modelLabel("eventPage", copy), "Event page");
  assert.equal(modelLabel("article"), "Article");
});

test("a timeout while reading the body is a connection error, not invalid JSON", async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    status: 200,
    json: async () => {
      controller.abort();
      throw controller.signal.reason;
    },
  }));
  await assert.rejects(api(responses.draft, "/api/cms/edit", { signal: controller.signal }), {
    status: 0,
  });
});

test("server details reach editors as translated plain sentences", () => {
  for (const [detail, expected] of [
    ["Path collides with locale prefix: /en", /address is taken/],
    ["Public path collision: /blog", /address is taken/],
    ["Reserved locale prefix: api", /address is taken/],
    ["Image exceeds 3 MiB", /over 3 MB/],
    ["Image exceeds 16 megapixels", /over 16 megapixels/],
    ["Invalid image file", /still PNG, WebP, or JPEG/],
    ["Expected a still JPEG, PNG, or WebP image", /still PNG, WebP, or JPEG/],
    ["Image storage is unavailable. Check the private Blob store.", /site developer/],
    ["Unknown publication", /could not complete/],
    ["Invalid editor request.", /could not complete/],
    ["Request timed out.", /unreachable/],
    ["This URL is already published.", /Choose a different one/],
  ]) {
    const text = message(new Error(detail));
    assert.match(text, expected, detail);
    assert.ok(Object.hasOwn(polish, text), text);
  }
  const known = "Collection item limit reached.";
  assert.equal(message(new Error(known)), known);
});
