import { DOMParser, Fragment, type Node, type Schema } from "prosemirror-model";
import { alignment, schema } from "@/admin/markdown-table";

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

export const pasteParser: DOMParser = new DOMParser(schema as Schema, [
  {
    tag: "table",
    node: "table",
    getContent(dom) {
      const { caption, rows } = dom as HTMLTableElement;
      const { table_row, table_header, table_cell } = schema.nodes;
      const source: Span<HTMLElement>[][] = Array.from(rows, (row) =>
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
          const heading = own ? cells[0]?.tagName === "TH" : index === 0;
          return table_row.create(
            null,
            cells.map((cell) =>
              (heading ? table_header : table_cell).create(
                cell && { align: alignment(cell.style.textAlign) },
                cell && inline(pasteParser.parse(cell).content),
              ),
            ),
          );
        }),
      );
    },
  },
  ...DOMParser.fromSchema(schema).rules,
]);
