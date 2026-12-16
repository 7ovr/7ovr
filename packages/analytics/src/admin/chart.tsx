"use client";
import { lazy, Suspense, useState } from "react";
import { ChartAreaIcon, ChevronLeftIcon, ChevronRightIcon, TableIcon } from "lucide-react";
import { Button } from "@7ovr/ui/button";
import { useAdminUI } from "@7ovr/ui/provider";
import { ReportTable } from "@/admin/report-table";
import type { Report } from "@/contract";
import { useCopy, formatDay, formatNumber } from "@/admin/presentation";
import { ReportPanel } from "@/admin/report-panel";
import type { ChartConfig } from "@/admin/chart-container";

const TrafficPlot = lazy(() => import("@/admin/traffic-plot"));

export function TrafficChart({ days, totals }: Pick<Report, "days" | "totals">) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const [table, setTable] = useState(false);
  const config = {
    visitors: {
      label: t("Unique visitors", "Unikalni odwiedzający"),
      color: "var(--color-visitors)",
    },
    views: { label: t("Page views", "Wyświetlenia stron"), color: "var(--color-views)" },
  } satisfies ChartConfig;
  return (
    <ReportPanel
      id="analytics-traffic"
      title={t("Traffic", "Ruch")}
      action={
        <Button
          size="sm"
          variant="secondary"
          aria-controls="traffic-detail"
          onClick={() => setTable(!table)}
        >
          {table ? (
            <ChartAreaIcon data-icon="inline-start" />
          ) : (
            <TableIcon data-icon="inline-start" />
          )}
          {table ? t("Chart", "Wykres") : t("Table", "Tabela")}
        </Button>
      }
    >
      <div data-slot="traffic">
        <dl className="grid grid-cols-2 divide-x border-b">
          {(["visitors", "views"] as const).map((key) => (
            <div className="min-w-0 p-3 sm:px-5 sm:py-4" key={key}>
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground sm:text-sm">
                <span
                  aria-hidden="true"
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: config[key].color }}
                />
                {config[key].label}
              </dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums sm:text-3xl">
                {formatNumber(totals[key], lang)}
              </dd>
            </div>
          ))}
        </dl>
        <div id="traffic-detail" className="min-w-0">
          {table ? (
            <DailyTable days={days} />
          ) : (
            <div className="py-3 pr-1 pl-2 sm:p-4">
              <Suspense
                fallback={
                  <div
                    role="status"
                    className="flex h-56 items-center justify-center text-sm text-muted-foreground md:h-64"
                  >
                    {t("Loading chart…", "Ładowanie wykresu…")}
                  </div>
                }
              >
                <TrafficPlot days={days} config={config} />
              </Suspense>
            </div>
          )}
        </div>
      </div>
    </ReportPanel>
  );
}

const daysPerPage = 5;

export function DailyTable({ days }: Pick<Report, "days">) {
  const { lang } = useAdminUI();
  const t = useCopy();
  const [sort, setSort] = useState<"day" | "visitors" | "views">("day");
  const [descending, setDescending] = useState(true);
  const [page, setPage] = useState(0);
  const weekday = new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" });
  const start = page * daysPerPage;
  const pages = Math.ceil(days.length / daysPerPage);
  const rows = [...days]
    .sort((a, b) => {
      const byDate = a.day.localeCompare(b.day);
      const order = sort === "day" ? byDate : a[sort] - b[sort];
      return (descending ? -order : order) || -byDate;
    })
    .slice(start, start + daysPerPage);
  return (
    <>
      <ReportTable
        label={t("Daily traffic", "Ruch dzienny")}
        field="day"
        title={t("Date", "Data")}
        rows={rows}
        allRows={days}
        sort={sort}
        descending={descending}
        onSort={(key, desc) => {
          setSort(key);
          setDescending(desc);
          setPage(0);
        }}
        render={({ day }) => (
          <time dateTime={day} className="flex flex-wrap items-baseline gap-x-2">
            {formatDay(day, lang, true)}
            <span className="text-xs font-normal text-muted-foreground">
              {weekday.format(new Date(day + "T00:00:00Z"))}
            </span>
          </time>
        )}
      />
      {pages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-1 border-t px-3 py-1 text-xs text-muted-foreground tabular-nums">
          <span aria-live="polite">
            {start + 1}–{start + rows.length} {t("of", "z")} {days.length} {t("days", "dni")}
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t("Previous page of days", "Poprzednia strona dni")}
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeftIcon />
            </Button>
            {page + 1} / {pages}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t("Next page of days", "Następna strona dni")}
              disabled={page === pages - 1}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
