import assert from "node:assert/strict";
import test from "node:test";
import { computedLocalized } from "../dist/schema.js";
import {
  computeFields,
  defineConfig,
  defineFields,
  createRouteIndex,
  urlHref,
  validateContent,
  validatePublishedFields,
  youtubeEmbedUrl,
} from "@7ovr/cms";

const config = defineConfig({
  locales: ["en", "pl", "de"],
  defaultLocale: "en",
  pages: { home: { title: { type: "text", localized: true, required: true } } },
  posts: { article: { priority: { type: "number" } } },
});
test("validates locale config and field definitions", () => {
  for (const locales of [[], ["en", "en"], ["en", "en-us"], ["de"]])
    assert.throws(() => defineConfig({ ...config, locales }));
  assert.throws(() => defineConfig({ ...config, posts: { post: { title: { type: "invalid" } } } }));
});
test("unknown fields cannot enter a draft but older publications can retain retired fields", () => {
  const values = { title: "Home", constructor: "retired" };
  const fields = config.pages.home;
  assert.throws(
    () => validateContent(fields, "localized", values, "draft"),
    /Unknown field: constructor/,
  );
  assert.doesNotThrow(() => validatePublishedFields(fields, values));
});

test("checkboxes store booleans and false satisfies a required field", () => {
  const { fields } = defineConfig({
    ...config,
    pages: { fields: { dark: { type: "checkbox", required: true } } },
  }).pages;
  for (const dark of [true, false]) validatePublishedFields(fields, { dark });
  for (const dark of [0, 1, "false", null])
    assert.throws(() => validatePublishedFields(fields, { dark }));
  assert.throws(() => validatePublishedFields(fields, {}));
});
test("URL fields preserve display addresses and resolve link destinations", () => {
  const fields = { address: { type: "url", localized: true } };
  defineConfig({ ...config, pages: { page: fields } });
  for (const [value, href] of [
    ["quillon.example/review", "https://quillon.example/review"],
    ["https://quillon.example:8080/a?b=1#c", "https://quillon.example:8080/a?b=1#c"],
    ["/pl/kontakt", "/pl/kontakt"],
    ["#faq", "#faq"],
    ["", undefined],
  ]) {
    validatePublishedFields(fields, { address: value });
    assert.equal(urlHref(value), href);
  }
  for (const address of [
    "a title",
    "ftp://example.com",
    "//example.com",
    "javascript:alert(1)",
    3,
  ]) {
    assert.throws(
      () => validateContent(fields, "localized", { address }, "draft"),
      /Invalid URL: address/,
    );
  }
});
test("entry links resolve only the current published path in the requested language", () => {
  const entryId = "92cb6ad6-139b-4717-803e-9ca1427a6497";
  const fields = { destination: { type: "link", required: true } };
  defineConfig({ ...config, pages: { page: fields } });
  for (const destination of ["entry:" + entryId, "/contact", "https://example.com"])
    validatePublishedFields(fields, { destination });
  assert.throws(() => validatePublishedFields(fields, { destination: "entry:missing" }));
  const en = { entryId, locale: "en", path: "/contact" };
  const pl = { entryId, locale: "pl", path: "/kontakt" };
  const index = createRouteIndex(config, [en, pl]);
  assert.equal(index.pathForEntry(entryId, "pl"), "/pl/kontakt");
  assert.equal(index.pathForEntry(entryId, "en"), "/contact");
  const updated = createRouteIndex(config, [{ ...en, path: "/hello" }]);
  assert.equal(updated.pathForEntry(entryId, "en"), "/hello");
  assert.equal(updated.pathForEntry(entryId, "pl"), undefined);
});
test("date and select fields validate stored strings inside groups", () => {
  const fields = {
    details: {
      type: "group",
      fields: {
        day: { type: "date", required: true },
        layout: {
          type: "select",
          required: true,
          options: [{ label: "Standard", value: "standard" }],
        },
      },
    },
  };
  defineConfig({ ...config, pages: { page: fields } });
  const valid = { day: "2024-02-29", layout: "standard" };
  validatePublishedFields(fields, { details: valid });
  validateContent(fields, "shared", { details: {} }, "draft");
  assert.throws(() => validatePublishedFields(fields, { details: {} }), /Missing required/);
  for (const patch of [
    { day: "2023-02-29" },
    { day: "2024-04-31" },
    { day: "2024-1-01" },
    { day: "0000-01-01" },
    { day: null },
    { layout: "Standard" },
    { layout: 0 },
  ])
    for (const mode of ["draft", "publish"])
      assert.throws(
        () => validateContent(fields, "shared", { details: { ...valid, ...patch } }, mode),
        /details\./,
      );
  for (const options of [
    [],
    ["x"],
    [{ label: "", value: "x" }],
    [{ label: "X", value: "" }],
    Array(2).fill({ label: "X", value: "x" }),
  ])
    assert.throws(() =>
      defineConfig({ ...config, pages: { page: { layout: { type: "select", options } } } }),
    );
});
test("YouTube embeds use an explicit video ID and a fixed player origin", () => {
  const id = "Ab12_-cd345";
  for (const url of [
    "https://youtu.be/" + id,
    "https://www.youtube.com/watch?v=" + id + "&list=abc",
    "https://m.youtube.com/shorts/" + id,
    "https://youtube.com/embed/" + id,
  ])
    assert.equal(youtubeEmbedUrl(url), "https://www.youtube-nocookie.com/embed/" + id);
  for (const url of [
    "some text",
    "https://youtu.be/short",
    "http://youtu.be/" + id,
    "https://youtube.com.example.org/watch?v=" + id,
    "https://youtu.be@" + "other.test/" + id,
    "https://youtube.com/watch?v=" + id + "&list=x with prose",
    "https://example.com/" + id,
  ])
    assert.equal(youtubeEmbedUrl(url), undefined);
});
test("Markdown is an opt-in presentation for text fields", () => {
  const content = (body) => ({ ...config, posts: { article: { body } } });
  defineConfig(content({ type: "text", format: "markdown" }));
  for (const body of [
    { type: "number", format: "markdown" },
    { type: "text", format: "html" },
    { type: "text", format: "markdown", multiline: false },
  ])
    assert.throws(() => defineConfig(content(body)), /Invalid text format/);
});
test("validates shared and translated snapshots independently", () => {
  const fields = { ...config.pages.home, ...config.posts.article };
  validateContent(fields, "localized", {}, "draft");
  validateContent(fields, "localized", { title: "English" }, "publish");
  validateContent(fields, "shared", { priority: 0 }, "publish");
  for (const values of [{}, { title: " " }, { title: 22 }])
    assert.throws(() => validateContent(fields, "localized", values, "publish"));
  assert.throws(
    () => validateContent(fields, "localized", { title: "English", priority: 2 }, "publish"),
    /Wrong scope: priority/,
  );
  assert.throws(
    () => validateContent(fields, "localized", { title: "English", unknown: 1 }, "publish"),
    /Unknown field: unknown/,
  );
  assert.throws(() => validateContent(fields, "shared", { priority: NaN }, "draft"));
});
test("field sections require a nonempty trimmed label", () => {
  const sectionConfig = (section) => ({
    ...config,
    pages: { home: { title: { type: "text", section } } },
  });
  defineConfig(sectionConfig("Hero"));
  for (const section of [null, 0, "", " ", " Hero", "Hero "])
    assert.throws(() => defineConfig(sectionConfig(section)), /Invalid section on title/);
});

test("validates nested groups, localized arrays and image references by stable row id", () => {
  const fields = {
    faq: {
      type: "group",
      localized: true,
      required: true,
      fields: {
        items: {
          type: "array",
          required: true,
          minRows: 1,
          maxRows: 2,
          rowLabel: "question",
          fields: {
            question: { type: "text", required: true },
            cover: { type: "image" },
          },
        },
      },
    },
  };
  defineConfig({ ...config, pages: { home: fields } });
  const id = "13ea1418-b654-4fc7-8fd1-9af0bfe4bd10";
  const cover = { id: "8a063042-c1cf-4cb0-a69f-01236c390e20", alt: "Demo" };
  const snapshot = (items) => ({ faq: { items } });
  const row = { id, question: "When?", cover };
  const images = [];
  validateContent(fields, "localized", snapshot([row]), "publish", (imageId) =>
    images.push(imageId),
  );
  assert.deepEqual(images, [cover.id]);
  validateContent(fields, "localized", snapshot([]), "draft");
  assert.throws(
    () => validateContent(fields, "shared", snapshot([row]), "draft"),
    /Wrong scope: faq/,
  );
  assert.throws(() => validateContent(fields, "localized", snapshot([{ id }]), "publish"), {
    message: "Missing required field: faq.items." + id + ".question",
  });
  assert.throws(
    () => validateContent(fields, "localized", snapshot([row, row]), "draft"),
    /array row ID/,
  );
  assert.throws(
    () => validateContent(fields, "localized", snapshot([{ id: "bad" }]), "draft"),
    /array row ID/,
  );
  assert.throws(
    () => validateContent(fields, "localized", snapshot([row, row, row]), "draft"),
    /array length/,
  );
  assert.throws(
    () => validateContent(fields, "localized", snapshot([{ ...row, unknown: "x" }]), "draft"),
    /Unknown field/,
  );
  validatePublishedFields(fields, snapshot([{ ...row, unknown: "historical field" }]));
  assert.throws(() => validatePublishedFields(fields, snapshot([])), /array length/);
  assert.throws(
    () => validatePublishedFields(fields, snapshot([{ ...row, cover: { ...cover, alt: "" } }])),
    /Missing image alt text/,
  );
});

test("rejects ambiguous nested schemas", () => {
  const text = { type: "text" };
  const array = { type: "array", fields: { title: text } };
  const rejects = (field) =>
    assert.throws(() => defineConfig({ ...config, pages: { home: { list: field } } }));
  for (const invalid of [
    { ...array, fields: { id: text } },
    { ...array, fields: { title: { ...text, localized: true } } },
    { ...array, fields: { title: { ...text, section: "Inner" } } },
    { ...array, fields: {} },
    { ...array, rowLabel: "missing" },
    { ...array, minRows: 3, maxRows: 2 },
    { ...array, maxRows: -1 },
    { ...array, type: "group", minRows: 1 },
    { ...text, fields: { nested: text } },
  ])
    rejects(invalid);
  const loop = { type: "group", fields: {} };
  loop.fields.nested = loop;
  rejects(loop);
});

const products = {
  label: { singular: "Product", plural: "Products" },
  rowLabel: "name",
  columns: ["price", "promo"],
  fields: {
    name: { type: "text", localized: true, required: true },
    setup: { type: "number" },
    printing: { type: "number" },
    delivery: { type: "number" },
    price: { type: "computed", operation: "sum", operands: ["setup", "printing", "delivery"] },
    promo: { type: "checkbox" },
  },
};

test("collections accept a schema with labels, columns and computed fields", () => {
  const site = defineConfig({ ...config, collections: { products } });
  assert.equal(site.collections.products.fields.price.operation, "sum");
  assert.doesNotThrow(() => defineConfig({ ...config, collections: undefined }));
  const withFields = (fields) => ({
    ...config,
    collections: { products: { ...products, fields } },
  });
  const invalid = [
    { ...config, collections: [] },
    { ...config, collections: { pages: products } },
    { ...config, collections: { "my products": products } },
    { ...config, collections: { products: { ...products, fields: {} } } },
    { ...config, collections: { products: { ...products, label: { singular: "Product" } } } },
    { ...config, collections: { products: { ...products, rowLabel: "setup" } } },
    { ...config, collections: { products: { ...products, columns: ["missing"] } } },
    { ...config, collections: { products: { ...products, columns: ["price", "price"] } } },
    withFields({ ...products.fields, id: { type: "text" } }),
    withFields({
      ...products.fields,
      gallery: { type: "array", fields: { a: { type: "image" } } },
    }),
  ];
  invalid[9].collections.products.columns = ["gallery"];
  for (const site of invalid) assert.throws(() => defineConfig(site));
});

test("computed fields name sibling operands of a matching type without cycles", () => {
  const define = (extra) => defineFields({ ...products.fields, ...extra });
  assert.doesNotThrow(() =>
    define({
      total: { type: "computed", operation: "product", operands: ["price", "setup"] },
      caption: {
        type: "computed",
        operation: "concat",
        operands: ["name", "price"],
        separator: ": ",
      },
    }),
  );
  for (const extra of [
    { total: { type: "computed", operation: "average", operands: ["setup"] } },
    { total: { type: "computed", operation: "sum", operands: [] } },
    { total: { type: "computed", operation: "difference", operands: ["setup"] } },
    { total: { type: "computed", operation: "sum", operands: ["missing"] } },
    { total: { type: "computed", operation: "sum", operands: ["name"] } },
    { total: { type: "computed", operation: "sum", operands: ["setup"], separator: "-" } },
    { total: { type: "computed", operation: "sum", operands: ["setup"], required: true } },
    { total: { type: "computed", operation: "sum", operands: ["total"] } },
    {
      a: { type: "computed", operation: "sum", operands: ["b"] },
      b: { type: "computed", operation: "sum", operands: ["a"] },
    },
    { caption: { type: "computed", operation: "concat", operands: ["promo"] } },
    { setup: { type: "number", operands: ["printing"] } },
    {
      facts: {
        type: "group",
        fields: { total: { type: "computed", operation: "sum", operands: ["x"] } },
      },
    },
  ])
    assert.throws(() => define(extra), TypeError);
  assert.throws(
    () => defineConfig({ ...config, pages: { home: products.fields } }),
    /Computed fields belong to the top level of a collection: price/,
  );
});

test("computed values are derived from stored fields and never accepted as input", () => {
  const fields = defineFields({
    ...products.fields,
    seller: { type: "text" },
    discount: { type: "number" },
    net: { type: "computed", operation: "difference", operands: ["price", "discount"] },
    volume: { type: "computed", operation: "product", operands: ["setup", "printing"] },
    caption: {
      type: "computed",
      operation: "concat",
      operands: ["seller", "name", "net"],
      separator: " / ",
    },
  });
  assert.deepEqual(
    computeFields(fields, {
      name: "Gear",
      setup: 8,
      printing: 38,
      delivery: 15,
      price: 1,
      extra: true,
    }),
    {
      name: "Gear",
      setup: 8,
      printing: 38,
      delivery: 15,
      extra: true,
      price: 61,
      net: 61,
      volume: 304,
      caption: "Gear / 61",
    },
  );
  const partial = computeFields(fields, {
    setup: 0.1,
    printing: 0.2,
    discount: 1,
    seller: " Allegro ",
  });
  assert.equal(partial.price, 0.3);
  assert.equal(partial.net, -0.7);
  assert.equal(partial.volume, 0.02);
  assert.equal(partial.caption, "Allegro / -0.7");
  assert.equal(computeFields(fields, { setup: 1e308, printing: 1e308 }).price, Number.MAX_VALUE);
  assert.equal(computeFields(fields, { discount: 1e308, setup: -1e308 }).net, -Number.MAX_VALUE);
  const empty = computeFields(fields, {});
  assert.deepEqual(empty, { price: 0, net: 0, caption: "0" });
  assert.deepEqual(computeFields({ title: { type: "text" } }, empty), empty);
  for (const scope of ["shared", "localized"])
    assert.throws(
      () => validateContent(fields, scope, { price: 61 }, "draft"),
      /Invalid value for computed field: price/,
    );
  assert.doesNotThrow(() => validatePublishedFields(fields, { name: "Gear", price: 61 }));
  assert.doesNotThrow(() => validateContent(fields, "shared", { setup: 8 }, "publish"));
});

test("a computed field is localized when any operand is", () => {
  const fields = defineFields({
    name: { type: "text", localized: true },
    code: { type: "text" },
    setup: { type: "number" },
    price: { type: "computed", operation: "sum", operands: ["setup"] },
    tag: { type: "computed", operation: "concat", operands: ["code", "price"] },
    caption: { type: "computed", operation: "concat", operands: ["tag", "name"] },
  });
  assert.deepEqual(
    Object.keys(fields).filter((key) => computedLocalized(fields, key)),
    ["name", "caption"],
  );
});

test("a mistyped number leaves every dependent total empty", () => {
  const number = { type: "number" };
  const fields = {
    price: number,
    delivery: number,
    total: { type: "computed", operation: "sum", operands: ["price", "delivery"] },
    after: { type: "computed", operation: "difference", operands: ["total", "delivery"] },
  };
  assert.deepEqual(computeFields(fields, { price: "12,,50", delivery: 15 }), {
    price: "12,,50",
    delivery: 15,
  });
  assert.equal(computeFields(fields, { delivery: 15 }).total, 15);
});
