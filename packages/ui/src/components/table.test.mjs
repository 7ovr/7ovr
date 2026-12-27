import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { TableCell } from "@7ovr/ui/table";
import { TableActions } from "@7ovr/ui/table-actions";
import { TablePagination } from "@7ovr/ui/pagination";
import { SortableTableHead, TableSort } from "@7ovr/ui/table-sort";
import { AdminProvider } from "@7ovr/ui/provider";

test("mobile cells associate the localized label with one copy of the value", () => {
  const cell = render(h(TableCell, { mobileLabel: "Wiadomość" }, "<Hello>"));
  assert.match(cell, /data-slot="cell-label"[^>]*>Wiadomość/);
  assert.match(cell, /data-slot="cell-value"[^>]*>&lt;Hello&gt;/);
  assert.equal(cell.match(/Hello/g).length, 1);
  assert.doesNotMatch(render(h(TableCell, { colSpan: 3 }, "No entries")), /cell-label|cell-value/);
});
test("mobile sorting announces the next direction in the current language", () => {
  const sort = (descending) =>
    h(TableSort, {
      columns: [{ key: "title", label: "Title" }],
      column: "title",
      descending,
      onChange: () => {},
    });
  assert.match(render(sort(false)), /aria-label="Sort descending"/);
  const pl = render(h(AdminProvider, { lang: "pl" }, sort(true)));
  assert.match(pl, /aria-label="Sortuj rosnąco"/);
  assert.match(pl, /aria-label="Sortuj według"/);
});

test("row menus name their record and stop exposing unavailable actions while busy", () => {
  const row = render(
    h(AdminProvider, { lang: "pl" }, h(TableActions, { name: "Jo", disabled: true }, null)),
  );
  assert.match(row, /aria-label="Opcje dla Jo"/);
  assert.match(row, /disabled=""/);
});

test("the column header exposes the active direction only", () => {
  for (const [direction, expected] of [
    ["asc", "ascending"],
    ["desc", "descending"],
    [false, null],
  ]) {
    const html = render(h(SortableTableHead, { direction, label: "Title", onClick: () => {} }));
    assert.match(html, /scope="col"/);
    assert.equal(html.match(/aria-sort="([^"]+)"/)?.[1] ?? null, expected);
  }
});
test("pagination supports known totals, cursor lists and Polish labels", () => {
  const props = { page: 2, sizes: [10, 25, 50, 100], size: 25, canNext: true };
  const cursor = render(h(TablePagination, props));
  assert.match(cursor, />Page 2</);
  assert.doesNotMatch(cursor, /Page 2 of/);
  const last = render(h(TablePagination, { ...props, canNext: false }));
  assert.match(last, />Page 2 of 2</);
  const total = render(
    h(AdminProvider, { lang: "pl" }, h(TablePagination, { ...props, total: 3 })),
  );
  assert.match(total, />Strona 2 z 3</);
  assert.match(total, /aria-label="Wierszy na stronę"/);
});
