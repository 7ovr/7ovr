"use client";

// Adapted from the shadcn/ui Base Nova chart. Colors come from the scoped
// admin stylesheet so there is no per-chart style tag or global dark selector.
import * as React from "react";
import * as RechartsPrimitive from "recharts";
import { useAdminUI } from "@7ovr/ui/provider";
import type { TrafficDay } from "@/admin/chart";
import { formatDay, formatNumber } from "@/admin/presentation";

const INITIAL_DIMENSION = { width: 320, height: 200 } as const;
export type ChartConfig = Record<"visitors" | "views", { label: string; color: string }>;

type ChartContextProps = {
  config: ChartConfig;
};

const ChartContext = React.createContext<ChartContextProps | null>(null);

function useChart() {
  const context = React.useContext(ChartContext);

  if (!context) {
    throw new Error("useChart must be used within a <ChartContainer />");
  }

  return context;
}

export function ChartContainer({
  readout,
  id,
  children,
  config,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig;
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
  readout: React.ReactNode;
  initialDimension?: {
    width: number;
    height: number;
  };
}) {
  const uniqueId = React.useId();
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`;

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className="flex h-56 min-w-0 justify-center text-xs md:h-64 [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-tooltip-cursor]:stroke-border"
        {...props}
      >
        <RechartsPrimitive.ResponsiveContainer initialDimension={initialDimension}>
          {children}
        </RechartsPrimitive.ResponsiveContainer>
        {readout}
      </div>
    </ChartContext.Provider>
  );
}

export const ChartTooltip = RechartsPrimitive.Tooltip;

export function ChartTooltipContent({ point }: { point: TrafficDay }) {
  const { config } = useChart();
  const { lang } = useAdminUI();
  return (
    <div className="pointer-events-none grid gap-1.5 border bg-popover px-3 py-2 text-xs text-popover-foreground">
      <time className="font-medium" dateTime={point.day}>
        {formatDay(point.day, lang, true)}
      </time>
      {point.gap && <p className="max-w-44 whitespace-normal text-warning">{point.gap}</p>}
      {(["visitors", "views"] as const).map((key) => (
        <p className="flex items-center justify-between gap-3" key={key}>
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: config[key].color }}
            />
            {config[key].label}
          </span>{" "}
          <strong className="tabular-nums">{formatNumber(point[key], lang)}</strong>
        </p>
      ))}
    </div>
  );
}
