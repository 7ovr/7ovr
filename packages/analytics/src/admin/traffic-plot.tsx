"use client";
import { useId, useState, type KeyboardEvent } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { useAdminUI } from "@7ovr/ui/provider";
import type { TrafficDay } from "@/admin/chart";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/admin/chart-container";
import { formatDay, formatNumber, useCopy } from "@/admin/presentation";

export default function TrafficPlot({ days, config }: { days: TrafficDay[]; config: ChartConfig }) {
  const { lang } = useAdminUI();
  const t = useCopy();
  const id = useId().replace(/:/g, "");
  const last = days.length - 1;
  const [selected, setSelected] = useState<number>();
  const point = selected === undefined ? undefined : days[selected];
  const single = days.length === 1;
  const withYear = days[0]?.day.slice(0, 4) !== days[last]?.day.slice(0, 4);
  function step(event: KeyboardEvent<HTMLDivElement>) {
    const current = selected ?? last;
    switch (event.key) {
      case "Home":
        setSelected(0);
        break;
      case "End":
        setSelected(last);
        break;
      case "ArrowLeft":
        setSelected(Math.max(0, current - 1));
        break;
      case "ArrowRight":
        setSelected(Math.min(last, current + 1));
        break;
      case "Escape":
        setSelected(undefined);
        break;
      default:
        return;
    }
    event.preventDefault();
  }
  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={t(
        "Daily chart. Use the arrow keys to read each day.",
        "Wykres dzienny. Użyj strzałek, aby odczytać każdy dzień.",
      )}
      className="relative min-w-0 focus-visible:outline-2 focus-visible:outline-ring"
      onKeyDown={step}
      onBlur={() => setSelected(undefined)}
      onPointerMove={() => {
        if (point) setSelected(undefined);
      }}
    >
      <ChartContainer
        config={config}
        readout={
          <div
            aria-live="polite"
            className={
              "pointer-events-none absolute top-3 " +
              ((selected ?? 0) > last / 2 ? "left-10" : "right-2")
            }
          >
            {point && <ChartTooltipContent point={point} />}
          </div>
        }
      >
        <AreaChart
          data={days}
          accessibilityLayer={false}
          margin={{ top: 12, right: withYear ? 44 : 26, left: 4, bottom: 0 }}
        >
          <defs>
            {(["views", "visitors"] as const).map((key) => (
              <linearGradient key={key} id={id + key} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={config[key].color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={config[key].color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
          <YAxis
            axisLine={false}
            tickLine={false}
            width="auto"
            allowDecimals={false}
            tickMargin={8}
            domain={[0, (max: number) => Math.max(4, max)]}
            tickFormatter={(value: number) => formatNumber(value, lang)}
          />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            minTickGap={26}
            tickMargin={8}
            tickFormatter={(day: string) => formatDay(day, lang, withYear)}
          />
          <ChartTooltip
            isAnimationActive={false}
            cursor={!point}
            content={({ active, activeIndex }) => {
              const day = days[Number(activeIndex)];
              return active && day && !point ? <ChartTooltipContent point={day} /> : null;
            }}
          />
          {(["views", "visitors"] as const).map((key) => (
            <Area
              key={key}
              name={config[key].label}
              dataKey={key}
              type="monotone"
              isAnimationActive={false}
              dot={single ? { r: 4, fill: config[key].color } : false}
              fill={"url(#" + id + key + ")"}
              fillOpacity={1}
              stroke={config[key].color}
              strokeWidth={2}
            />
          ))}
          {single &&
            days[0] &&
            (["views", "visitors"] as const).map((key) => (
              <ReferenceLine
                key={key}
                y={days[0]![key]}
                stroke={config[key].color}
                strokeWidth={2}
              />
            ))}
          {days.map(
            ({ day, gap }) =>
              gap && (
                <ReferenceLine
                  key={day}
                  x={day}
                  stroke="var(--ovr-warning)"
                  strokeWidth={2}
                  strokeDasharray="4 3"
                  className="ovr-gap"
                />
              ),
          )}
          {point && !point.gap && <ReferenceLine x={point.day} stroke="var(--muted-foreground)" />}
        </AreaChart>
      </ChartContainer>
    </div>
  );
}
