import assert from "node:assert/strict";
import test from "node:test";
import { EditorState, TextSelection } from "prosemirror-state";
import { editTable, markdownParser, markdownSerializer } from "../../dist/admin/markdown-table.js";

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
