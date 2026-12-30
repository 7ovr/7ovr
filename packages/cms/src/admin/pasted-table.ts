import { DOMParser, Fragment, type Node, type Schema, type Slice } from "prosemirror-model";
import type { EditorState } from "prosemirror-state";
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
                cell ? { align: alignment(cell.style.textAlign) } : { uncopied: Boolean(own) },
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

export function replaceCells(state: EditorState, slice?: Slice) {
  const { $from, $to } = state.selection;
  const { table, table_cell } = schema.nodes;
  if ($from.depth < 3 || $from.node(-2).type !== table) return null;
  const start = $from.before(-2);
  if ($to.depth !== $from.depth || $to.before(-2) !== start) return null;
  const single = $from.sameParent($to);
  const pasted = singleTable(slice);
  if (single && !slice) return null;
  const added = slice && !pasted ? inline(slice.content) : Fragment.empty;
  if (single && !pasted) return state.tr.replaceWith($from.pos, $to.pos, added);
  const rows = $from.node(-2).children.map((row) => row.children.slice());
  let row = $from.index(-2);
  let column = $from.index(-1);
  let offset = $from.parentOffset + added.size;
  if (!single) {
    const last = [$to.index(-2), $to.index(-1)] as const;
    rows.forEach((cells, y) =>
      cells.forEach((cell, x) => {
        const first = y === row && x === column;
        const final = y === last[0] && x === last[1];
        if (first) cells[x] = cell.copy(cell.content.cut(0, $from.parentOffset).append(added));
        else if (final) cells[x] = cell.copy(cell.content.cut($to.parentOffset));
        else if (
          (y > row || (y === row && x > column)) &&
          (y < last[0] || (y === last[0] && x < last[1]))
        )
          cells[x] = cell.copy(Fragment.empty);
      }),
    );
  }
  if (pasted) {
    const occupied = pasted.children.some((line, y) =>
      line.children.some(
        (cell, x) => !cell.attrs.uncopied && rows[row + y]?.[column + x]?.content.size,
      ),
    );
    if (single && occupied) {
      rows.splice(++row, 0, ...pasted.children.map(() => [table_cell.create()]));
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
  return replaceTable(state.tr, start, rows, row, column, offset);
}
