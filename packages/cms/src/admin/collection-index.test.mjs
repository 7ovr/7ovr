import assert from "node:assert/strict";
import test from "node:test";
import { state } from "../../dist/admin/client.js";
import {
  indexCollections,
  publicationSummary,
  matchesTranslation,
  readUnsaved,
  recordSavedDraft,
} from "../../dist/admin/collection-index.js";

test("summarizes started translations and accounts for unpublished shared edits", () => {
  const scopes = new Map();
  scopes.set("en", { revision: 1 });
  assert.equal(publicationSummary(scopes, ["en"]).label, "Draft");
  scopes.set("en", { revision: 2, liveRevision: 2 });
  scopes.set("pl", { revision: 2, liveRevision: 2 });
  assert.equal(publicationSummary(scopes, ["en", "pl"]).label, "Published");
  scopes.set("", { revision: 3, liveRevision: 2 });
  assert.equal(publicationSummary(scopes, ["en", "pl"]).label, "Unpublished changes");
});

test("an address opens a new post or item only for a configured model", () => {
  const fields = { title: { type: "text" } };
  const site = {
    pages: { home: fields },
    posts: { article: fields },
    collections: { products: { fields } },
  };
  const read = (query, section) =>
    readUnsaved(new URL("https://studio.example/admin?" + query), site, section);
  assert.deepEqual(read("entry=a&create=article", "posts"), {
    id: "a",
    kind: "posts",
    model: "article",
    scope: null,
    title: null,
    path: null,
    revision: null,
    liveRevision: null,
    publicPath: null,
  });
  assert.equal(read("entry=a&create=products", "products").kind, "collections");
  for (const [query, section] of [
    ["entry=a", "posts"],
    ["create=article", "posts"],
    ["entry=a&create=missing", "posts"],
    ["entry=a&create=home", "pages"],
    ["entry=a&create=products", "other"],
    ["entry=a&create=article", null],
  ])
    assert.equal(read(query, section), null);
});

test("groups translations by collection and document and keeps the first available title", () => {
  const shared = { kind: "pages", id: "home", scope: "", title: null };
  const english = { ...shared, scope: "en", title: "Home" };
  const polish = { ...english, scope: "pl", title: "Start" };
  const empty = { kind: "posts", id: "first", scope: null, title: null };
  const collections = indexCollections([shared, english, polish, empty]);
  assert.equal(collections.get("pages").size, 1);
  const home = collections.get("pages").get("home");
  assert.equal(home.fallbackTitle, "Home");
  assert.equal(home.scopes.get("pl"), polish);
  assert.equal(home.scopes.get(""), shared);
  assert.equal(collections.get("posts").get("first").scopes.size, 0);
});

test("configured languages stay optional and each translation follows its own publication", () => {
  const locales = ["pl", "en"];
  const scopes = new Map();
  const summary = () => publicationSummary(scopes, locales);
  assert.deepEqual(summary(), { label: "Not started", live: 0, total: 0 });
  scopes.set("en", { revision: 2, liveRevision: 2 });
  assert.equal(state(scopes.get("pl")), "Not started");
  assert.deepEqual(summary(), { label: "Published", live: 1, total: 1 });
  scopes.set("pl", { revision: 1, liveRevision: null });
  assert.equal(state(scopes.get("pl")), "Draft");
  assert.deepEqual(summary(), { label: "{{live}} of {{total}} live", live: 1, total: 2 });
  scopes.set("pl", { revision: 2, liveRevision: 2 });
  scopes.set("en", { revision: 3, liveRevision: 2 });
  assert.equal(state(scopes.get("pl")), "Published");
  assert.equal(state(scopes.get("en")), "Changed");
  assert.deepEqual(summary(), { label: "Unpublished changes", live: 2, total: 2 });
  scopes.set("pl", { revision: 3, liveRevision: null });
  assert.equal(state(scopes.get("pl")), "Draft");
  assert.deepEqual(summary(), { label: "{{live}} of {{total}} live", live: 1, total: 2 });
});

test("language filters distinguish private drafts, missing translations and changes to live content", () => {
  for (const [status, shared, expected] of [
    ["Not started", "Changed", ["all", "missing"]],
    ["Draft", "Draft", ["all", "draft"]],
    ["Published", "Not started", ["all", "published"]],
    ["Published", "Published", ["all", "published"]],
    ["Changed", "Published", ["all", "published", "changed"]],
    ["Published", "Draft", ["all", "published", "changed"]],
    ["Published", "Changed", ["all", "published", "changed"]],
  ]) {
    assert.deepEqual(
      ["all", "missing", "draft", "published", "changed"].filter((filter) =>
        matchesTranslation(filter, status, shared),
      ),
      expected,
    );
  }
});

test("saved drafts replace placeholders and keep other languages and publication metadata intact", () => {
  const empty = {
    id: "one",
    kind: "posts",
    model: "note",
    scope: null,
    liveRevision: null,
    revision: null,
    publicPath: null,
    title: null,
    path: null,
  };
  const second = { ...empty, id: "two" };
  const shared = recordSavedDraft([empty, second], "one", "", {
    content: {},
    path: null,
    revision: 1,
  });
  assert.deepEqual(shared, [{ ...empty, scope: "", revision: 1 }, second]);
  const created = recordSavedDraft(shared, "one", "en", {
    content: { title: "Title" },
    path: "/a",
    revision: 1,
  });
  assert.equal(created[1].title, "Title");
  assert.equal(state(created[1]), "Draft");
  const published = { ...created[1], publicPath: "/en/a", liveRevision: 1 };
  const prior = [shared[0], published, second];
  const changed = recordSavedDraft(prior, "one", "en", { content: {}, path: "/b", revision: 2 });
  assert.equal(state(changed[1]), "Changed");
  assert.equal(changed[1].title, "/b");
  assert.equal(changed[1].publicPath, "/en/a");
  assert.equal(prior[1].revision, 1);
  assert.equal(changed[2], second);
  assert.equal(recordSavedDraft(changed, "one", "en", { revision: 1 }), changed);
});

test("a save across a revision gap reflects a publish or unpublish missed by the catalog", () => {
  const entry = {
    id: "one",
    kind: "posts",
    model: "note",
    scope: "en",
    revision: 1,
    liveRevision: null,
    publicPath: null,
    title: "Old",
    path: "/old",
  };
  const draft = { content: { title: "Updated" }, path: "/edited" };
  const live = recordSavedDraft([entry], "one", "en", {
    ...draft,
    revision: 3,
    publication: { liveRevision: 2, publicPath: "/en/live" },
  });
  assert.equal(state(live[0]), "Changed");
  assert.equal(live[0].publicPath, "/en/live");
  assert.equal(live[0].path, "/edited");
  const offline = recordSavedDraft(live, "one", "en", {
    ...draft,
    revision: 5,
    publication: { liveRevision: null, publicPath: null },
  });
  assert.equal(state(offline[0]), "Draft");
  assert.equal(offline[0].publicPath, null);
  assert.equal(offline[0].liveRevision, null);
});

test("collection items form one section per collection and take their title from the row label", () => {
  const gear = { kind: "collections", model: "products", id: "gear", scope: "", title: null };
  const question = { kind: "collections", model: "faq", id: "q1", scope: null, title: null };
  const collections = indexCollections([question, gear, { ...gear, scope: "pl", title: "Koło" }]);
  assert.deepEqual([...collections.keys()], ["pages", "posts", "faq", "products"]);
  assert.equal(collections.get("products").get("gear").fallbackTitle, "Koło");
  const saved = recordSavedDraft(
    [gear],
    "gear",
    "en",
    { revision: 1, path: null, content: { name: "Gear", title: "Ignored" } },
    "name",
  );
  assert.equal(saved.find((row) => row.scope === "en").title, "Gear");
});
