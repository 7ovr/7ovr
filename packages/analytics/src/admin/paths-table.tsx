"use client";
import { FileTextIcon } from "lucide-react";
import { useAdminUI } from "@7ovr/ui/provider";
import {
  ListTable,
  ListTableRow,
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@7ovr/ui/table";
import { SortableTableHead, TableSort } from "@7ovr/ui/table-sort";
import { TablePagination } from "@7ovr/ui/pagination";
import { EmptyState, EmptyTableRow } from "@7ovr/ui/empty-state";
import { pageSizes, type Report, type SortColumn } from "@/contract";
import { pageCount, visiblePaths, type View } from "@/admin/client";
import { formatNumber, useCopy } from "@/admin/presentation";

export function PathsTable({
  data,
  view,
  busy,
  onChange,
}: {
  data: Report;
  view: View;
  busy: boolean;
  onChange: (next: View) => void;
}) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const labels: Record<SortColumn, string> = {
    path: t("Page", "Strona"),
    visitors: t("Unique visitors", "Unikalni odwiedzający"),
    views: t("Page views", "Wyświetlenia stron"),
  };
  const columns = (["path", "visitors", "views"] as const).map((key) => ({
    key,
    label: labels[key],
  }));
  const rows = visiblePaths(data, view);
  const total = pageCount(data, view);
  function sortBy(column: SortColumn, descending: boolean) {
    onChange({ ...view, sort: column, direction: descending ? "desc" : "asc", page: 1 });
  }
  return (
    <section aria-labelledby="analytics-paths" className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="analytics-paths" className="text-lg font-semibold">
          {t("Pages", "Strony")}
        </h2>
        <p className="text-sm text-muted-foreground tabular-nums">
          {t("Pages with views: ", "Strony z wyświetleniami: ") +
            formatNumber(data.paths.total, lang)}
        </p>
      </div>
      <TableSort
        columns={columns}
        column={view.sort}
        descending={view.direction === "desc"}
        disabled={busy}
        onChange={sortBy}
      />
      <ListTable aria-labelledby="analytics-paths">
        <TableHeader className="bg-muted text-[0.8rem] leading-5 [&_th]:font-semibold [&_tr]:border-foreground/25">
          <TableRow>
            {columns.map((column) => (
              <SortableTableHead
                key={column.key}
                label={column.label}
                align={column.key === "path" ? "left" : "right"}
                disabled={busy}
                direction={view.sort === column.key && view.direction}
                onClick={() =>
                  sortBy(
                    column.key,
                    view.sort === column.key ? view.direction === "asc" : column.key !== "path",
                  )
                }
              />
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length ? (
            rows.map((row) => (
              <ListTableRow key={row.path}>
                <TableCell mobileLabel={labels.path} className="max-w-0 w-full whitespace-normal">
                  <a
                    href={row.path}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium break-all underline-offset-4 hover:underline"
                  >
                    {row.path}
                  </a>
                </TableCell>
                <TableCell mobileLabel={labels.visitors} className="text-right tabular-nums">
                  {formatNumber(row.visitors, lang)}
                </TableCell>
                <TableCell mobileLabel={labels.views} className="text-right tabular-nums">
                  {formatNumber(row.views, lang)}
                </TableCell>
              </ListTableRow>
            ))
          ) : (
            <EmptyTableRow columns={3}>
              <EmptyState
                compact
                icon={FileTextIcon}
                title={t("No page views in this range", "Brak wyświetleń w tym okresie")}
                description={t(
                  "Views appear here after visitors accept analytics on public pages.",
                  "Wyświetlenia pojawią się tutaj, gdy odwiedzający zaakceptują statystyki na stronach publicznych.",
                )}
              />
            </EmptyTableRow>
          )}
        </TableBody>
      </ListTable>
      {data.paths.total > pageSizes[0] && (
        <TablePagination
          sizes={pageSizes}
          size={view.pageSize}
          page={Math.min(view.page, total)}
          total={total}
          disabled={busy}
          canNext={view.page < total}
          onSize={(pageSize) => onChange({ ...view, pageSize, page: 1 })}
          onPrevious={() => onChange({ ...view, page: Math.max(1, view.page - 1) })}
          onNext={() => onChange({ ...view, page: view.page + 1 })}
        />
      )}
    </section>
  );
}
