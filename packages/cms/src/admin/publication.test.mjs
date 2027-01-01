import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkedPath,
  clearFieldErrors,
  hasSharedLinks,
  livePagePath,
  publicationFields,
  publicationChanges,
  unavailableLinks,
} from "../../dist/admin/publication.js";
const id = "ad273491-b40f-4fa2-8041-de16f4a32b68";
const fields = {
  title: { type: "text", localized: true, required: true },
  contact: { type: "group", localized: true, fields: { email: { type: "text", required: true } } },
  gallery: {
    type: "array",
    localized: true,
    minRows: 1,
    fields: {
      photo: { type: "image", required: true },
      destination: { type: "link", label: "Destination" },
    },
  },
  cost: { type: "number", required: true },
  approved: { type: "checkbox", required: true },
};
const draft = (content) => ({ revision: 4, path: "/post", content });
const t = (key) => (key === "Title" ? "Tytuł" : key);

test("publication checks follow scope, nested groups, row IDs and decorative images", () => {
  const current = draft({
    title: "  ",
    contact: {},
    gallery: [{ id, photo: { id, alt: "  " } }],
    approved: false,
    cost: 0,
  });
  const local = publicationFields(fields, current, false, t);
  assert.deepEqual(
    [...local.errors.keys()],
    ["title", "contact.email", "gallery." + id + ".photo"],
  );
  assert.equal(local.labels.get("title"), "Tytuł");
  assert.equal(local.labels.get("gallery." + id + ".photo"), "Gallery 1 / Photo");
  assert.equal(publicationFields(fields, current, true, t).errors.size, 0);
  assert.deepEqual(
    [...publicationFields(fields, draft({ title: "Ready", gallery: [] }), false, t).errors.keys()],
    ["gallery"],
  );
  current.content.gallery[0].photo.decorative = true;
  assert.equal(
    publicationFields(fields, current, false, t).errors.has("gallery." + id + ".photo"),
    false,
  );
});

test("review compares against live fields, including saved edits, removals and nested rows", () => {
  const current = draft({
    title: "Saved",
    gallery: [{ id, destination: "entry:" + id }],
    unused: undefined,
  });
  const live = draft({
    title: "Live",
    contact: { email: "A" },
    gallery: [{ id, destination: "/other" }],
  });
  const check = publicationFields(fields, current, false, t);
  const changes = publicationChanges(fields, current, live, check.labels);
  assert.deepEqual(
    changes.map((item) => item.name),
    ["title", "contact", "gallery." + id + ".destination"],
  );
  assert.equal(changes[2].title, "Gallery 1 / Destination");
  assert.deepEqual(publicationChanges(fields, live, live, check.labels), []);
  assert.equal(publicationChanges(fields, current, null, check.labels).length, 2);
});

test("only typed entry links are checked and only missing destinations are flagged", () => {
  const draftFields = {
    ...fields,
    url: { type: "url", localized: true },
    external: { type: "link", localized: true },
  };
  const check = publicationFields(
    draftFields,
    draft({
      title: "entry:" + id,
      external: "example.test",
      url: "//bad",
      gallery: [{ id, destination: "entry:" + id }],
    }),
    false,
    t,
  );
  assert.equal(check.errors.get("url"), "Enter a web address, a site path, or a fragment.");
  assert.deepEqual(unavailableLinks(check.links, ["pl", "en"], [{ id, locale: "pl" }]), [
    { name: "gallery." + id + ".destination", missing: ["en"] },
  ]);
  assert.deepEqual(unavailableLinks(check.links, [], []), []);
});
test("live links only use a published same-origin path", () => {
  assert.equal(
    livePagePath({ liveRevision: 3, publicPath: "/en/live", path: "/draft" }),
    "/en/live",
  );
  assert.equal(livePagePath({ liveRevision: null, publicPath: "/old" }), null);
  for (const publicPath of [
    null,
    "",
    "//example.test",
    "/\\example.test",
    "https://example.test",
    "javascript:alert(1)",
  ])
    assert.equal(livePagePath({ liveRevision: 3, publicPath }), null);
});

test("shared references are checked in every live language and localized links stay separate", () => {
  const links = { promo: { type: "group", fields: { cta: { type: "link" } } } };
  assert.equal(hasSharedLinks(fields), false);
  assert.equal(hasSharedLinks(links), true);
  const review = publicationFields(links, draft({ promo: { cta: "entry:" + id } }), true, t);
  assert.deepEqual(unavailableLinks(review.links, ["pl", "en"], [{ id, locale: "pl" }]), [
    { name: "promo.cta", missing: ["en"] },
  ]);
});

test("publication checks normalize paths and drop obsolete errors after nested edits", () => {
  assert.equal(checkedPath("/story/"), "/story");
  for (const path of ["story", "/Story space", "/%", "//bad"])
    assert.equal(checkedPath(path), null);
  assert.deepEqual(
    clearFieldErrors(
      {
        contact: "missing",
        "contact.email": "missing",
        "contact.name": "missing",
        other: "missing",
      },
      "contact.email",
    ),
    { "contact.name": "missing", other: "missing" },
  );
  assert.deepEqual(clearFieldErrors({ "gallery.id.photo": "missing" }, "gallery"), {});
  const group = {
    contact: {
      type: "group",
      localized: true,
      fields: { a: { type: "text" }, b: { type: "text" } },
    },
  };
  assert.deepEqual(
    publicationChanges(
      group,
      draft({}),
      draft({ contact: { a: "1", b: "2" } }),
      new Map([["contact", "Contact"]]),
    ),
    [{ name: "contact", title: "Contact" }],
  );
});

test("a mistyped number blocks publication, also inside list rows", () => {
  const price = { type: "number", label: "Price" };
  const fields = { price, rows: { type: "array", fields: { price } } };
  const content = { price: "12,,50", rows: [{ id: "a", price: "x" }] };
  const { errors } = publicationFields(fields, { revision: 0, path: null, content }, true, String);
  assert.deepEqual([...errors.keys()], ["price", "rows.a.price"]);
});
