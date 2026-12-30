import { createMarkdownParser } from "@/markdown-parser";
import {
  MarkdownParser,
  MarkdownSerializer,
  defaultMarkdownParser,
  defaultMarkdownSerializer,
  schema as basic,
} from "prosemirror-markdown";
import { Schema, type Node, type NodeSpec } from "prosemirror-model";
import { TextSelection, type Command, type Transaction } from "prosemirror-state";

type Align = "left" | "center" | "right";
export function alignment(value: string | null): Align | null {
  return value === "left" || value === "center" || value === "right" ? value : null;
}

function cell(tag: "th" | "td"): NodeSpec {
  return {
    content: "(text | image)*",
    isolating: true,
    attrs: { align: { default: null }, uncopied: { default: false } },
    parseDOM: [{ tag, getAttrs: (el) => ({ align: alignment(el.style.textAlign) }) }],
    toDOM: (node) => [
      tag,
      {
        scope: tag === "th" ? "col" : null,
        "data-uncopied": node.attrs.uncopied ? "" : null,
        style: node.attrs.align ? "text-align:" + node.attrs.align : null,
      },
      0,
    ],
  };
}

const tableNodes = {
  table: {
    group: "block",
    content: "table_row+",
    isolating: true,
    parseDOM: [{ tag: "table" }],
    toDOM: () => ["table", ["tbody", 0]],
  },
  table_row: {
    content: "table_header+ | table_cell+",
    parseDOM: [{ tag: "tr" }],
    toDOM: () => ["tr", 0],
  },
  table_header: cell("th"),
  table_cell: cell("td"),
} satisfies Record<string, NodeSpec>;

function withTables<N extends string, M extends string>(base: Schema<N, M>) {
  return new Schema<N | keyof typeof tableNodes, M>({
    nodes: base.spec.nodes.append(tableNodes),
    marks: base.spec.marks,
  });
}

export const schema = withTables(basic);

export const markdownParser = new MarkdownParser(schema, createMarkdownParser(), {
  ...defaultMarkdownParser.tokens,
  table: { block: "table" },
  thead: { ignore: true },
  tbody: { ignore: true },
  tr: { block: "table_row" },
  th: {
    block: "table_header",
    getAttrs: (token) => ({
      align: alignment(String(token.attrGet("style")).replace("text-align:", "")),
    }),
  },
  td: {
    block: "table_cell",
    getAttrs: (token) => ({
      align: alignment(String(token.attrGet("style")).replace("text-align:", "")),
    }),
  },
});

function emphasised(node: Node | null) {
  return node?.isText && node.marks.some(({ type: { name } }) => name === "strong" || name === "em")
    ? node.text!
    : "";
}

const encoded = (text: string) => (text ? "&#" + text.codePointAt(0) + ";" : "");

const { marks, nodes } = defaultMarkdownSerializer;
const options = { escapeExtraCharacters: /&(?=#?\w+;)|#(?=#*$)/g };
const underscored = { ...marks, em: { ...marks.em!, open: "_", close: "_" } };

function readsBack({ content }: Node, set: typeof marks) {
  const { doc, paragraph } = schema.nodes;
  const source = doc.create(null, paragraph.create(null, content));
  const { text } = markdownSerializer.nodes;
  const saved = new MarkdownSerializer({ ...nodes, text: text! }, set, options).serialize(source);
  return markdownParser.parse(saved).textContent.trim() === source.textContent.trim();
}

const inline =
  (render: (typeof nodes)[string]): (typeof nodes)[string] =>
  (state, node, parent, index) => {
    const mixed = ["em", "strong"].every((name) =>
      node.children.some((child) => child.marks.some(({ type }) => type.name === name)),
    );
    const set = mixed && !readsBack(node, marks) && readsBack(node, underscored);
    Object.assign(state, { marks: set ? underscored : marks });
    render(state, node, parent, index);
    Object.assign(state, { marks });
  };

export const markdownSerializer: MarkdownSerializer = new MarkdownSerializer(
  {
    ...nodes,
    paragraph: inline(nodes.paragraph!),
    heading: inline(nodes.heading!),
    text(state, node, parent, index) {
      const plain = !node.marks.length;
      const previous = index ? parent.child(index - 1) : null;
      const before = plain ? emphasised(previous) : "";
      const after = plain ? emphasised(parent.maybeChild(index + 1)) : "";
      let text = node.text!;
      if (
        plain &&
        (previous
          ? previous.type === schema.nodes.hard_break
          : parent.type !== schema.nodes.heading)
      ) {
        text = text.trimStart();
        const start = /^(\d{1,9}(?=[.)](?:\s|$))|(?=[-+=#>|:]))(.)/.exec(text);
        if (start && (previous || start[2] !== "|")) {
          state.text(start[1] + "\\" + start[2], false);
          text = text.slice(start[0].length);
        }
      }
      const first = /[\p{P}\p{S}]$/u.test(before) ? (/^[\p{L}\p{N}]/u.exec(text)?.[0] ?? "") : "";
      text = text.slice(first.length);
      const last = /^[\p{P}\p{S}]/u.test(after) ? (/[\p{L}\p{N}]$/u.exec(text)?.[0] ?? "") : "";
      state.text(encoded(first), false);
      state.text(
        text.slice(0, text.length - last.length),
        !("inAutolink" in state && state.inAutolink),
      );
      state.text(encoded(last), false);
    },
    table(state, table) {
      const delimiters: Record<Align, string> = { left: ":---", center: ":---:", right: "---:" };
      let width = 0;
      table.forEach((row) => (width = Math.max(width, row.childCount)));
      table.forEach((row, _, index) => {
        const cells: string[] = [];
        const dividers: string[] = [];
        row.forEach((cell) => {
          const paragraph = schema.nodes.paragraph.create(null, cell.content);
          const inline: string = markdownSerializer.serialize(
            schema.nodes.doc.create(null, paragraph),
          );
          cells.push(inline.replace(/\|/g, "\\|"));
          const align = alignment(cell.attrs.align);
          dividers.push(align ? delimiters[align] : "---");
        });
        while (cells.length < width) {
          cells.push("");
          dividers.push("---");
        }
        state.write("| " + cells.join(" | ") + " |\n");
        if (index === 0) state.write("| " + dividers.join(" | ") + " |\n");
      });
      state.closeBlock(table);
    },
  },
  marks,
  options,
);

export const insertTable: Command = (state, dispatch) => {
  const { table, table_row, table_header, table_cell } = schema.nodes;
  const { $from } = state.selection;
  if (
    $from.parent.type.spec.code ||
    $from.parent.type === table_cell ||
    $from.parent.type === table_header
  )
    return false;
  const grid = table.create(
    null,
    [table_header, table_cell].map((type) =>
      table_row.create(null, [type.create(), type.create()]),
    ),
  );
  if (dispatch) {
    const tr = state.tr.replaceSelectionWith(grid);
    tr.doc.descendants((node, pos) => {
      if (node === grid) tr.setSelection(TextSelection.create(tr.doc, pos + 3));
      return node !== grid;
    });
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export function moveCell(backward: boolean): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    if ($from.depth < 3 || $from.node(-2).type !== schema.nodes.table) return false;
    const table = $from.node(-2);
    const positions: number[] = [];
    table.descendants((node, pos) => {
      if (node.isTextblock) positions.push($from.start(-2) + pos + 1);
      return !node.isTextblock;
    });
    const next = positions[positions.indexOf($from.start()) + (backward ? -1 : 1)];
    if (next === undefined) return false;
    if (dispatch)
      dispatch(state.tr.setSelection(TextSelection.create(state.doc, next)).scrollIntoView());
    return true;
  };
}

export const nextTableRow: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth < 3 || $from.node(-2).type !== schema.nodes.table) return false;
  const table = $from.node(-2);
  const tr = state.tr;
  const nextRow = $from.after(-1);
  if ($from.index(-2) === table.childCount - 1) {
    const headers = table.firstChild;
    if (!headers) return false;
    const cells = headers.content.content.map((header) =>
      schema.nodes.table_cell.create(header.attrs),
    );
    tr.insert(nextRow, schema.nodes.table_row.create(null, cells));
  }
  const row = tr.doc.nodeAt(nextRow);
  if (!row) return false;
  let pos = nextRow + 2;
  for (let i = 0; i < Math.min($from.index(-1), row.childCount - 1); i++)
    pos += row.child(i).nodeSize;
  if (dispatch) dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView());
  return true;
};

export const exitTable: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth < 3 || $from.node(-2).type !== schema.nodes.table) return false;
  const end = $from.after(-2);
  const tr = state.tr;
  if (tr.doc.nodeAt(end)?.type !== schema.nodes.paragraph)
    tr.insert(end, schema.nodes.paragraph.create());
  if (dispatch) dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
  return true;
};

export const tableActions = [
  "addRow",
  "removeRow",
  "addColumn",
  "removeColumn",
  "removeTable",
] as const;
export type TableAction = (typeof tableActions)[number];

export function replaceTable(
  tr: Transaction,
  start: number,
  rows: Node[][],
  row: number,
  column: number,
  offset = 0,
) {
  const { table, table_row } = schema.nodes;
  const grid = table.create(
    null,
    rows.map((cells) => table_row.create(null, cells)),
  );
  tr.replaceWith(start, start + tr.doc.nodeAt(start)!.nodeSize, grid);
  let position = start + 3 + offset;
  for (const cells of rows.slice(0, row))
    position += cells.reduce((size, cell) => size + cell.nodeSize, 2);
  for (const cell of rows[row]!.slice(0, column)) position += cell.nodeSize;
  return tr.setSelection(TextSelection.create(tr.doc, position));
}

export function editTable(action: TableAction): Command {
  return (state, dispatch) => {
    const { $from } = state.selection;
    const { table, table_cell } = schema.nodes;
    if ($from.depth < 3 || $from.node(-2).type !== table) return false;
    const grid = $from.node(-2);
    const start = $from.before(-2);
    let row = $from.index(-2);
    let column = $from.index(-1);
    const rows = grid.content.content.map((item) => item.content.content);
    const header = rows[0];
    if (!header) return false;
    if (action === "removeRow" && row === 0) return false;
    if (action === "removeColumn" && header.length < 2) return false;
    if (dispatch) {
      const tr = state.tr;
      if (action === "removeTable") {
        tr.replaceWith(start, start + grid.nodeSize, schema.nodes.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, start + 1));
      } else {
        if (action === "addRow")
          rows.splice(
            ++row,
            0,
            header.map((cell) => table_cell.create(cell.attrs)),
          );
        if (action === "removeRow") rows.splice(row, 1);
        if (action === "addColumn") column++;
        const next = rows.map((cells) => {
          const copy = cells.slice();
          if (action === "addColumn") copy.splice(column, 0, cells[0]!.type.create());
          if (action === "removeColumn") copy.splice(column, 1);
          return copy;
        });
        row = Math.min(row, next.length - 1);
        column = Math.min(column, next[0]!.length - 1);
        replaceTable(tr, start, next, row, column);
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}
