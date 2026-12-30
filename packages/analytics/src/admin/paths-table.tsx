"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@7ovr/ui/button";
import { EmptyState } from "@7ovr/ui/empty-state";
import { SearchInput } from "@7ovr/ui/search-input";
import { ArrowUpRightIcon, FileTextIcon, SearchIcon } from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { ReportTable } from "@/admin/report-table";
import { ReportPanel } from "@/admin/report-panel";
import { useAdminUI } from "@7ovr/ui/provider";
import { TablePagination } from "@7ovr/ui/pagination";
import { pageSizes, type Report, type SortColumn } from "@/contract";
import { pageCount, visiblePaths, type View } from "@/admin/client";
import { formatNumber, periodLabel, useCopy } from "@/admin/presentation";

export function PathsTable({
  data,
  view,
  busy,
  onChange,
  pageLabels,
  editPageHref,
  onExport,
}: {
  pageLabels?: Readonly<Record<string, string>> | undefined;
  editPageHref?: ((path: string) => string | undefined) | undefined;
  onExport: () => void;
  data: Report;
  view: View;
  busy: boolean;
  onChange: (next: View) => void;
}) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const [query, setQuery] = useState(view.filter ?? "");
  const submitted = useRef<string>(undefined);
  useEffect(() => {
    const filter = view.filter ?? "";
    if (submitted.current !== filter) setQuery(filter);
  }, [view.filter]);
  useEffect(() => {
    if (!busy) submitted.current = undefined;
  }, [busy]);
  const prior = data.comparison?.status === "available" ? data.comparison : undefined;
  const incomplete = !!(
    data.gaps.length ||
    prior?.gaps.length ||
    data.range.to === data.today ||
    data.range.clamped
  );
  const title = t("Pages", "Strony");
  const rows = visiblePaths(data, view);
  const total = pageCount(data, view);
  function sortBy(column: SortColumn, descending: boolean) {
    onChange({ ...view, sort: column, direction: descending ? "desc" : "asc", page: 1 });
  }
  function clearFilter() {
    setQuery("");
    submitted.current = "";
    onChange({ ...view, filter: undefined, page: 1 });
  }
  return (
    <ReportPanel
      id="analytics-paths"
      title={title}
      action={
        <span className="text-xs text-muted-foreground tabular-nums">
          {view.comparePages ? title : t("Pages with views", "Strony z wyświetleniami")} ·{" "}
          {formatNumber(data.paths.total, lang)}
        </span>
      }
    >
      <form
        className="flex flex-wrap items-center gap-2 border-b p-3 [&>button]:bg-clip-border max-lg:[&>*]:h-12 pointer-coarse:[&>*]:h-12"
        onSubmit={(event) => {
          event.preventDefault();
          submitted.current = query.trim();
          onChange({ ...view, filter: query.trim() || undefined, page: 1 });
        }}
      >
        <SearchInput
          className="min-w-0 flex-1 basis-44 max-lg:basis-full"
          maxLength={512}
          label={t("Search paths", "Szukaj ścieżek")}
          value={query}
          onChange={setQuery}
        />
        <Button type="submit" disabled={busy} variant="secondary">
          {t("Search", "Szukaj")}
        </Button>
        {view.filter && (
          <Button type="button" disabled={busy} variant="ghost" onClick={clearFilter}>
            {t("Clear", "Wyczyść")}
          </Button>
        )}
        {(prior || view.comparePages) && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            aria-pressed={!!view.comparePages}
            onClick={() => onChange({ ...view, comparePages: !view.comparePages, page: 1 })}
          >
            {t("Compare pages", "Porównaj strony")}
          </Button>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={busy || query.trim() !== (view.filter ?? "")}
          onClick={onExport}
        >
          {t("Export CSV", "Eksport CSV")}
        </Button>
      </form>
      {view.comparePages && prior && (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {t("Previously", "Poprzednio")} · {periodLabel(prior, lang)}
          {incomplete && " · " + t("Incomplete data", "Niepełne dane")}
        </p>
      )}
      {view.filter && (
        <p className="px-3 py-2 text-xs text-muted-foreground wrap-anywhere">
          {t("Page filter", "Filtr stron")} · {view.filter}
        </p>
      )}
      {rows.length ? (
        <ReportTable
          prior={view.comparePages && prior ? (row) => row.previous : undefined}
          label={title}
          field="path"
          title={t("Page", "Strona")}
          rows={rows}
          allRows={data.paths.complete ? data.paths.items : undefined}
          sort={view.sort}
          descending={view.direction === "desc"}
          disabled={busy}
          onSort={sortBy}
          render={({ path }) => {
            const edit = editPageHref?.(path);
            const title =
              pageLabels && Object.hasOwn(pageLabels, path) ? pageLabels[path] : undefined;
            return (
              <div className="grid min-w-0 justify-items-start gap-1">
                {title && <span className="wrap-anywhere">{title}</span>}
                <Badge
                  variant="secondary"
                  className="h-auto min-h-6 max-w-full gap-1.5 whitespace-normal pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                  render={<a href={path} target="_blank" rel="noopener noreferrer" />}
                >
                  <span className="min-w-0 wrap-anywhere">{path}</span>
                  <ArrowUpRightIcon
                    aria-hidden="true"
                    data-icon="inline-end"
                    className="max-sm:hidden"
                  />
                </Badge>
                {edit && /^\/(?![/\\])[^\s\\]*$/.test(edit) && (
                  <a
                    className="inline-flex min-h-8 items-center text-xs underline pointer-coarse:min-h-11"
                    href={edit}
                  >
                    {t("Edit in CMS", "Edytuj w CMS")}
                  </a>
                )}
              </div>
            );
          }}
        />
      ) : view.filter ? (
        <EmptyState
          compact
          icon={SearchIcon}
          title={t("No matching pages", "Brak pasujących stron")}
          description={t(
            "Try part of a different path or clear the filter.",
            "Wpisz fragment innej ścieżki lub wyczyść filtr.",
          )}
        >
          <Button type="button" variant="secondary" disabled={busy} onClick={clearFilter}>
            {t("Clear filter", "Wyczyść filtr")}
          </Button>
        </EmptyState>
      ) : (
        <EmptyState
          compact
          icon={FileTextIcon}
          title={t("No pages viewed in this range", "Brak wyświetlonych stron w tym okresie")}
          description={t(
            "Choose another date range to see viewed pages.",
            "Wybierz inny okres, aby zobaczyć wyświetlane strony.",
          )}
        />
      )}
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
