import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { CollectionTable } from "../../dist/admin/collection-table.js";
const { renderToStaticMarkup } = createRequire(import.meta.resolve("@7ovr/ui/button"))(
  "react-dom/server",
);

function render(columns, values) {
  const row = {
    id: "a",
    title: "Gear",
    model: "products",
    path: "",
    publication: "Published",
    publicationStatus: "Published",
    languages: [{ code: "en", short: "EN", name: "English", status: "Published" }],
    liveTranslations: [],
  };
  return renderToStaticMarkup(
    createElement(CollectionTable, {
      data: [row],
      kind: "collections",
      locale: "en",
      locales: ["en"],
      busy: false,
      list: { q: "", translation: "all", sort: "", page: 1, pageSize: 10 },
      collection: { plural: "Products", singular: "Product", columns, values, order: ["a"] },
      onChange() {},
      onOpen() {},
    }),
  );
}

const price = { key: "price", label: "Price", field: { type: "number" } };

test("custom columns replace the publication summary that the languages already show", () => {
  assert.match(render([], new Map()), /Publication/);
  assert.doesNotMatch(render([price], new Map()), /Publication/);
});

test("values that are still loading do not look empty", () => {
  assert.match(render([price], null), />…</);
  assert.match(render([price], new Map([["a", {}]])), />-</);
  assert.match(render([price], new Map([["a", { price: 12 }]])), />12</);
});
