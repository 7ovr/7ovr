import assert from "node:assert/strict";
import test from "node:test";
import { history, undo } from "prosemirror-history";
import { EditorState, TextSelection } from "prosemirror-state";
import {
  editTable,
  markdownParser,
  markdownSerializer,
  schema,
} from "../../dist/admin/markdown-table.js";
import { Fragment, Slice } from "prosemirror-model";
import {
  applyEdit,
  changeLink,
  copiedCells,
  pasteMarkdown,
  replaceCells,
  squareRows,
  tableEditing,
  webAddress,
} from "../../dist/admin/pasted-table.js";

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

test("a pasted address is kept only when it works on a website", () => {
  assert.equal(webAddress(" https://example.com/a b "), "https://example.com/a%20b");
  assert.equal(webAddress("tel:+48 600 100 200"), "tel:+48%20600%20100%20200");
  for (const value of ["/offer", "#prices", "mailto:a@example.com"])
    assert.equal(webAddress(value), value);
  for (const value of [null, "", "file:///C:/price.doc", "C:\\price.doc", "javascript:alert(1)"])
    assert.equal(webAddress(value), undefined);
});

test("bold and italic text next to a letter or a sign never shows asterisks", () => {
  const { doc, paragraph } = schema.nodes;
  const { strong, em } = schema.marks;
  for (const [before, marked, after] of [
    ["", "Cena:", "120 zł"],
    ["cena", ":", " 120"],
    ["tel", "(24h)", "żółty"],
    ["a", "b", "c"],
    ["x ", "Uwaga:", " tekst"],
    ["a", "!", ""],
  ])
    for (const marks of [[strong.create()], [em.create()], [em.create(), strong.create()]]) {
      const source = doc.create(
        null,
        paragraph.create(null, [
          ...(before ? [schema.text(before)] : []),
          schema.text(marked, marks),
          ...(after ? [schema.text(after)] : []),
        ]),
      );
      const markdown = markdownSerializer.serialize(source);
      assert.ok(markdownParser.parse(markdown).eq(source), markdown);
    }
});

test("typed lines keep their numbers and signs after saving", () => {
  const { doc, paragraph, heading, hard_break } = schema.nodes;
  const lines = [
    "2) Returns",
    "7) Delivery",
    "120.",
    "1. First",
    "+",
    "- dash",
    "a &copy; b",
    "= 5",
  ];
  const paragraphs = lines.map((line) => paragraph.create(null, schema.text(line)));
  const broken = paragraph.create(
    null,
    lines.flatMap((line, index) => [...(index ? [hard_break.create()] : []), schema.text(line)]),
  );
  const source = doc.create(null, [
    heading.create({ level: 2 }, schema.text("1. Guide to C #")),
    ...paragraphs,
    broken,
  ]);
  const markdown = markdownSerializer.serialize(source);
  assert.ok(markdownParser.parse(markdown).eq(source), markdown);
});

test("pasting, typing and clearing across table cells keep the other values in place", () => {
  const doc = markdownParser.parse("| M | P |\n| --- | --- |\n| A1 | 120 |\n| B2 | 225 |");
  const find = (text) => {
    let position;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === text) position = pos;
    });
    return position;
  };
  const select = (from, to) =>
    EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
  const rows = (tr) =>
    tr.doc.firstChild.children.map((row) => row.children.map((cell) => cell.textContent));
  const slice = (markdown) => new Slice(markdownParser.parse(markdown).content, 0, 0);
  const pair = slice("| X | 555 |\n| --- | --- |\n| Y | 888 |");
  assert.deepEqual(rows(replaceCells(select(find("A1"), find("225") + 3), pair)), [
    ["M", "P"],
    ["X", "555"],
    ["Y", "888"],
  ]);
  assert.deepEqual(rows(replaceCells(select(find("A1")), pair)), [
    ["M", "P"],
    ["A1", "120"],
    ["X", "555"],
    ["Y", "888"],
    ["B2", "225"],
  ]);
  assert.deepEqual(rows(replaceCells(select(find("120"), find("120") + 3), pair)), [
    ["M", "P"],
    ["A1", ""],
    ["X", "555"],
    ["Y", "888"],
    ["B2", "225"],
  ]);
  assert.deepEqual(rows(replaceCells(select(find("120"), find("B2") + 1))), [
    ["M", "P"],
    ["A1", ""],
    ["2", "225"],
  ]);
  assert.deepEqual(rows(replaceCells(select(find("A1") + 2), slice("one\n\ntwo"))), [
    ["M", "P"],
    ["A1one two", "120"],
    ["B2", "225"],
  ]);
  const { table, table_row, table_cell } = schema.nodes;
  const part = table.create(null, [
    table_row.create(null, [
      table_cell.create({ uncopied: true }),
      table_cell.create(null, schema.text("9")),
    ]),
  ]);
  assert.deepEqual(rows(replaceCells(select(find("A1")), new Slice(Fragment.from(part), 0, 0))), [
    ["M", "P"],
    ["A1", "120"],
    ["", "9"],
    ["B2", "225"],
  ]);
  assert.deepEqual(
    rows(replaceCells(select(find("120"), find("B2") + 2), new Slice(Fragment.from(part), 0, 0))),
    [
      ["M", "P"],
      ["A1", "9"],
      ["", "225"],
    ],
  );
  const cut = EditorState.create({ doc }).apply(replaceCells(select(find("120"), find("B2") + 2)));
  const back = table.create(null, [
    table_row.create(null, [table_cell.create(null, schema.text("120"))]),
    table_row.create(null, [table_cell.create({ uncopied: true })]),
  ]);
  assert.deepEqual(rows(replaceCells(cut, new Slice(Fragment.from(back), 0, 0))), [
    ["M", "P"],
    ["A1", "120"],
    ["", "225"],
  ]);
  assert.equal(replaceCells(select(find("A1"))), null);
  const cleared = replaceCells(select(find("A1") + 1, find("120") + 1), slice("x"));
  assert.equal(cleared.selection.$from.parent.textContent, "Ax");
  assert.equal(cleared.selection.$from.parentOffset, 2);
});

test("a selection reaching outside a table never moves a value to another column or row", () => {
  const source =
    "Before\n\n| M | P |\n| --- | --- |\n| A1 | 120 |\n| B2 | 225 |\n\nAfter\n\n| C | 9 |\n| --- | --- |\n| D | 8 |";
  const doc = markdownParser.parse(source);
  const find = (text) => {
    let position;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === text) position = pos;
    });
    return position;
  };
  const result = (from, to, slice) => {
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
    const tr = replaceCells(state, slice);
    tr.doc.check();
    return tr.doc.children.map((node) =>
      node.type === schema.nodes.table
        ? node.children.map((row) => row.children.map((cell) => cell.textContent).join("|"))
        : node.textContent,
    );
  };
  const pair = markdownParser.parse("| X | 555 |\n| --- | --- |\n| Y | 888 |");
  const slice = new Slice(pair.content, 0, 0);
  const rest = ["C|9", "D|8"];
  assert.deepEqual(result(find("A1"), find("After") + 5, slice), [
    "Before",
    ["M|P", "X|555", "Y|888"],
    rest,
  ]);
  assert.deepEqual(result(find("120"), find("After")), [
    "Before",
    ["M|P", "A1|", "|"],
    "After",
    rest,
  ]);
  assert.deepEqual(result(find("Before") + 3, find("A1") + 2), [
    "Bef",
    ["|", "|120", "B2|225"],
    "After",
    rest,
  ]);
  assert.deepEqual(result(find("225"), find("C") + 1), [
    "Before",
    ["M|P", "A1|120", "B2|"],
    ["|9", "D|8"],
  ]);
});

test("a table at the end of the text keeps an unsaved line below it", () => {
  const source = "| A | B |\n| --- | --- |\n| 1 | 2 |";
  let state = EditorState.create({ doc: markdownParser.parse(source), plugins: [tableEditing] });
  state = state.apply(state.tr);
  assert.equal(state.doc.childCount, 2);
  assert.equal(state.doc.lastChild.type, schema.nodes.paragraph);
  assert.equal(
    markdownSerializer.serialize(state.doc),
    markdownSerializer.serialize(markdownParser.parse(source)),
  );
  state = state.apply(state.tr.insertText("After", state.doc.content.size - 1));
  assert.equal(state.apply(state.tr).doc.childCount, 2);
});

test("copying part of a table keeps every value in its column", () => {
  const doc = markdownParser.parse(
    "| M | P |\n| --- | --- |\n| A1 | 120 |\n| B2 | 225 |\n\nAfter\n\n| C | 9 |\n| --- | --- |\n| D | 8 |",
  );
  const find = (text) => {
    let position;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === text) position = pos;
    });
    return position;
  };
  const copy = (from, to) =>
    copiedCells(
      EditorState.create({ doc, selection: TextSelection.create(doc, from, to) }),
    ).content.content.map((node) =>
      node.type === schema.nodes.table
        ? node.children.map((row) => row.children.map((cell) => cell.textContent).join("|"))
        : node.textContent,
    );
  assert.deepEqual(copy(find("120"), find("After")), [["|120", "B2|225"]]);
  assert.deepEqual(copy(find("A1"), find("120")), [["A1"]]);
  assert.deepEqual(copy(find("A1") + 2, find("B2") + 2), [["|120", "B2|"]]);
  assert.deepEqual(copy(find("225"), find("C") + 1), [["|225"], "After", ["C|"]]);
});

const clipboard = (html) => ({ clipboardData: { getData: () => html } });

test("cells pasted straight back after a cut return exactly where they were", () => {
  const source =
    "Before\n\n| M | P |\n| --- | --- |\n| Model A | 120 |\n| Model B | 225 |\n\nAfter";
  const start = EditorState.create({ doc: markdownParser.parse(source), plugins: [tableEditing] });
  const size = start.doc.content.size;
  const positions = Array.from({ length: size + 1 }, (_, at) => at).filter(
    (at) => start.doc.resolve(at).parent.isTextblock,
  );
  const paste = tableEditing.props.handlePaste;
  for (const from of positions)
    for (const to of positions.filter((at) => at > from)) {
      const selection = TextSelection.create(start.doc, from, to);
      let state = start.apply(start.tr.setSelection(selection));
      const cells = replaceCells(state);
      if (!cells) continue;
      const slice = copiedCells(state);
      state = state.apply(cells.setMeta("cut", "<table>"));
      if (state.doc.eq(start.doc)) continue;
      const view = { state, dispatch: (tr) => (state = state.apply(tr)) };
      assert.equal(paste.call(tableEditing, view, clipboard("<table>"), slice), true);
      assert.ok(state.doc.eq(start.doc), `${from}-${to}: ${state.doc}`);
    }
});

test("copied text outside a table keeps its heading and list", () => {
  const doc = markdownParser.parse(
    "## Title\n\n- one\n- two\n\nText\n\n| A | B |\n| --- | --- |\n| 1 | 2 |",
  );
  for (let from = 0; from < doc.content.size; from++)
    for (let to = from + 1; to <= doc.content.size; to++) {
      const [start, end] = [doc.resolve(from), doc.resolve(to)];
      if (!start.parent.isTextblock || !end.parent.isTextblock) continue;
      const selection = TextSelection.create(doc, from, to);
      const slice = copiedCells(EditorState.create({ doc, selection }));
      const inTable = [start, end].some(
        (at) => at.depth > 2 && at.node(1).type === schema.nodes.table,
      );
      if (!inTable) assert.ok(slice.eq(selection.content()), `${from}-${to}: ${slice}`);
    }
});

test("a paste after a cut never brings back older content", () => {
  const find = (doc, text) => {
    let position;
    doc.descendants((node, pos) => {
      if (node.isText && node.text === text) position = pos;
    });
    return position;
  };
  const doc = markdownParser.parse("| M | P |\n| --- | --- |\n| X | 120 |\n| X1 | 20 |");
  const start = EditorState.create({ doc, plugins: [tableEditing] });
  const first = start.apply(start.tr);
  const pick = (state, from, to) =>
    state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
  const row = pick(first, find(doc, "X"), find(doc, "120") + 3);
  const cut = row.apply(replaceCells(row).setMeta("cut", "<old>"));
  const paste = (state, html, slice) => {
    let next = state;
    const view = { state, dispatch: (tr) => (next = state.apply(tr)) };
    tableEditing.props.handlePaste.call(tableEditing, view, clipboard(html), slice);
    return next.doc.textBetween(0, next.doc.content.size, "|");
  };
  const other = copiedCells(pick(first, find(doc, "X1"), find(doc, "20") + 2));
  assert.equal(paste(cut, "<new>", other), "M|P|X1|20|X1|20|");
  assert.equal(paste(cut, "<old>", copiedCells(row)), "M|P|X|120|X1|20|");
  const end = pick(cut, cut.doc.content.size - 1, cut.doc.content.size - 1);
  const typed = end.apply(end.tr.insertText("Important"));
  const again = pick(typed, cut.selection.from, cut.selection.from);
  assert.match(paste(again, "<old>", copiedCells(row)), /Important$/);
});

test("undo separates typing from what was cut, pasted, dropped or deleted right beside it", () => {
  const start = (source) =>
    EditorState.create({ doc: markdownParser.parse(source), plugins: [tableEditing, history()] });
  const text = (state) => state.doc.textBetween(0, state.doc.content.size, "|");
  const type = (state, value) => applyEdit(state, state.tr.insertText(value));
  const back = (state) => {
    let next;
    undo(state, (tr) => (next = applyEdit(state, tr)));
    return next;
  };
  const place = (state, at) => state.tr.setSelection(TextSelection.create(state.doc, at));
  const paste = (state) => {
    let next;
    const view = { state, dispatch: (tr) => (next = applyEdit(state, tr)) };
    const event = clipboard("| A | B |\n| --- | --- |\n| 1 | 2 |");
    assert.equal(pasteMarkdown(view, event), true);
    return next;
  };
  const intro = start("Intro");
  const typed = type(applyEdit(intro, place(intro, 6)), " more");
  const pasted = paste(typed);
  assert.match(text(pasted), /Intro more\|.*A\|B\|1\|2/);
  assert.equal(text(back(pasted)), "Intro more");
  assert.equal(text(back(type(pasted, "ABC"))), text(pasted));

  const drop = typed.tr.insertText("dropped").setMeta("uiEvent", "drop");
  assert.equal(text(back(applyEdit(typed, drop))), "Intro more");
  const all = typed.tr.setSelection(TextSelection.create(typed.doc, 1, 11));
  const selected = applyEdit(typed, all);
  assert.equal(text(back(applyEdit(selected, selected.tr.deleteSelection()))), "Intro more");
  assert.equal(text(back(type(type(selected, "N"), "ew"))), "Intro more");
  const cut = applyEdit(selected, selected.tr.deleteSelection().setMeta("cut", ""));
  assert.equal(text(back(cut)), "Intro more");
  assert.equal(text(back(type(cut, "ABC"))), "");
});

test("a link keeps its text when its address changes or goes away", () => {
  const saved = (source, from, to, href) => {
    const doc = markdownParser.parse(source);
    let state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
    changeLink(href)(state, (tr) => (state = state.apply(tr)));
    return markdownSerializer.serialize(state.doc);
  };
  const source = 'See [Latest **news**](/news "Title") now';
  for (let from = 5; from <= 16; from++)
    for (let to = from; to <= 16; to++) {
      assert.equal(saved(source, from, to, "/a"), 'See [Latest **news**](/a "Title") now');
      assert.equal(saved(source, from, to, "/news"), source);
      assert.equal(saved(source, from, to, undefined), "See Latest **news** now");
    }
  assert.equal(saved("See news", 9, 9, "/a"), "See news[/a](/a)");
  assert.equal(saved("See news", 5, 9, "/a"), "See [news](/a)");
});

const letters = (node) => {
  const found = [node.textContent];
  node.descendants(({ text, marks }) => {
    for (const letter of text?.replace(/\s/g, "") ?? "")
      found.push(
        [letter, ...marks.map(({ type, attrs }) => type.name + (attrs.href ?? ""))].join(),
      );
  });
  return found;
};

test("bold over part of an italic text never shows asterisks", () => {
  const { doc, paragraph, heading, table, table_row, table_header } = schema.nodes;
  const { strong, em } = schema.marks;
  const plain = paragraph.create(null, schema.text("one three four five"));
  for (let from = 1; from <= 20; from++)
    for (let to = from + 1; to <= 20; to++) {
      if (/^\s|\s$/.test(plain.textBetween(from - 1, to - 1))) continue;
      const start = EditorState.create({ doc: doc.create(null, plain) });
      const { content } = start.tr.addMark(11, 15, em.create()).addMark(from, to, strong.create())
        .doc.firstChild;
      const source = doc.create(null, [
        paragraph.create(null, content),
        heading.create({ level: 2 }, content),
        table.create(null, table_row.create(null, table_header.create(null, content))),
      ]);
      const markdown = markdownSerializer.serialize(source);
      assert.deepEqual(letters(markdownParser.parse(markdown)), letters(source), markdown);
    }
});

test("formatted text inside a word, a number or a link reads back exactly", () => {
  const { doc, paragraph, heading, table, table_row, table_header, blockquote } = schema.nodes;
  const { strong, em, link } = schema.marks;
  const to = (href) => link.create({ href });
  const [bold, italic] = [strong.create(), em.create()];
  for (const [text, ...ranges] of [
    ["Learn more today", [6, 10, italic], [0, 8, bold], [12, 14, italic]],
    ["pogrubione i pochylone", [15, 19, italic], [18, 21, bold]],
    ["Webovr", [0, 3, bold], [0, 3, to("/web")]],
    ["BrandNext now", [0, 5, bold], [5, 9, to("/next")]],
    ["Model 1.5", [6, 9, italic], [6, 8, bold]],
    ["order_id 4*5", [0, 8, italic], [5, 6, bold]],
    ["__init__ and **kwargs", [2, 6, italic]],
    ["<info@example.com>", [0, 18, to("/contact")]],
    ["Call us now!", [0, 4, to("/new?x=3&copy;foo")]],
    ["Sale!Shop", [5, 9, to("/shop")]],
    ["1. first", [1, 2, bold]],
  ]) {
    const start = doc.create(null, paragraph.create(null, schema.text(text)));
    const { tr } = EditorState.create({ doc: start });
    for (const [from, end, mark] of ranges) tr.addMark(from + 1, end + 1, mark);
    const { content } = tr.doc.firstChild;
    const source = doc.create(null, [
      paragraph.create(null, content),
      heading.create({ level: 2 }, content),
      blockquote.create(null, paragraph.create(null, content)),
      table.create(null, table_row.create(null, table_header.create(null, content))),
    ]);
    const markdown = markdownSerializer.serialize(source);
    assert.deepEqual(letters(markdownParser.parse(markdown)), letters(source), markdown);
  }
});

test("an image keeps its address and its whole description", () => {
  const read = (source) => markdownParser.parse(source).firstChild.firstChild.attrs;
  assert.equal(read("![City *Łódź* `today`](/x.jpg)").alt, "City Łódź today");
  for (const [src, alt] of [
    ["/x.ico?x=3&copy;foo", null],
    ["/x_(1).png", "A *star*, [note] & <tag@example.com>"],
    ["/%C5%82.png", "Łódź &amp; me"],
  ]) {
    const image = schema.nodes.image.create({ src, alt, title: '"Q" &copy;' });
    const link = schema.marks.link.create({ href: "/a" });
    const { doc, paragraph } = schema.nodes;
    for (const content of [image, [schema.text("a"), image.mark([link]), schema.text("b")]]) {
      const source = doc.create(null, paragraph.create(null, content));
      const markdown = markdownSerializer.serialize(source);
      assert.ok(markdownParser.parse(markdown).eq(source), markdown);
    }
  }
});

test("line breaks and unusual spaces in an image keep a table row whole", () => {
  const { doc, paragraph, table, table_row, table_header, table_cell, image } = schema.nodes;
  const photo = image.create({
    src: "/x.jpg",
    alt: "Front\n\nand  back\u00a0side",
    title: "A\n\nB",
  });
  const row = (type, ...content) =>
    table_row.create(null, [type.create(null, content), type.create(null, schema.text("10"))]);
  const grid = table.create(null, [row(table_header, photo), row(table_cell, photo)]);
  const saved = markdownParser.parse(markdownSerializer.serialize(doc.create(null, grid)));
  assert.equal(saved.childCount, 1);
  saved.firstChild.forEach((cells) => {
    const { alt, title } = cells.firstChild.firstChild.attrs;
    assert.deepEqual([alt, title], ["Front and  back\u00a0side", "A B"]);
    assert.equal(cells.lastChild.textContent, "10");
  });
  const alone = doc.create(null, paragraph.create(null, photo));
  const { alt, title } = markdownParser.parse(markdownSerializer.serialize(alone)).firstChild
    .firstChild.attrs;
  assert.deepEqual([alt, title], ["Front and  back\u00a0side", "A B"]);
});

test("an indent made with non-breaking spaces survives a save", () => {
  const { doc, paragraph, heading, table, table_row, table_header, hard_break } = schema.nodes;
  const [bold, code] = [schema.marks.strong.create(), schema.marks.code.create()];
  for (const content of [
    [schema.text("\u00a0\u00a0 Indented")],
    [schema.text("\u00a0- not a list")],
    [schema.text("\u00a0"), schema.text("Bold", [bold]), schema.text(" text")],
    [schema.text("\u2003Wide")],
    [schema.text("a"), schema.text(" \u00a0 ", [code]), schema.text("b")],
  ]) {
    const source = doc.create(null, [
      paragraph.create(null, content),
      heading.create({ level: 2 }, content),
      paragraph.create(null, [schema.text("Line"), hard_break.create(), ...content]),
      table.create(null, table_row.create(null, table_header.create(null, content))),
    ]);
    const markdown = markdownSerializer.serialize(source);
    const saved = markdownParser.parse(markdown);
    assert.ok(saved.eq(source), markdown);
    assert.equal(markdownSerializer.serialize(saved), markdown);
  }
  const empty = table_header.create(null, schema.text("\u00a0"));
  const blank = doc.create(null, table.create(null, table_row.create(null, empty)));
  assert.equal(markdownSerializer.serialize(blank), "|  |\n| --- |\n");
});

test("a long run of spaces does not slow down saving", () => {
  const { doc, paragraph, table, table_row, table_header } = schema.nodes;
  for (const space of [" ", "\u00a0"]) {
    const long = schema.text("a" + space.repeat(50_000) + "b");
    const cells = table_row.create(null, table_header.create(null, long));
    const code = schema.text(space.repeat(50_000) + "`", [schema.marks.code.create()]);
    const source = doc.create(null, [
      table.create(null, cells),
      paragraph.create(null, long),
      paragraph.create(null, [schema.text("x"), code]),
    ]);
    const started = performance.now();
    markdownSerializer.serialize(source);
    assert.ok(performance.now() - started < 1500);
  }
});
