import assert from "node:assert/strict";
import test from "node:test";
import { indexCollections, publicationSummary } from "../../dist/admin/collection-index.js";

test("summarizes started translations and accounts for unpublished shared edits", () => {
  const scopes = new Map();
  assert.equal(publicationSummary(scopes, []).label, "Not started");
  scopes.set("en", { revision: 1 });
  assert.equal(publicationSummary(scopes, ["en"]).label, "Draft");
  scopes.set("en", { revision: 2, liveRevision: 2 });
  scopes.set("pl", { revision: 1 });
  assert.deepEqual(publicationSummary(scopes, ["en", "pl"]), {
    label: "{{live}} of {{total}} live",
    live: 1,
    total: 2,
  });
  scopes.set("pl", { revision: 2, liveRevision: 2 });
  assert.equal(publicationSummary(scopes, ["en", "pl"]).label, "Published");
  scopes.set("", { revision: 3, liveRevision: 2 });
  assert.equal(publicationSummary(scopes, ["en", "pl"]).label, "Unpublished changes");
  scopes.delete("");
  scopes.set("pl", { revision: 3, liveRevision: 2 });
  assert.equal(publicationSummary(scopes, ["en", "pl"]).label, "Unpublished changes");
});

test("groups translations by collection and document and keeps the first available title", () => {
  const shared = { kind: "pages", id: "home", scope: "", title: null };
  const english = { ...shared, scope: "en", title: "Home" };
  const polish = { ...english, scope: "pl", title: "Start" };
  const empty = { kind: "posts", id: "first", scope: null, title: null };
  const collections = indexCollections([shared, english, polish, empty]);
  assert.equal(collections.pages.size, 1);
  const home = collections.pages.get("home");
  assert.equal(home.fallbackTitle, "Home");
  assert.equal(home.scopes.get("pl"), polish);
  assert.equal(home.scopes.get(""), shared);
  assert.equal(collections.posts.get("first").scopes.size, 0);
});
