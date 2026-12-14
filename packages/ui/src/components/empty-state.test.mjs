import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { SearchIcon } from "lucide-react";
import { EmptyState, EmptyTableRow } from "@7ovr/ui/empty-state";
test("the empty result spans the table and announces its title", () => {
  const markup = render(
    h(EmptyTableRow, { columns: 5 }, h(EmptyState, { title: "No results", icon: SearchIcon })),
  );
  assert.match(markup, /colspan="5"/i);
  assert.match(markup, /role="status"/);
  assert.match(markup, /No results/);
});
