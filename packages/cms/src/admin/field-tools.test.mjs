import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { createRequire } from "node:module";
const { renderToStaticMarkup } = createRequire(import.meta.resolve("@7ovr/ui/button"))(
  "react-dom/server",
);
import { duplicateRow, restoreRow, fieldIndex } from "../../dist/admin/field-tools.js";
import { PreviewPanel } from "../../dist/admin/preview-panel.js";
import { HistoryValue } from "../../dist/admin/publication-history.js";
import { defineConfig, validateContent, validatePublishedFields } from "@7ovr/cms";
import { publicationFields } from "../../dist/admin/publication.js";
const children = {
  name: { type: "text", label: "Partner" },
  logo: { type: "image" },
  addresses: { type: "array", fields: { city: { type: "text" } } },
};
const row = {
  id: crypto.randomUUID(),
  name: "Ola",
  logo: { id: crypto.randomUUID(), alt: "Logo" },
  addresses: [{ id: crypto.randomUUID(), city: "Poznań" }],
};
const field = { type: "array", rowLabel: "name", fields: children, section: "People" };
test("duplicates assign new row identities recursively and keep image references", () => {
  const copy = duplicateRow(row, children);
  assert.notEqual(copy.id, row.id);
  assert.notEqual(copy.addresses[0].id, row.addresses[0].id);
  assert.equal(copy.logo.id, row.logo.id);
  assert.equal(restoreRow([copy], { index: 0, row }, 1), null);
  assert.deepEqual(restoreRow([copy], { index: 0, row }, 2), [row, copy]);
  assert.equal(restoreRow([row], { index: 1, row }), null);
});
test("find and history expose row labels and positions instead of internal identifiers", () => {
  const index = fieldIndex({ people: field }, { people: [row] }, (x) => x);
  assert.equal(index.get("people." + row.id + ".name").title, "People 1 · Ola / Partner");
  const markup = renderToStaticMarkup(h(HistoryValue, { field, value: [row] }));
  assert.match(markup, /Partner/);
  assert.match(markup, /Poznań/);
  assert.ok(!markup.includes(row.id) && !markup.includes(row.addresses[0].id));
});
test("character limits count code points, allow long drafts and leave existing live content readable", () => {
  const fields = {
    headline: { localized: true, type: "text", maxLength: 3, recommendedLength: 2 },
  };
  const content = { headline: "a😀bc" };
  validateContent(fields, "localized", { headline: "a😀b" }, "publish");
  validateContent(fields, "localized", content, "draft");
  validatePublishedFields(fields, content);
  assert.throws(() => validateContent(fields, "localized", content, "publish"), /text length/);
  assert.equal(publicationFields(fields, { content }, false, (x) => x).errors.size, 1);
  for (const field of [
    { type: "number", maxLength: 2 },
    { type: "text", maxLength: 0 },
    { type: "text", maxLength: 2, recommendedLength: 3 },
  ])
    assert.throws(() =>
      defineConfig({ locales: ["en"], defaultLocale: "en", pages: { home: { field } } }),
    );
});
test("a minimum blocks publishing a lower number but keeps drafts and live content", () => {
  const fields = { price: { type: "number", min: 0 }, plain: { type: "number" } };
  validateContent(fields, "shared", { price: 0, plain: -5 }, "publish");
  validateContent(fields, "shared", { price: -1 }, "draft");
  validatePublishedFields(fields, { price: -1 });
  assert.throws(
    () => validateContent(fields, "shared", { price: -0.5 }, "publish"),
    /^Error: Invalid number: price$/,
  );
  const check = (price, live) =>
    publicationFields(fields, { content: { price } }, true, (x) => x, live).errors.get("price");
  assert.equal(check(-1), "This number is too low.");
  assert.equal(check(-1, true), undefined);
  assert.equal(check(0), undefined);
  for (const field of [
    { type: "number", min: "0" },
    { type: "number", min: Infinity },
    { type: "text", min: 1 },
  ])
    assert.throws(
      () => defineConfig({ locales: ["en"], defaultLocale: "en", pages: { home: { field } } }),
      /Invalid min on field/,
    );
});
test("history resolves internal links and the shared limit applies only when publishing shared fields", async () => {
  const { validateLiveShared } = await import("../../dist/schema.js");
  const { seoGuide } = await import("../../dist/admin/seo.js");
  const fields = { credit: { type: "text", maxLength: 3 } };
  validateLiveShared(fields, { credit: "legacy credit" });
  assert.throws(
    () => validateContent(fields, "shared", { credit: "legacy credit" }, "publish"),
    /text length/,
  );
  assert.equal(
    publicationFields(fields, { content: { credit: "legacy credit" } }, true, (x) => x, true).errors
      .size,
    0,
  );
  assert.equal(seoGuide({ seoTitle: { type: "text", recommendedLength: 70 } }, "seoTitle").max, 70);
  const target = { title: "News", path: "/news", id: crypto.randomUUID() };
  const html = renderToStaticMarkup(
    h(HistoryValue, {
      field: { type: "link" },
      value: "entry:" + target.id,
      linkTargets: [target],
    }),
  );
  assert.match(html, /News .*news/);
  assert.ok(!html.includes(target.id));
});

test("the fallback preview lists nested content by label without exposing stored JSON", () => {
  const introFields = {
    heading: { type: "text", label: "Heading" },
    cta: { type: "text", label: "Button" },
  };
  const markup = renderToStaticMarkup(
    h(PreviewPanel, {
      source: null,
      fields: { people: field, intro: { type: "group", label: "Intro", fields: introFields } },
      linkTargets: [],
      snapshot: {
        path: "/team",
        content: { people: [row], intro: { cta: "Join", heading: "Studio" } },
      },
    }),
  );
  assert.match(markup, /Page preview is not connected/);
  assert.match(markup, /Intro/);
  assert.match(markup, /Partner/);
  assert.match(markup, /Heading.*Studio.*Button.*Join/);
  assert.ok(!markup.includes("{") && !markup.includes("&quot;") && !markup.includes(row.id));
});
