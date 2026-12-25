import assert from "node:assert/strict";
import test from "node:test";
import {
  lengthVerdict,
  lengthGuides,
  publicUrl,
  searchSnippet,
  seoFields,
  truncateSnippet,
} from "../../dist/admin/seo.js";

const site = { defaultLocale: "pl" };

test("groups localized SEO images and optional SEO text fields in the SEO tab", () => {
  assert.deepEqual(
    seoFields({
      title: { type: "text", localized: true },
      seoTitle: { type: "text", localized: true },
      seoDescription: { type: "text", localized: true },
      seoImage: { type: "image", localized: true },
      heroImage: { type: "image", localized: true },
    }),
    ["seoTitle", "seoDescription", "seoImage"],
  );
  assert.deepEqual(
    seoFields({
      seoTitle: { type: "text" },
      seoDescription: { type: "text", localized: true, required: true },
      seoImage: { type: "image", localized: false },
    }),
    [],
  );
});

test("rates SEO lengths against search result limits", () => {
  assert.equal(lengthVerdict("  ", lengthGuides.seoTitle), "empty");
  assert.equal(lengthVerdict("Short", lengthGuides.seoTitle), "short");
  assert.equal(lengthVerdict("A".repeat(45), lengthGuides.seoTitle), "good");
  assert.equal(lengthVerdict("A".repeat(61), lengthGuides.seoTitle), "long");
});

test("truncates snippets on a word boundary", () => {
  assert.equal(truncateSnippet("Fits", 10), "Fits");
  assert.equal(truncateSnippet("Design studio in Warsaw, Poland", 20), "Design studio in…");
});

test("builds public URLs with the locale prefix policy", () => {
  assert.equal(
    publicUrl(site, "pl", "/oferta", "https://example.pl/"),
    "https://example.pl/oferta",
  );
  assert.equal(publicUrl(site, "en", "/", "https://example.pl"), "https://example.pl/en");
  assert.equal(publicUrl(site, "en", "news", "https://example.pl"), "https://example.pl/en/news");
  assert.equal(
    publicUrl({ ...site, prefixDefaultLocale: true }, "pl", null, "https://example.pl"),
    "https://example.pl/pl",
  );
});

test("previews the search result with the page title as a fallback", () => {
  const snippet = searchSnippet({
    site,
    origin: "https://example.pl",
    locale: "en",
    path: "/news",
    title: "News",
    seoTitle: "",
    seoDescription: "",
  });
  assert.equal(snippet.title, "News");
  assert.equal(snippet.titleSource, "page");
  assert.equal(snippet.breadcrumb, "https://example.pl › en › news");
  assert.equal(snippet.description, "");
  assert.equal(searchSnippet({ ...snippetInput(), seoTitle: "Latest news" }).titleSource, "seo");
});

function snippetInput() {
  return {
    site,
    origin: "https://example.pl",
    locale: "pl",
    path: "/",
    title: "",
    seoTitle: "",
    seoDescription: "",
  };
}

test("snippet limits and length meters count Unicode code points consistently", () => {
  for (const guide of Object.values(lengthGuides)) {
    const exact = "a".repeat(guide.max - 2) + "😀b";
    assert.equal(lengthVerdict(exact, guide), "good");
    assert.equal(truncateSnippet(exact, guide.max), exact);
    const cut = truncateSnippet(exact + "more", guide.max);
    assert.equal(cut, "a".repeat(guide.max - 2) + "😀…");
    assert.equal(cut.isWellFormed(), true);
  }
});
