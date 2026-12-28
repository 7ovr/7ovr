import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { ListFilterIcon } from "lucide-react";
import { Button } from "@7ovr/ui/button";
import { TableFilter } from "@7ovr/ui/table-filter";

test("a filter shows a short label and value while keeping its full accessible name", () => {
  const markup = render(
    h(TableFilter, {
      icon: ListFilterIcon,
      label: "Status",
      accessibleLabel: "Translation status",
      value: "draft",
      items: [
        { value: "all", label: "All" },
        { value: "draft", label: "Draft" },
      ],
      onChange() {},
    }),
  );
  assert.match(markup, /aria-label="Translation status"/);
  assert.match(markup, />Status</);
  assert.match(markup, /title="Draft"[^>]*>Draft</);
});

test("only icon buttons are marked for the square toolbar size", () => {
  assert.match(render(h(Button, { size: "icon" })), /data-size="icon"/);
  assert.match(render(h(Button, null, "Create")), /data-size="default"/);
});
