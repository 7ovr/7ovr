import assert from "node:assert/strict";
import test from "node:test";
import { markdownParser, markdownSerializer } from "../../dist/admin/markdown-table.js";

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
