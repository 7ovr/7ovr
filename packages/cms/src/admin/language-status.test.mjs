import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement as h } from "react";
import { AdminProvider } from "@7ovr/ui/provider";
import { LanguageStatus } from "../../dist/admin/language-status.js";
const { renderToStaticMarkup } = createRequire(import.meta.resolve("@7ovr/ui/button"))(
  "react-dom/server",
);
const languages = [
  { code: "pl", name: "Polish", status: "Published" },
  { code: "en-GB", name: "British English", status: "Changed" },
];
const render = (shared) =>
  renderToStaticMarkup(h(AdminProvider, { lang: "en" }, h(LanguageStatus, { languages, shared })));

test("the language badge names every status while showing only codes", () => {
  const markup = render("Published");
  assert.match(
    markup,
    /aria-label="Languages: Polish \(PL\) · Published, British English \(EN-GB\) · Published \+ draft"/,
  );
  assert.match(markup, />PL</);
  assert.match(markup, />EN-GB</);
  assert.doesNotMatch(markup, /Shared fields/);
});

test("pending shared fields join the language badge", () => {
  assert.match(render("Draft"), /Shared fields · Draft"/);
});
