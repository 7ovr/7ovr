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

test("the info button names every status beside a flag or code for each language", () => {
  const markup = render("Published");
  assert.match(
    markup,
    /aria-label="Languages: Polish \(PL\) · Published, British English \(EN-GB\) · Published \+ draft"/,
  );
  assert.equal(markup.match(/<svg aria-hidden="true" viewBox="0 0 60 40"/g).length, 2);
  assert.doesNotMatch(markup, /opacity-35/);
  assert.doesNotMatch(markup, /Shared fields/);
});

test("pending shared fields join the info button", () => {
  assert.match(render("Draft"), /Shared fields · Draft"/);
});

test("a site can choose a flag and an unknown language keeps its code", () => {
  const markup = renderToStaticMarkup(
    h(
      AdminProvider,
      { lang: "en" },
      h(LanguageStatus, {
        languages: [
          { code: "en", name: "English", status: "Draft" },
          { code: "ja", name: "Japanese", status: "Published" },
        ],
        shared: "Published",
        flags: { en: "/flags/us.svg" },
      }),
    ),
  );
  assert.match(markup, /<img alt="" src="\/flags\/us.svg"[^>]*opacity-35/);
  assert.match(markup, />JA</);
});
