"use client";
import type { ReactNode } from "react";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@7ovr/ui/table";
import { SortableTableHead } from "@7ovr/ui/table-sort";
import { useAdminUI } from "@7ovr/ui/provider";
import type { Report } from "@/contract";
import { formatNumber, useCopy } from "@/admin/presentation";

type Counts = Report["totals"];
type Metric = "visitors" | "views";

export function ReportTable<K extends "day" | "path", R extends Counts & Record<K, string>>({
  label,
  field,
  title,
  rows,
  allRows,
  sort,
  descending,
  disabled,
  onSort,
  render,
  prior,
}: {
  label: string;
  field: K;
  title: string;
  rows: R[];
  allRows?: R[] | undefined;
  sort: K | Metric;
  descending: boolean;
  disabled?: boolean;
  onSort: (key: K | Metric, descending: boolean) => void;
  prior?: ((row: R) => Counts | undefined) | undefined;
  render: (row: R) => ReactNode;
}) {
  const { lang } = useAdminUI();
  const t = useCopy();
  const metrics = ["visitors", "views"] as const;
  const columns = [
    [field, title],
    ["visitors", t("Unique visitors", "Unikalni odwiedzający")],
    ["views", t("Page views", "Wyświetlenia stron")],
  ] as const;
  // Keep the scale stable across pages. Server-paged reports don't include global maxima.
  const max = { visitors: 0, views: 0 };
  if (allRows) {
    for (const row of allRows) {
      for (const key of metrics) max[key] = Math.max(max[key], row[key]);
    }
  }
  return (
    <Table aria-label={label} className="ovr-report-table table-fixed tabular-nums max-sm:text-xs">
      <colgroup>
        <col className="w-1/3 sm:w-[44%]" />
        <col />
        <col />
      </colgroup>
      <TableHeader className="bg-muted text-[0.8rem] leading-5 [&_tr]:border-foreground/25 [&_th]:px-1 sm:[&_th]:px-4">
        <TableRow>
          {columns.map(([key, name]) => (
            <SortableTableHead
              key={key}
              label={name}
              align={key === field ? "left" : "right"}
              direction={sort === key && (descending ? "desc" : "asc")}
              disabled={disabled ?? false}
              onClick={() => onSort(key, sort === key ? !descending : key !== "path")}
            />
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row[field]}>
            <TableCell className="h-11 px-1.5 font-medium whitespace-normal sm:px-4">
              {render(row)}
            </TableCell>
            {metrics.map((key) => (
              <TableCell key={key} className="px-1.5 text-right whitespace-normal sm:px-4">
                <div className="flex items-center justify-end gap-3">
                  {max[key] > 0 && (
                    <span
                      aria-hidden="true"
                      className="hidden h-1 min-w-0 grow bg-border md:block md:max-w-22"
                    >
                      <span
                        className={
                          key === "visitors"
                            ? "block h-full bg-(--color-visitors)"
                            : "block h-full bg-(--color-views)"
                        }
                        style={{ width: `${(100 * row[key]) / max[key]}%` }}
                      />
                    </span>
                  )}
                  <span className="min-w-[5ch] font-medium wrap-anywhere">
                    {formatNumber(row[key], lang)}
                  </span>
                </div>
                {prior?.(row) && (
                  <span className="block text-xs text-muted-foreground wrap-anywhere">
                    {t("Previously", "Poprzednio")} {formatNumber(prior(row)![key], lang)}
                  </span>
                )}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
