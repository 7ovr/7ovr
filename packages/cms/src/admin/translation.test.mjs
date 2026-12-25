import { test } from "node:test";
import assert from "node:assert/strict";
import { translationFields, translatedValue } from "../../dist/admin/translation.js";
test("translation copies skip shared, absent and blank fields, preserving zero and false", () => {
  const fields = {
    title: { type: "text", localized: true },
    body: { localized: true },
    total: { type: "number", localized: true },
    ok: { type: "checkbox", localized: true },
    credit: {},
  };
  const rows = translationFields(
    fields,
    { title: "Source", body: " ", total: 5, ok: true, credit: "shared", old: "retired" },
    { total: 0, ok: false },
  );
  assert.deepEqual(
    rows.map(({ key, present }) => [key, present]),
    [
      ["title", false],
      ["total", true],
      ["ok", true],
    ],
  );
});
test("copying a group keeps image references and gives repeated items their own IDs", () => {
  const value = { text: "Welcome", items: [{ id: "old", image: { id: "image", alt: "Photo" } }] };
  const copy = translatedValue(
    {
      type: "group",
      fields: {
        text: { type: "text" },
        items: { type: "array", fields: { image: { type: "image" } } },
      },
    },
    value,
  );
  assert.notEqual(copy.items[0].id, "old");
  assert.equal(copy.items[0].image.id, "image");
  assert.equal(value.items[0].id, "old");
});
test("translation omits retired fields from rows and nested groups", () => {
  const [copy] = translatedValue(
    { type: "array", fields: { extra: { type: "group", fields: { label: { type: "text" } } } } },
    [{ id: "old", old: "retired", extra: { label: "kept", retired: true } }],
  );
  assert.deepEqual(copy.extra, { label: "kept" });
  assert.equal(Object.hasOwn(copy, "old"), false);
  assert.notEqual(copy.id, "old");
});

test("translation candidates must satisfy the current draft schema, including nested fields", () => {
  const option = { type: "select", options: [{ label: "Local", value: "local" }] };
  const row = { id: crypto.randomUUID(), category: "local", retired: "drop" };
  const fields = {
    category: { ...option, localized: true },
    details: { localized: true, type: "group", fields: { category: option } },
    items: { localized: true, type: "array", maxRows: 1, fields: { category: option } },
    total: { type: "number", localized: true },
    published: { type: "checkbox", localized: true },
    title: { type: "text", localized: true, maxLength: 2 },
  };
  const bad = translationFields(
    fields,
    {
      category: "news",
      details: { category: "news" },
      items: [row, { ...row, id: crypto.randomUUID() }],
      total: "3",
      published: false,
      title: "long draft",
    },
    {},
  );
  assert.deepEqual(
    bad.filter((r) => r.compatible).map((r) => r.key),
    ["published", "title"],
  );
  const compatible = translationFields(fields, { items: [row], total: 0, category: "local" }, {});
  assert.ok(compatible.every((r) => r.compatible));
  assert.deepEqual(compatible.find((r) => r.key === "items").value, [
    { id: row.id, category: "local" },
  ]);
  const nested = translationFields(fields, { items: [{ ...row, category: "news" }] }, {});
  assert.equal(nested[0].compatible, false);
});
