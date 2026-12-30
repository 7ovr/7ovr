import { closeHistory } from "prosemirror-history";
import {
  DOMParser,
  Fragment,
  Slice,
  type Mark,
  type Node,
  type ResolvedPos,
  type Schema,
} from "prosemirror-model";
import {
  Plugin,
  Selection,
  TextSelection,
  type Command,
  type EditorState,
  type Transaction,
} from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { alignment, markdownParser, replaceTable, schema } from "@/admin/markdown-table";

interface Span<T> {
  value: T;
  columns: number;
  rows: number;
}

export function squareRows<T>(source: Span<T>[][]): (T | undefined)[][] {
  const taken = source.map(() => new Set<number>());
  const grid = source.map((): (T | undefined)[] => []);
  source.forEach((cells, row) => {
    let column = 0;
    for (const { value, columns, rows } of cells) {
      while (taken[row]!.has(column)) column++;
      grid[row]![column] = value;
      for (const line of taken.slice(row, row + Math.max(1, rows)))
        for (let offset = 0; offset < columns; offset++) line.add(column + offset);
      column += Math.max(1, columns);
    }
  });
  const width = Math.max(0, ...grid.map((cells) => cells.length));
  return grid
    .filter((cells) => cells.length)
    .map((cells) => Array.from({ length: width }, (_, column) => cells[column]));
}

export function inline(content: Fragment) {
  const nodes: Node[] = [];
  content.descendants((node) => {
    if (!node.isTextblock && !node.isInline) return true;
    const children = node.isInline ? [node] : node.children;
    if (nodes.length && children.length && !node.isInline) nodes.push(schema.text(" "));
    for (const child of children)
      if (child.isText) nodes.push(schema.text(child.text!.replace(/\s+/g, " "), child.marks));
      else nodes.push(child.type === schema.nodes.image ? child : schema.text(" "));
    return false;
  });
  return Fragment.fromArray(nodes);
}

const links = /^(?:https?:\/\/|mailto:|tel:|\/|#|\.\.?\/)/i;
const images = /^(?:https?:\/\/|\/|data:image\/(?:png|gif|jpeg|webp);)/i;

export function webAddress(value: string | null, allowed = links) {
  const address = value?.trim().replace(/\s/g, "%20");
  return address && allowed.test(address) ? address : undefined;
}

export function linkAround({ selection: { $from, from, to } }: EditorState) {
  const runs: { mark: Mark; from: number; to: number }[] = [];
  $from.parent.forEach((node, offset) => {
    const mark = schema.marks.link.isInSet(node.marks);
    const start = $from.start() + offset;
    const last = runs.at(-1);
    if (!mark) return;
    if (last?.to === start && last.mark.eq(mark)) last.to += node.nodeSize;
    else runs.push({ mark, from: start, to: start + node.nodeSize });
  });
  return runs.find((run) => run.from <= from && to <= run.to);
}

export const changeLink =
  (href: string | undefined): Command =>
  (state, dispatch) => {
    const { link } = schema.marks;
    const found = linkAround(state);
    const { from, to } = found ?? state.selection;
    const { tr } = state;
    if (!href) tr.removeMark(from, to, link);
    else if (found?.mark.attrs.href !== href) {
      if (from === to) tr.insertText(href, from);
      const end = from === to ? from + href.length : to;
      tr.addMark(from, end, link.create({ ...found?.mark.attrs, href }));
    }
    dispatch?.(tr);
    return true;
  };

export const pasteParser: DOMParser = new DOMParser(schema as Schema, [
  {
    tag: "table",
    node: "table",
    getContent(dom) {
      const { caption, rows } = dom as HTMLTableElement;
      const { table_row, table_header, table_cell } = schema.nodes;
      const source: Span<HTMLElement | undefined>[][] = Array.from(rows, (row) =>
        Array.from(row.cells, (cell) => ({
          value: cell,
          columns: cell.colSpan,
          rows: cell.rowSpan || rows.length,
        })),
      );
      if (caption) source.unshift([{ value: caption, columns: 1, rows: 1 }]);
      const own = (dom as Element).closest("[data-pm-slice]");
      return Fragment.fromArray(
        squareRows(source).map((cells, index) => {
          const heading = own ? cells.some((cell) => cell?.tagName === "TH") : index === 0;
          return table_row.create(
            null,
            cells.map((cell) =>
              (heading ? table_header : table_cell).create(
                cell && {
                  align: alignment(cell.style.textAlign),
                  uncopied: cell.hasAttribute("data-uncopied"),
                },
                cell && inline(pasteParser.parse(cell).content),
              ),
            ),
          );
        }),
      );
    },
  },
  {
    tag: "a[href]",
    mark: "link",
    getAttrs(dom) {
      const href = webAddress(dom.getAttribute("href"));
      return href ? { href, title: dom.getAttribute("title") } : false;
    },
  },
  {
    tag: "img",
    node: "image",
    getAttrs(dom) {
      const src = webAddress(dom.getAttribute("src"), images);
      return src ? { src, title: dom.getAttribute("title"), alt: dom.getAttribute("alt") } : false;
    },
  },
  ...DOMParser.fromSchema(schema).rules.filter(
    (rule) => !("tag" in rule && /^(?:a|img)\[/.test(rule.tag!)),
  ),
]);

interface Edge {
  row: number;
  column: number;
  offset: number;
}

const isTable = (node?: Node | null) => node?.type === schema.nodes.table;
const rowsOf = (grid: Node) => grid.children.map((row) => row.children.slice());
const edgeOf = (position: ResolvedPos): Edge => ({
  row: position.index(-2),
  column: position.index(-1),
  offset: position.parentOffset,
});
const tableFrom = (rows: Node[][]) =>
  schema.nodes.table.create(
    null,
    rows.map((cells) => schema.nodes.table_row.create(null, cells)),
  );

function tableAround(position: ResolvedPos) {
  return position.depth > 2 && isTable(position.node(-2)) ? position.before(-2) : null;
}

function textblocks(content: Fragment) {
  const blocks: Node[] = [];
  let tables = 0;
  content.descendants((node) => {
    if (node.isTextblock) blocks.push(node);
    if (isTable(node)) tables++;
    return !node.isTextblock;
  });
  return { blocks, tables };
}

function selected({ doc, selection: { $from, $to } }: EditorState): [ResolvedPos, ResolvedPos] {
  if ($from.sameParent($to) || (tableAround($from) === null && tableAround($to) === null))
    return [$from, $to];
  const untouched = (position: ResolvedPos, offset: number) =>
    position.parentOffset === offset &&
    (position.parent.content.size > 0 || tableAround(position) === null);
  const start = untouched($from, $from.parent.content.size)
    ? Selection.findFrom(doc.resolve($from.after()), 1, true)?.$from
    : $from;
  const end = untouched($to, 0)
    ? Selection.findFrom(doc.resolve($to.before()), -1, true)?.$to
    : $to;
  return start && end && start.pos <= end.pos ? [start, end] : [$from, $from];
}

function split(grid: Node, from: Edge | null, to: Edge | null, copy: boolean) {
  return grid.children.map((row, y) =>
    row.children.map((cell, x) => {
      const size = cell.content.size;
      const before = from ? y - from.row || x - from.column : 1;
      const after = to ? to.row - y || to.column - x : 1;
      const inside = before >= 0 && after >= 0;
      const start = before ? 0 : from!.offset;
      const end = after ? size : to!.offset;
      if (copy)
        return cell.type.create(
          { align: cell.attrs.align, uncopied: !inside },
          inside ? cell.content.cut(start, end) : null,
        );
      return inside ? cell.copy(cell.content.cut(0, start).append(cell.content.cut(end))) : cell;
    }),
  );
}

function openDepth(slice: Slice, side: "firstChild" | "lastChild", limit: number) {
  let depth = 0;
  for (let node = slice.content[side]; node && depth < limit && !isTable(node); node = node[side])
    depth++;
  return depth;
}

function closeTables(slice: Slice) {
  return textblocks(slice.content).blocks.length > 1
    ? new Slice(
        slice.content,
        openDepth(slice, "firstChild", slice.openStart),
        openDepth(slice, "lastChild", slice.openEnd),
      )
    : slice;
}

function withTable(content: Fragment, last: boolean, grid: Node): Fragment {
  const index = last ? content.childCount - 1 : 0;
  const node = content.child(index);
  return content.replaceChild(
    index,
    isTable(node) ? grid : node.copy(withTable(node.content, last, grid)),
  );
}

export function copiedCells(state: EditorState) {
  const [$from, $to] = selected(state);
  const first = tableAround($from);
  const last = tableAround($to);
  const slice = state.doc.slice($from.pos, $to.pos, true);
  if ($from.sameParent($to) || (first === null && last === null)) return slice;
  const from = edgeOf($from);
  const to = edgeOf($to);
  if (first === last) {
    const rows = split($from.node(-2), from, to, true).slice(from.row, to.row + 1);
    if (!rows[1]) rows[0] = rows[0]!.filter((cell) => !cell.attrs.uncopied);
    return new Slice(Fragment.from(tableFrom(rows)), 0, 0);
  }
  let { content } = slice;
  if (first !== null)
    content = withTable(
      content,
      false,
      tableFrom(split($from.node(-2), from, null, true).slice(from.row)),
    );
  if (last !== null)
    content = withTable(
      content,
      true,
      tableFrom(split($to.node(-2), null, to, true).slice(0, to.row + 1)),
    );
  return closeTables(new Slice(content, slice.openStart, slice.openEnd));
}

function clear(state: EditorState, $from: ResolvedPos, $to: ResolvedPos) {
  const { tr } = state;
  const first = tableAround($from);
  const last = tableAround($to);
  if ($from.sameParent($to) || (first === null && last === null))
    return tr
      .delete($from.pos, $to.pos)
      .setSelection(TextSelection.near(tr.doc.resolve($from.pos)));
  const from = edgeOf($from);
  const to = edgeOf($to);
  if (first !== null && first === last)
    return replaceTable(
      tr,
      first,
      split($from.node(-2), from, to, false),
      from.row,
      from.column,
      from.offset,
    );
  if (last !== null) {
    const end = $to.after(-2);
    tr.replaceWith(
      last,
      end,
      $to.pos + 3 === end ? [] : tableFrom(split($to.node(-2), null, to, false)),
    );
  }
  tr.delete(first === null ? $from.pos : $from.after(-2), last ?? $to.pos);
  if (first === null) return tr.setSelection(TextSelection.create(tr.doc, $from.pos));
  if ($from.pos > first + 3)
    return replaceTable(
      tr,
      first,
      split($from.node(-2), from, null, false),
      from.row,
      from.column,
      from.offset,
    );
  tr.replaceWith(first, $from.after(-2), schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, first + 1));
}

const skipped = (cell: Node) => cell.attrs.uncopied && !cell.content.size;

function fits(rows: Node[][], part: Node, row: number, column: number) {
  return part.children.every((line, y) =>
    line.children.every((cell, x) => skipped(cell) || !rows[row + y]?.[column + x]?.content.size),
  );
}

function fill(rows: Node[][], part: Node, row: number, column: number) {
  const { table_cell } = schema.nodes;
  part.forEach((line, _, y) => {
    const cells = (rows[row + y] ??= []);
    line.forEach((cell, _, x) => {
      while (cells.length <= column + x) cells.push((cells[0]?.type ?? table_cell).create());
      if (!skipped(cell)) cells[column + x] = cells[column + x]!.copy(cell.content);
    });
  });
  const width = Math.max(...rows.map((cells) => cells.length));
  for (const cells of rows) while (cells.length < width) cells.push(cells[0]!.type.create());
  return rows;
}

function insertBelow(tr: Transaction, slice: Slice) {
  const end = tr.selection.$from.after(-2);
  tr.insert(end, schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, end + 1)).replaceSelection(slice);
}

export function replaceCells(state: EditorState, pasted?: Slice) {
  const { selection } = state;
  const inside = tableAround(selection.$from) !== null || tableAround(selection.$to) !== null;
  const single = selection.$from.sameParent(selection.$to);
  const found = pasted && textblocks(pasted.content);
  if (inside ? single && !pasted : !found?.tables) return null;
  const [$from, $to] = selected(state);
  const tr = inside ? clear(state, $from, $to) : state.tr;
  if (!pasted) return tr;
  const $at = tr.selection.$to;
  const start = tableAround($at);
  if (start !== null && (!found!.tables || found!.blocks.length < 2))
    return tr.replaceWith($at.pos, $at.pos, inline(pasted.content));
  const slice = closeTables(pasted);
  if (start === null) return tr.replaceSelection(slice);
  const filled = slice.content.content.filter(
    (node) => !node.isTextblock || inline(Fragment.from(node)).size,
  );
  const head = filled[0]!;
  if (filled.length > 1 || !isTable(head))
    return insertBelow(tr, closeTables(new Slice(Fragment.from(filled), 0, slice.openEnd)));
  const rows = rowsOf($at.node(-2));
  let { row, column } = edgeOf($at);
  const last = tableAround($to) === tableAround($from) ? $to.index(-2) : rows.length - 1;
  const lead = head.child(0).children.findIndex((cell) => !skipped(cell));
  column = Math.max(0, column - Math.max(0, lead));
  const insertRows = (count: number) =>
    rows.splice(
      last + 1,
      0,
      ...Array.from({ length: count }, () => [schema.nodes.table_cell.create()]),
    );
  const wide = column > 0 && column + head.child(0).childCount > rows[0]!.length;
  if (!single && !wide && !fits(rows, head, row, column))
    insertRows(Math.max(0, head.childCount - (last - row + 1)));
  if (wide || !fits(rows, head, row, column)) {
    insertRows(head.childCount);
    row = last + 1;
    column = 0;
  }
  fill(rows, head, row, column);
  row += head.childCount - 1;
  column += head.lastChild!.childCount - 1;
  return replaceTable(tr, start, rows, row, column, rows[row]![column]!.content.size);
}

export function pasteMarkdown(view: EditorView, event: ClipboardEvent) {
  const { state } = view;
  const text = event.clipboardData?.getData("text/plain");
  if (!text?.includes("|") || !text.includes("\n") || state.selection.$from.parent.type.spec.code)
    return false;
  const { content } = markdownParser.parse(text);
  if (!content.content.some(isTable)) return false;
  const slice = new Slice(content, 0, 0);
  const tr = replaceCells(state, slice) ?? state.tr.replaceSelection(slice);
  view.dispatch(tr.setMeta("uiEvent", "paste").scrollIntoView());
  return true;
}

export function applyEdit(state: EditorState, tr: Transaction) {
  const alone =
    tr.getMeta("cut") !== undefined || ["paste", "drop", "command"].includes(tr.getMeta("uiEvent"));
  const replaced = tr.docChanged && !state.selection.empty;
  const next = state.apply(alone || replaced ? closeHistory(tr) : tr);
  return alone ? next.apply(closeHistory(next.tr)) : next;
}

interface Cut {
  before: EditorState;
  after: EditorState;
  html: string;
}

function pasteBack(state: EditorState, event: ClipboardEvent) {
  const cut = tableEditing.getState(state);
  const html = event.clipboardData
    ?.getData("text/html")
    .replace(/^[^]*<!--StartFragment-->|<!--EndFragment-->[^]*$|^<meta[^>]*>/g, "");
  if (
    !cut?.html ||
    cut.html !== html ||
    !cut.after.doc.eq(state.doc) ||
    !cut.after.selection.eq(state.selection)
  )
    return null;
  const { doc, selection } = cut.before;
  const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
  return tr.setSelection(TextSelection.create(tr.doc, selection.to));
}

export const tableEditing: Plugin<Cut | null> = new Plugin<Cut | null>({
  state: {
    init: () => null,
    apply(tr, cut, before, after) {
      const html: string | undefined = tr.getMeta("cut");
      if (html && textblocks(before.selection.content().content).tables)
        return { before, after, html };
      if (cut && tr.getMeta("appendedTransaction")?.getMeta("cut")) return { ...cut, after };
      return html === undefined ? cut : null;
    },
  },
  appendTransaction(_transactions, _before, { doc, tr }) {
    const ends: number[] = [];
    doc.descendants((node, position, parent) => {
      if (isTable(node) && parent!.lastChild === node) ends.unshift(position + node.nodeSize);
      return !node.isTextblock && !isTable(node);
    });
    for (const end of ends) tr.insert(end, schema.nodes.paragraph.create());
    return ends.length ? tr : null;
  },
  props: {
    clipboardParser: pasteParser,
    transformPasted: closeTables,
    transformCopied: (slice, view) =>
      view.state.selection instanceof TextSelection ? copiedCells(view.state) : slice,
    handleTextInput(view, _from, _to, text) {
      const { $from, $to } = view.state.selection;
      if ($from.sameParent($to)) return false;
      const tr = replaceCells(view.state, new Slice(Fragment.from(schema.text(text)), 0, 0));
      if (tr) view.dispatch(tr.scrollIntoView());
      return Boolean(tr);
    },
    handleDrop(view, event, slice, moved) {
      const { state } = view;
      if (moved && replaceCells(state)) return true;
      const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
      if (!at || tableAround(state.doc.resolve(at.pos)) === null) return false;
      const { blocks, tables } = textblocks(slice.content);
      if (tables && blocks.length > 1) return true;
      const tr = moved ? state.tr.deleteSelection() : state.tr;
      tr.insert(tr.mapping.map(at.pos), inline(slice.content));
      view.dispatch(tr.setMeta("uiEvent", "drop"));
      return true;
    },
    handlePaste(view, event, slice) {
      const tr = pasteBack(view.state, event) ?? replaceCells(view.state, slice);
      if (tr) view.dispatch(tr.setMeta("uiEvent", "paste").scrollIntoView());
      return Boolean(tr);
    },
  },
});
