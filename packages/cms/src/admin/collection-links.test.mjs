import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement as h } from "react";
import { AdminProvider } from "@7ovr/ui/provider";
import { CollectionLinks } from "../../dist/admin/index.js";
const { renderToStaticMarkup } = createRequire(import.meta.resolve("@7ovr/ui/button"))(
  "react-dom/server",
);
const links = (lang, props) =>
  Array.from(
    renderToStaticMarkup(h(AdminProvider, { lang }, h(CollectionLinks, props))).matchAll(
      /<a href="([^"]+)".*?<\/svg>([^<]+)<\/a>/g,
    ),
    ([, href, name]) => [name, href],
  );

test("the sidebar links to Pages and Posts by default", () => {
  assert.deepEqual(links("en"), [
    ["Pages", "/admin/pages"],
    ["Posts", "/admin/posts"],
  ]);
});

test("a site's own collections follow the given order, labels and base path", () => {
  assert.deepEqual(
    links("en", {
      basePath: "/studio",
      collections: ["pages", { name: "products", label: "Shop items" }, { name: "openingHours" }],
    }),
    [
      ["Pages", "/studio/pages"],
      ["Shop items", "/studio/collections?collection=products"],
      ["Opening hours", "/studio/collections?collection=openingHours"],
    ],
  );
});

test("the editor's translations also name the links", () => {
  const props = {
    collections: ["posts", { name: "products" }, { name: "team" }],
    fieldTranslations: { pl: { Products: "Produkty" } },
  };
  assert.deepEqual(
    links("pl", props).map(([name]) => name),
    ["Wpisy", "Produkty", "Team"],
  );
  assert.deepEqual(
    links("en", props).map(([name]) => name),
    ["Posts", "Products", "Team"],
  );
});
