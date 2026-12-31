"use client";
import { lazy, Suspense, useState } from "react";
import { ChartAreaIcon, ChevronLeftIcon, ChevronRightIcon, TableIcon } from "lucide-react";
import { Button } from "@7ovr/ui/button";
import { EmptyState } from "@7ovr/ui/empty-state";
import { useAdminUI } from "@7ovr/ui/provider";
import { ReportTable } from "@/admin/report-table";
import type { Report } from "@/contract";
import { useCopy, formatDay, formatNumber, formatChange, periodLabel } from "@/admin/presentation";
import { ReportPanel } from "@/admin/report-panel";
import type { ChartConfig } from "@/admin/chart-container";

const TrafficPlot = lazy(() => import("@/admin/traffic-plot"));

export type TrafficDay = Report["days"][number] & { gap?: string };

export function trafficDays(
  days: Report["days"],
  gaps: Report["gaps"],
  t: ReturnType<typeof useCopy>,
): TrafficDay[] {
  if (!gaps.length) return days;
  const labels = {
    storage: t("storage limit", "limit miejsca"),
    unavailable: t("database unavailable", "niedostępna baza danych"),
    overloaded: t("overload", "przeciążenie"),
  };
  const reasons = new Map<string, string[]>();
  for (const { day, reason } of gaps) {
    const list = reasons.get(day) ?? [];
    list.push(labels[reason]);
    reasons.set(day, list);
  }
  return days.map((point) => {
    const causes = reasons.get(point.day);
    return causes
      ? { ...point, gap: t("Incomplete", "Niepełne dane") + " · " + causes.join(", ") }
      : point;
  });
}

export function TrafficChart({
  days: counts,
  totals,
  gaps,
  comparison,
  range,
  today,
}: Pick<Report, "days" | "totals" | "gaps" | "comparison" | "range" | "today">) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const days = trafficDays(counts, gaps, t);
  const previous = comparison?.status === "available" ? comparison : undefined;
  const reason = !previous
    ? null
    : gaps.length || previous.gaps.length
      ? t(
          "Change hidden because some days have incomplete data.",
          "Nie pokazujemy zmiany, bo dane z części dni są niepełne.",
        )
      : range.clamped
        ? t(
            "Change hidden because the selected range was shortened.",
            "Nie pokazujemy zmiany, bo wybrany okres został skrócony.",
          )
        : range.to >= today
          ? t(
              "Change is hidden while today is in progress.",
              "Nie pokazujemy zmiany, bo dzisiejszy dzień jeszcze trwa.",
            )
          : null;
  const zeroBaseline =
    previous && !reason && (previous.totals.visitors === 0 || previous.totals.views === 0);
  const hasDetail = totals.views > 0 || gaps.length > 0;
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
        hasDetail && (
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
        )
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
              <dd className="mt-1 text-xl font-semibold tabular-nums wrap-anywhere sm:text-3xl">
                {formatNumber(totals[key], lang)}
              </dd>
              {previous && (
                <dd className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs tabular-nums wrap-anywhere sm:text-sm">
                  {!reason && (
                    <span className="font-medium" data-slot="metric-change">
                      {formatChange(totals[key], previous.totals[key], lang)}
                    </span>
                  )}
                  <span className="text-muted-foreground">
                    {t("Previously", "Poprzednio")} {formatNumber(previous.totals[key], lang)}
                  </span>
                </dd>
              )}
            </div>
          ))}
        </dl>
        {previous && (
          <p className="border-b px-3 py-2 text-xs text-muted-foreground sm:px-5">
            {t("Previous period", "Poprzedni okres")} · {periodLabel(previous, lang)}
            {reason && <span className="mt-1 block">{reason}</span>}
            {zeroBaseline && (
              <span className="mt-1 block">
                {t(
                  "No percentage is shown for a previous count of zero.",
                  "Nie można obliczyć zmiany procentowej, gdy poprzedni wynik wynosił zero.",
                )}
              </span>
            )}
          </p>
        )}
        {hasDetail ? (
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
                      {t("Loading chart…", "Wczytywanie wykresu…")}
                    </div>
                  }
                >
                  <TrafficPlot days={days} config={config} />
                </Suspense>
              </div>
            )}
          </div>
        ) : (
          <NoTraffic />
        )}
      </div>
    </ReportPanel>
  );
}

export function NoTraffic() {
  const t = useCopy();
  return (
    <EmptyState
      compact
      icon={ChartAreaIcon}
      title={t(
        "No page views recorded in this range",
        "Brak zarejestrowanych wyświetleń w tym okresie",
      )}
      description={t(
        "Try another date range. Only visits with analytics consent are counted.",
        "Wybierz inny okres. Liczymy tylko wizyty osób, które wyraziły zgodę na statystyki.",
      )}
    />
  );
}

const daysPerPage = 5;

export function DailyTable({ days }: { days: TrafficDay[] }) {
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
        render={({ day, gap }) => (
          <time dateTime={day} className="flex flex-wrap items-baseline gap-x-2">
            {formatDay(day, lang, true)}
            <span className="text-xs font-normal text-muted-foreground">
              {weekday.format(new Date(day + "T00:00:00Z"))}
            </span>
            {gap && <span className="basis-full text-xs text-warning wrap-anywhere">{gap}</span>}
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
