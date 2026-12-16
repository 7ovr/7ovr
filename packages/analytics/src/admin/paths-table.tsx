"use client";
import { ArrowUpRightIcon, FileTextIcon } from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { ReportTable } from "@/admin/report-table";
import { ReportPanel } from "@/admin/report-panel";
import { useAdminUI } from "@7ovr/ui/provider";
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
  const title = t("Pages", "Strony");
  const rows = visiblePaths(data, view);
  const total = pageCount(data, view);
  function sortBy(column: SortColumn, descending: boolean) {
    onChange({ ...view, sort: column, direction: descending ? "desc" : "asc", page: 1 });
  }
  return (
    <ReportPanel
      id="analytics-paths"
      title={title}
      action={
        <span className="text-xs text-muted-foreground tabular-nums">
          {t("Pages with views", "Strony z wyświetleniami")} ·{" "}
          {formatNumber(data.paths.total, lang)}
        </span>
      }
    >
      <ReportTable
        label={title}
        field="path"
        title={t("Page", "Strona")}
        rows={rows}
        allRows={data.paths.complete ? data.paths.items : undefined}
        sort={view.sort}
        descending={view.direction === "desc"}
        disabled={busy}
        onSort={sortBy}
        render={({ path }) => (
          <Badge
            variant="secondary"
            className="h-auto min-h-6 max-w-full gap-1.5 whitespace-normal"
            render={<a href={path} target="_blank" rel="noopener noreferrer" />}
          >
            <span className="min-w-0 wrap-anywhere">{path}</span>
            <ArrowUpRightIcon aria-hidden="true" data-icon="inline-end" className="max-sm:hidden" />
          </Badge>
        )}
        empty={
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
        }
      />
      {data.paths.total > pageSizes[0] && (
        <div className="border-t p-3">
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
        </div>
      )}
    </ReportPanel>
  );
}
