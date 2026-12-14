import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SearchInput } from "@7ovr/ui/search-input";
test("search has one clear control only when there is a query", () => {
  const field = (value) => render(h(SearchInput, { label: "Search", value, onChange: () => {} }));
  assert.doesNotMatch(field(""), /Clear search/);
  const markup = field("test");
  assert.match(markup, /role="searchbox"/);
  assert.match(markup, /aria-label="Clear search"/);
  assert.doesNotMatch(markup, /type="search"|type="submit"/);
});
