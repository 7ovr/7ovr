import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement as h } from "react";
import { AdminProvider } from "@7ovr/ui/provider";
import { TextInput } from "../../dist/admin/content-field.js";
const { renderToStaticMarkup } = createRequire(import.meta.resolve("@7ovr/ui/button"))(
  "react-dom/server",
);
const render = (props) =>
  renderToStaticMarkup(
    h(AdminProvider, { lang: "en" }, h(TextInput, { name: "headline", onChange() {}, ...props })),
  );

test("a one-line field stays an input", () => {
  assert.match(render({ value: "Ready prints" }), /<input/);
});

test("a stored line break is shown in a text area, even in a one-line field", () => {
  for (const multiline of [undefined, false]) {
    const markup = render({ value: "Ready prints.\nOr your own file.", multiline });
    assert.match(markup, /<textarea[^>]*>Ready prints\.\nOr your own file\.<\/textarea>/);
    assert.doesNotMatch(markup, /<input/);
  }
});
