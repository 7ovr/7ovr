import assert from "node:assert/strict";
import test from "node:test";
import { EditorState, TextSelection } from "prosemirror-state";
import {
  editTable,
  markdownParser,
  markdownSerializer,
  schema,
} from "../../dist/admin/markdown-table.js";
import { squareRows } from "../../dist/admin/pasted-table.js";

test("pipe tables preserve alignment, inline formatting, escaped pipes and surrounding blocks", () => {
  const source = [
    "> A precise estimate",
    "",
    "| Left | Centre | Right |",
    "| :--- | :---: | ---: |",
    "| **A** | B\\|C | [Link](/work) |",
    "",
    "After",
  ].join("\n");
  const doc = markdownParser.parse(source);
  assert.equal(doc.child(0).type.name, "blockquote");
  const grid = doc.child(1);
  assert.equal(grid.type.name, "table");
  assert.deepEqual(
    grid.firstChild.content.content.map((cell) => cell.attrs.align),
    ["left", "center", "right"],
  );
  assert.equal(grid.lastChild.child(1).textContent, "B|C");
  assert.ok(markdownParser.parse(markdownSerializer.serialize(doc)).eq(doc));
});

test("table rows and columns can be added and removed around the cursor", () => {
  const source = "| A | B |\n| :--- | --- |\n| 1 | 2 |\n| 3 | 4 |";
  const doc = markdownParser.parse(source);
  const at = (state, text) => {
    let position;
    state.doc.descendants((node, pos) => {
      if (node.isText && node.text === text) position = pos;
    });
    return state.apply(state.tr.setSelection(TextSelection.create(state.doc, position)));
  };
  const run = (state, action) => {
    let next;
    assert.equal(
      editTable(action)(state, (tr) => (next = state.apply(tr))),
      true,
    );
    return next;
  };
  const text = (state) => markdownSerializer.serialize(state.doc).trimEnd();
  const start = EditorState.create({ doc });
  assert.equal(
    text(run(at(start, "2"), "addRow")),
    "| A | B |\n| :--- | --- |\n| 1 | 2 |\n|  |  |\n| 3 | 4 |",
  );
  const wide = run(at(start, "1"), "addColumn");
  assert.equal(text(wide), "| A |  | B |\n| :--- | --- | --- |\n| 1 |  | 2 |\n| 3 |  | 4 |");
  assert.equal(
    text(wide.apply(wide.tr.insertText("new"))),
    "| A |  | B |\n| :--- | --- | --- |\n| 1 | new | 2 |\n| 3 |  | 4 |",
  );
  assert.equal(text(run(at(start, "3"), "removeRow")), "| A | B |\n| :--- | --- |\n| 1 | 2 |");
  const narrow = run(at(start, "B"), "removeColumn");
  assert.equal(text(narrow), "| A |\n| :--- |\n| 1 |\n| 3 |");
  assert.equal(editTable("removeColumn")(narrow), false);
  assert.equal(editTable("removeRow")(at(start, "A")), false);
  assert.equal(text(run(at(start, "4"), "removeTable")), "");
});

test("pasted tables with merged cells become a full grid without losing a value", () => {
  const cell = (value, columns = 1, rows = 1) => ({ value, columns, rows });
  assert.deepEqual(squareRows([[cell("Prices", 2)], [cell("A"), cell("120")]]), [
    ["Prices", undefined],
    ["A", "120"],
  ]);
  assert.deepEqual(
    squareRows([
      [cell("Material"), cell("Size"), cell("Price")],
      [cell("PLA", 1, 2), cell("S"), cell("10")],
      [cell("L"), cell("20")],
      [],
    ]),
    [
      ["Material", "Size", "Price"],
      ["PLA", "S", "10"],
      [undefined, "L", "20"],
    ],
  );
  assert.deepEqual(squareRows([[cell("Title", 1000)], [cell("A")]]), [["Title"], ["A"]]);
  assert.deepEqual(squareRows([]), []);
});

test("a table with a short heading row keeps every cell after saving", () => {
  const { doc, table, table_row, table_header, table_cell } = schema.nodes;
  const cells = (type, ...texts) =>
    table_row.create(
      null,
      texts.map((text) => type.create(null, schema.text(text))),
    );
  const grid = table.create(null, [
    cells(table_header, "Prices"),
    cells(table_cell, "Model A", "120"),
  ]);
  const saved = markdownParser.parse(markdownSerializer.serialize(doc.create(null, grid)));
  assert.equal(saved.firstChild.lastChild.lastChild.textContent, "120");
});
