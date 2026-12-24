import { test } from "node:test";
import assert from "node:assert/strict";
import { translationFields, translatedValue } from "../../dist/admin/translation.js";
test("translation copies skip shared, absent and blank fields, preserving zero and false", () => {
  const fields = {
    title: { localized: true },
    body: { localized: true },
    total: { localized: true },
    ok: { localized: true },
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
