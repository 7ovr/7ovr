import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement as h } from "react";
import { AdminProvider } from "@7ovr/ui/provider";
import { PreviewPanel } from "../../dist/admin/preview-panel.js";
const { renderToStaticMarkup } = createRequire(import.meta.resolve("@7ovr/ui/button"))(
  "react-dom/server",
);
const render = (unpublished) =>
  renderToStaticMarkup(
    h(
      AdminProvider,
      { lang: "en" },
      h(PreviewPanel, {
        language: "English",
        publicUrl: "https://example.com/en",
        source: "/cms-preview?entryId=1&locale=en",
        fields: {},
        linkTargets: [],
        version: 1,
        hasDraft: true,
        unpublished,
        onSave() {},
      }),
    ),
  );

test("the preview is marked as a draft only when it differs from the live page", () => {
  assert.match(render(true), /data-status="Draft"/);
  assert.doesNotMatch(render(false), /data-status="Draft"/);
});
