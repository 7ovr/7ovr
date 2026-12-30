import {
  DOMParser,
  Fragment,
  Slice,
  type Node,
  type ResolvedPos,
  type Schema,
} from "prosemirror-model";
import { Plugin, TextSelection, type EditorState, type Transaction } from "prosemirror-state";
import { alignment, replaceTable, schema } from "@/admin/markdown-table";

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
      if (own && source[1])
        while (source[0]!.length < source[1].length)
          source[0]!.unshift({ value: undefined, columns: 1, rows: 1 });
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

function singleTable(slice: Slice | undefined) {
  const filled = slice?.content.content.filter(
    (node) => !node.isTextblock || inline(Fragment.from(node)).size,
  );
  const grid = filled?.length === 1 ? filled[0]! : null;
  return grid?.type === schema.nodes.table && (grid.childCount > 1 || grid.child(0).childCount > 1)
    ? grid
    : null;
}

function tableAround(position: ResolvedPos) {
  return position.depth > 2 && position.node(-2).type === schema.nodes.table
    ? position.before(-2)
    : null;
}

export function copiedCells({ selection: { $from, $to } }: EditorState) {
  const start = tableAround($from);
  if (start === null || start !== tableAround($to) || $from.sameParent($to)) return null;
  const { table, table_row } = schema.nodes;
  const first = $from.index(-2);
  const last = $to.index(-2);
  const rows = $from.node(-2).children.slice(first, last + 1);
  const copied = rows.map((row, y) => {
    const cells = row.children.map((cell, x) => {
      const before = y === 0 && x < $from.index(-1);
      const after = first + y === last && x > $to.index(-1);
      const to = first + y === last && x === $to.index(-1) ? $to.parentOffset : undefined;
      const from = y === 0 && x === $from.index(-1) ? $from.parentOffset : 0;
      return before || after
        ? cell.type.create({ uncopied: true })
        : cell.type.create({ align: cell.attrs.align }, cell.content.cut(from, to));
    });
    return table_row.create(
      null,
      first === last ? cells.slice($from.index(-1), $to.index(-1) + 1) : cells,
    );
  });
  return new Slice(Fragment.from(table.create(null, copied)), 0, 0);
}

function trimmed(position: ResolvedPos, after: boolean, added = Fragment.empty) {
  const row = position.index(-2);
  const column = position.index(-1);
  const rows = position.node(-2).children.map((line, y) =>
    line.children.map((cell, x) => {
      const order = (y - row || x - column) * (after ? 1 : -1);
      if (order > 0) return cell;
      if (order < 0) return cell.copy(Fragment.empty);
      return cell.copy(
        after
          ? cell.content.cut(position.parentOffset)
          : cell.content.cut(0, position.parentOffset).append(added),
      );
    }),
  );
  return rows.filter(
    (cells, y) =>
      (after ? y >= row : y <= row) && (y !== row || cells.some((cell) => cell.childCount)),
  );
}

function insertBelow(tr: Transaction, slice?: Slice) {
  const end = tr.selection.$from.after(-2);
  if (slice || !tr.doc.nodeAt(end)?.isTextblock) tr.insert(end, schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, end + 1));
  return slice ? tr.replaceSelection(slice) : tr;
}

function replaceAcross(state: EditorState, slice?: Slice) {
  const { $from, $to } = state.selection;
  const { paragraph, table, table_row } = schema.nodes;
  const tr = state.tr;
  const first = tableAround($from);
  const last = tableAround($to);
  if (last !== null) {
    const rows = trimmed($to, true).map((cells) => table_row.create(null, cells));
    tr.replaceWith(last, $to.after(-2), rows.length ? table.create(null, rows) : []);
  }
  if (first === null) {
    tr.delete($from.pos, last!).setSelection(TextSelection.create(tr.doc, $from.pos));
    return slice ? tr.replaceSelection(slice) : tr;
  }
  tr.delete($from.after(-2), last ?? $to.pos);
  const only = slice?.content.childCount === 1 && slice.content.firstChild!;
  const added = only && (only.isInline || only.isTextblock) ? inline(slice!.content) : null;
  const rows = trimmed($from, false, added ?? undefined);
  if (rows.length) {
    const row = rows.length - 1;
    const column = row === $from.index(-2) ? $from.index(-1) : rows[row]!.length - 1;
    replaceTable(tr, first, rows, row, column, rows[row]![column]!.content.size);
    if (added || (!slice && row === $from.index(-2))) return tr;
    return insertBelow(tr, slice);
  }
  tr.replaceWith(first, $from.after(-2), paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, first + 1));
  return slice ? tr.replaceSelection(slice) : tr;
}

export function replaceCells(state: EditorState, slice?: Slice) {
  const { $from, $to } = state.selection;
  const { table_cell } = schema.nodes;
  const start = tableAround($from);
  if (start !== tableAround($to)) return replaceAcross(state, slice);
  if (start === null) return null;
  const single = $from.sameParent($to);
  const pasted = singleTable(slice);
  if (single && !slice) return null;
  const mixed =
    slice && !pasted && slice.content.childCount > 1
      ? slice.content.content.some((node) => node.type === schema.nodes.table)
      : false;
  if (single && mixed) return insertBelow(state.tr.deleteSelection(), slice);
  const added = slice && !pasted && !mixed ? inline(slice.content) : Fragment.empty;
  if (single && !pasted) return state.tr.replaceWith($from.pos, $to.pos, added);
  const rows = $from.node(-2).children.map((row) => row.children.slice());
  let row = $from.index(-2);
  let column = $from.index(-1);
  let offset = $from.parentOffset + added.size;
  const last = $to.index(-2);
  if (!single)
    rows.forEach((cells, y) =>
      cells.forEach((cell, x) => {
        const order = (y - row || x - column) * (y - last || x - $to.index(-1));
        if (y === row && x === column)
          cells[x] = cell.copy(cell.content.cut(0, $from.parentOffset).append(added));
        else if (y === last && x === $to.index(-1))
          cells[x] = cell.copy(cell.content.cut($to.parentOffset));
        else if (order < 0) cells[x] = cell.copy(Fragment.empty);
      }),
    );
  if (pasted) {
    const lead = pasted.child(0).children.findIndex((cell) => !cell.attrs.uncopied);
    column = Math.max(0, column - Math.max(0, lead));
    const occupied = () =>
      pasted.children.some((line, y) =>
        line.children.some(
          (cell, x) => !cell.attrs.uncopied && rows[row + y]?.[column + x]?.content.size,
        ),
      );
    const insertRows = (count: number) =>
      rows.splice(last + 1, 0, ...Array.from({ length: count }, () => [table_cell.create()]));
    if (!single && occupied()) insertRows(Math.max(0, pasted.childCount - (last - row + 1)));
    if (occupied()) {
      insertRows(pasted.childCount);
      row = last + 1;
      column = 0;
    }
    pasted.forEach((line, _, y) => {
      const cells = (rows[row + y] ??= []);
      line.forEach((cell, _, x) => {
        while (cells.length <= column + x) cells.push((cells[0]?.type ?? table_cell).create());
        if (!cell.attrs.uncopied) cells[column + x] = cells[column + x]!.copy(cell.content);
      });
    });
    const width = Math.max(...rows.map((cells) => cells.length));
    for (const cells of rows) while (cells.length < width) cells.push(cells[0]!.type.create());
    row += pasted.childCount - 1;
    column += pasted.lastChild!.childCount - 1;
    offset = rows[row]![column]!.content.size;
  }
  const tr = replaceTable(state.tr, start, rows, row, column, offset);
  return mixed ? insertBelow(tr, slice) : tr;
}

export const tableEditing = new Plugin({
  appendTransaction: (_transactions, _before, { doc, tr }) =>
    doc.lastChild?.type === schema.nodes.table
      ? tr.insert(doc.content.size, schema.nodes.paragraph.create())
      : null,
  props: {
    clipboardParser: pasteParser,
    transformCopied: (slice, view) => copiedCells(view.state) ?? slice,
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
      const tr = moved ? state.tr.deleteSelection() : state.tr;
      view.dispatch(tr.insert(tr.mapping.map(at.pos), inline(slice.content)));
      return true;
    },
    handlePaste(view, _event, slice) {
      const tr = replaceCells(view.state, slice);
      if (tr) view.dispatch(tr.scrollIntoView());
      return Boolean(tr);
    },
  },
});
