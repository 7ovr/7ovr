import { createMarkdownParser } from "@/markdown-parser";
import {
  MarkdownParser,
  MarkdownSerializer,
  defaultMarkdownParser,
  defaultMarkdownSerializer,
  schema as basic,
  type MarkdownSerializerState,
} from "prosemirror-markdown";
import {
  Schema,
  type Fragment,
  type Mark,
  type MarkType,
  type Node,
  type NodeSpec,
  type NodeType,
} from "prosemirror-model";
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

const markdown = createMarkdownParser();
export const markdownParser = new MarkdownParser(schema, markdown, {
  ...defaultMarkdownParser.tokens,
  image: {
    node: "image",
    getAttrs: (token) => ({
      src: token.attrGet("src"),
      title: token.attrGet("title") || null,
      alt: markdown.renderer.renderInlineAsText(token.children ?? [], markdown.options, {}) || null,
    }),
  },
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

const { marks, nodes } = defaultMarkdownSerializer;
type Render = (typeof nodes)[string];
const options = { escapeExtraCharacters: /&(?=#?\w+;)|#(?=#*$)/g };
const encoded = (text: string) => "&#" + text.codePointAt(0) + ";";

interface Atom {
  text: string;
  node: Node;
  index: number;
  link: Mark | undefined;
  style: number;
  blank: boolean;
}

function look(node: Node) {
  const has = (type: MarkType) => type.isInSet(node.marks);
  const style = (has(schema.marks.em) ? 1 : 0) + (has(schema.marks.strong) ? 2 : 0);
  return { link: has(schema.marks.link), code: !!has(schema.marks.code), style };
}

function atoms(block: Node) {
  const found: Atom[] = [];
  block.forEach((node, _, index) => {
    const { link, code, style } = look(node);
    const whole = !node.isText || code;
    for (const text of whole ? [node.text ?? ""] : node.text!) {
      const blank = whole ? node.type === schema.nodes.hard_break : !text.trim();
      found.push({ text, node, index, link, style, blank });
    }
  });
  return found;
}

const isSpace = (text: string) => /^[ \t\r\n]$/.test(text);
const oneLine = (text: string) => text.replace(/(?<!\s)\s*[\r\n]\s*/g, " ");

function reading(block: Node) {
  return block.children
    .map((node) => {
      if (node.type === schema.nodes.hard_break) return "\n";
      const { link, code, style } = look(node);
      const { src = "", alt, title } = node.attrs;
      const image = [markdown.normalizeLink(src), alt || null, title];
      const target = link && [markdown.normalizeLink(link.attrs.href), link.attrs.title];
      const mark = JSON.stringify([code, image, target, style]);
      if (!node.isText || code) return (node.text ?? "") + mark;
      return Array.from(node.text!, (letter) =>
        letter.trim() ? letter + mark : isSpace(letter) ? " " : letter,
      ).join("");
    })
    .join("")
    .replace(/(?<! ) *\n */g, "\n")
    .replace(/^[ \n]+/, "")
    .trimEnd();
}

const literal = (text: string) => text.replace(/[\\`*_~[\]<>&!#]/g, "\\$&");
const destination = (address: string, title: string | null) =>
  "](" +
  address.replace(/[\\()"&<>]/g, "\\$&") +
  (title ? ' "' + oneLine(title).replace(/[\\"&]/g, "\\$&") + '"' : "") +
  ")";

function writeExactly(state: MarkdownSerializerState, block: Node) {
  const all = atoms(block);
  while (all.at(-1)?.blank) all.pop();
  const joined = (a: Atom | undefined, b: Atom | undefined) =>
    !!a && !!b && a.style === b.style && (a.link === b.link || !!(b.link && a.link?.eq(b.link)));
  for (const list of [all, [...all].reverse()])
    list.forEach((atom, at) => {
      if (atom.blank && !joined(list[at - 1], atom)) atom.style = 0;
    });
  const write = (text: string) => state.text(text, false);
  let sign = "_";
  let fresh = true;
  all.forEach((atom, at) => {
    const { text, node, link, style, blank, index } = atom;
    const [before, after] = [all[at - 1], all[at + 1]];
    const [linked, links] = [before, after].map((next) =>
      next?.link && link ? next.link.eq(link) : next?.link === link,
    );
    if (link && !linked) write("[");
    if (style && !joined(before, atom)) {
      sign = linked && before?.style && sign === "*" ? "_" : "*";
      write(sign.repeat(style));
    }
    if (node.type === schema.nodes.image) {
      const { src, alt, title } = node.attrs;
      write("![" + literal(oneLine(alt ?? "")) + destination(src, title));
    } else if (!node.isText) state.render(node, block, index);
    else if (look(node).code) {
      const fence = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((x) => x.length)) + 1);
      const space = /^`|`$/.test(text) || (/^ .*[^ ]/.test(text) && text.endsWith(" ")) ? " " : "";
      write(fence + space + text + space + fence);
    } else if (!fresh || link || !isSpace(text)) {
      const line = all.slice(at, at + 11).map((next) => next.text);
      const starts = fresh && /^(?:[-+=>|:]|\d{1,9}[.)])/.test(line.join(""));
      const beside = !style && ((linked && before?.style) || (links && after?.style));
      if (starts || (beside && /[^\s!-/:-@[-`{-~]/.test(text))) write(encoded(text));
      else write(literal(text));
    }
    if (style && !joined(atom, after)) write(sign.repeat(style));
    if (link && !links) write(destination(link.attrs.href, link.attrs.title));
    fresh = blank && (!text || (fresh && isSpace(text)));
  });
}

const exactSerializer = new MarkdownSerializer(
  { ...nodes, paragraph: writeExactly, heading: writeExactly },
  marks,
  options,
);

const checked = new WeakMap<Fragment, { type: NodeType; exact: string | undefined }>();
function exactText(block: Node) {
  const { content, type } = block;
  const known = checked.get(content);
  if (!content.size || known?.type === type) return known?.exact;
  const source = schema.nodes.doc.create(null, block);
  const { childCount, firstChild } = markdownParser.parse(plainSerializer.serialize(source));
  const same =
    childCount === 1 &&
    firstChild!.type === type &&
    (firstChild!.eq(block) || reading(firstChild!) === reading(block));
  const exact = same ? undefined : exactSerializer.serialize(source);
  checked.set(content, { type, exact });
  return exact;
}

const exactly =
  (render: Render): Render =>
  (state, node, parent, index) => {
    const exact = exactText(node);
    if (exact === undefined) return render(state, node, parent, index);
    if (node.type === schema.nodes.heading) state.write("#".repeat(node.attrs.level) + " ");
    state.text(exact, false);
    state.closeBlock(node);
  };

const text: Render = (state, node, parent, index) => {
  let text = node.text!;
  const previous = index ? parent.child(index - 1) : null;
  if (
    !node.marks.length &&
    (previous ? previous.type === schema.nodes.hard_break : parent.type !== schema.nodes.heading)
  ) {
    text = text.replace(/^[ \t\r\n]+/, "");
    const start = /^(\d{1,9}(?=[.)](?:\s|$))|(?=[-+=#>|:]))(.)/.exec(text);
    if (start && (previous || start[2] !== "|")) {
      state.text(start[1] + "\\" + start[2], false);
      text = text.slice(start[0].length);
    }
  }
  state.text(text, !("inAutolink" in state && state.inAutolink));
};

const plainSerializer = new MarkdownSerializer({ ...nodes, text }, marks, options);

export const markdownSerializer: MarkdownSerializer = new MarkdownSerializer(
  {
    ...nodes,
    text,
    paragraph: exactly(nodes.paragraph!),
    heading: exactly(nodes.heading!),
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
          cells.push(oneLine(inline).trimEnd().replace(/\|/g, "\\|").replace(/^\s/, encoded));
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
