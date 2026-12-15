"use client";
import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useAdminUI } from "@7ovr/ui/provider";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@7ovr/ui/table";
import type { Report } from "@/contract";
import { useCopy, formatDay, formatNumber } from "@/admin/presentation";

const width = 1000;
const height = 300;
const series = {
  visitors: { color: "light-dark(#257de0, #338ced)", dash: undefined },
  views: { color: "light-dark(#f47230, #e76624)", dash: "6 5" },
} as const;

export function niceMaximum(value: number) {
  if (value <= 4) return 4;
  const rough = value / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * magnitude).find((n) => n >= rough) ?? rough;
  return step * 4;
}

export function linePath(values: readonly number[], maximum: number) {
  const points = values.length === 1 ? [values[0]!, values[0]!] : values;
  const step = points.length > 1 ? width / (points.length - 1) : 0;
  return points
    .map((value, index) => {
      const y = height - (value / maximum) * height;
      return (index ? "L" : "M") + (index * step).toFixed(2) + " " + y.toFixed(2);
    })
    .join("");
}

export function TrafficChart({ days }: { days: Report["days"] }) {
  const t = useCopy();
  const { lang } = useAdminUI();
  const id = useId();
  const [active, setActive] = useState<number>();
  const maximum = niceMaximum(Math.max(0, ...days.map((day) => day.views)));
  const ticks = [4, 3, 2, 1, 0].map((n) => (maximum / 4) * n);
  const labels = {
    visitors: t("Unique visitors", "Unikalni odwiedzający"),
    views: t("Page views", "Wyświetlenia stron"),
  };
  const last = days.length - 1;
  const position = (index: number) => (days.length > 1 ? (index / last) * 100 : 50);
  const axis = [...new Set([0, Math.floor(last / 2), last])].filter((index) => index >= 0);
  const single = days.length === 1;
  const point = active === undefined ? (single ? days[0] : undefined) : days[active];
  const withYear = days.length > 0 && days[0]!.day.slice(0, 4) !== days[last]!.day.slice(0, 4);
  function select(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - bounds.left) / (bounds.width || 1)));
    setActive(Math.round(ratio * last));
  }
  function step(event: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -Infinity,
      End: Infinity,
    };
    const move = moves[event.key];
    if (move === undefined) {
      if (event.key === "Escape") setActive(undefined);
      return;
    }
    event.preventDefault();
    setActive((current) =>
      Math.min(last, Math.max(0, current === undefined ? last : current + move)),
    );
  }
  return (
    <figure className="flex min-w-0 flex-col gap-3" aria-labelledby={id + "caption"}>
      <figcaption id={id + "caption"} className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-medium">{t("Daily traffic", "Ruch dzienny")}</span>
        {(["visitors", "views"] as const).map((key) => (
          <span key={key} className="flex items-center gap-1.5 text-muted-foreground">
            <svg width="20" height="8" aria-hidden="true" className="shrink-0">
              <line
                x1="0"
                x2="20"
                y1="4"
                y2="4"
                stroke={series[key].color}
                strokeWidth="2"
                strokeDasharray={series[key].dash}
              />
            </svg>
            {labels[key]}
          </span>
        ))}
      </figcaption>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <div
          aria-hidden="true"
          className="flex h-56 flex-col justify-between text-right text-xs text-muted-foreground tabular-nums md:h-64"
        >
          {ticks.map((tick) => (
            <span key={tick} className="leading-none">
              {formatNumber(tick, lang)}
            </span>
          ))}
        </div>
        <div
          role="group"
          tabIndex={0}
          aria-label={t(
            "Daily chart. Use the arrow keys to read each day.",
            "Wykres dzienny. Użyj strzałek, aby odczytać każdy dzień.",
          )}
          aria-describedby={id + "readout"}
          className="relative h-56 touch-pan-y border-b border-l border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:h-64"
          onPointerMove={select}
          onPointerDown={select}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") setActive(undefined);
          }}
          onKeyDown={step}
          onBlur={() => setActive(undefined)}
        >
          <svg
            className="absolute inset-0 size-full overflow-visible"
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {ticks.slice(0, -1).map((tick) => (
              <line
                key={tick}
                x1="0"
                x2={width}
                y1={height - (tick / maximum) * height}
                y2={height - (tick / maximum) * height}
                stroke="currentColor"
                className="text-foreground/10"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {(["views", "visitors"] as const).map((key) => (
              <path
                key={key}
                d={linePath(
                  days.map((day) => day[key]),
                  maximum,
                )}
                fill="none"
                stroke={series[key].color}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={series[key].dash}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {point && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-px bg-foreground/40"
              style={{ left: position(active ?? 0) + "%" }}
            >
              {(["views", "visitors"] as const).map((key) => (
                <span
                  key={key}
                  className="absolute -left-1 size-2 rounded-full ring-2 ring-background"
                  style={{
                    background: series[key].color,
                    top: `calc(${100 - (point[key] / maximum) * 100}% - 0.25rem)`,
                  }}
                />
              ))}
            </div>
          )}
          <div
            id={id + "readout"}
            aria-live="polite"
            className={
              point
                ? "pointer-events-none absolute top-2 z-10 min-w-40 border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md"
                : "sr-only"
            }
            style={
              point
                ? position(active ?? 0) > 55
                  ? { right: `calc(${100 - position(active ?? 0)}% + 0.75rem)` }
                  : { left: `calc(${position(active ?? 0)}% + 0.75rem)` }
                : undefined
            }
          >
            {point && (
              <>
                <p className="mb-1 font-medium">{formatDay(point.day, lang, true)}</p>
                {(["visitors", "views"] as const).map((key) => (
                  <p key={key} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className="size-2 rounded-full"
                        style={{ background: series[key].color }}
                      />
                      {labels[key]}
                    </span>
                    <strong className="font-semibold tabular-nums">
                      {formatNumber(point[key], lang)}
                    </strong>
                  </p>
                ))}
              </>
            )}
          </div>
        </div>
        <div />
        <div aria-hidden="true" className="relative mt-1.5 h-4 text-xs text-muted-foreground">
          {axis.map((index) => (
            <span
              key={index}
              className="absolute whitespace-nowrap"
              style={{
                left: position(index) + "%",
                transform:
                  days.length > 1 && index === 0
                    ? "none"
                    : days.length > 1 && index === last
                      ? "translateX(-100%)"
                      : "translateX(-50%)",
              }}
            >
              {formatDay(days[index]!.day, lang, withYear)}
            </span>
          ))}
        </div>
      </div>
      <details className="group text-sm">
        <summary className="w-fit cursor-pointer py-2 font-medium underline-offset-4 hover:underline">
          {t("Show chart data as a table", "Pokaż dane wykresu w tabeli")}
        </summary>
        <div className="max-h-80 overflow-y-auto border">
          <Table>
            <TableHeader className="sticky top-0 bg-muted">
              <TableRow>
                <TableHead scope="col">{t("Day", "Dzień")}</TableHead>
                <TableHead scope="col" className="text-right">
                  {labels.visitors}
                </TableHead>
                <TableHead scope="col" className="text-right">
                  {labels.views}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {days.map((day) => (
                <TableRow key={day.day}>
                  <TableCell>
                    <time dateTime={day.day}>{formatDay(day.day, lang, true)}</time>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(day.visitors, lang)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(day.views, lang)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </details>
    </figure>
  );
}
