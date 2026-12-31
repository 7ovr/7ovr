"use client";
import { useState } from "react";
import { CalendarRangeIcon, RefreshCwIcon } from "lucide-react";
import { Spinner } from "@7ovr/ui/spinner";
import { Button } from "@7ovr/ui/button";
import { Input } from "@7ovr/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
import { presetRange, rangePresets, type RangePreset } from "@/day";
import { validCustomRange, type View } from "@/admin/client";
import type { Report } from "@/contract";
import { formatDay, useCopy } from "@/admin/presentation";

export function RangeFilter({
  view,
  data,
  busy,
  onChange,
  onRefresh,
}: {
  view: View;
  data: Report;
  busy: boolean;
  onChange: (next: View) => void;
  onRefresh: () => void;
}) {
  const t = useCopy();
  const [custom, setCustom] = useState(view.range === "custom");
  const [from, setFrom] = useState(data.range.from);
  const [to, setTo] = useState(data.range.to);
  const presets: Record<RangePreset, string> = {
    today: t("Today", "Dzisiaj"),
    yesterday: t("Yesterday", "Wczoraj"),
    "7d": t("Last 7 days", "Ostatnie 7 dni"),
    "30d": t("Last 30 days", "Ostatnie 30 dni"),
    "90d": t("Last 90 days", "Ostatnie 90 dni"),
    "365d": t("Last 365 days", "Ostatnie 365 dni"),
  };
  const items = [
    ...rangePresets
      .filter((preset) => presetRange(preset, data.today).to >= data.retainedFrom)
      .map((preset) => ({ value: preset, label: presets[preset] })),
    { value: "custom", label: t("Custom range", "Własny zakres") },
  ];
  const valid = validCustomRange(from, to, { min: data.retainedFrom, max: data.today });
  const label = t("Date range", "Zakres dat");
  const refresh = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="max-lg:size-11"
      aria-label={t("Refresh", "Odśwież")}
      title={t("Refresh", "Odśwież")}
      disabled={busy}
      onClick={onRefresh}
    >
      {busy ? <Spinner /> : <RefreshCwIcon aria-hidden="true" />}
    </Button>
  );
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-2 max-sm:w-full">
      <Select
        items={items}
        value={custom ? "custom" : view.range}
        disabled={busy}
        onValueChange={(value) => {
          if (value === "custom") {
            setFrom(data.range.from);
            setTo(data.range.to);
            setCustom(true);
            return;
          }
          const preset = rangePresets.find((item) => item === value);
          if (preset) {
            setCustom(false);
            onChange({ ...view, range: preset, from: "", to: "", page: 1 });
          }
        }}
      >
        <SelectTrigger
          aria-label={label}
          className={custom ? "min-w-44 max-sm:w-full" : "min-w-44 max-sm:flex-1"}
        >
          <CalendarRangeIcon aria-hidden="true" className="text-muted-foreground" />
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {custom && (
        <form
          className="flex min-w-0 flex-wrap items-center gap-2 max-sm:contents"
          aria-label={t("Custom range", "Własny zakres")}
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) onChange({ ...view, range: "custom", from, to, page: 1 });
          }}
        >
          <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground max-sm:flex-[1_1_calc(50%-0.3rem)] max-sm:flex-col max-sm:items-stretch max-sm:gap-1 max-sm:text-xs">
            {t("From", "Od")}
            <Input
              type="date"
              className="max-lg:min-h-11"
              value={from}
              min={data.retainedFrom}
              max={to || data.today}
              required
              aria-invalid={Boolean(from && to && !valid) || undefined}
              aria-describedby={from && to && !valid ? "ovr-range-error" : undefined}
              disabled={busy}
              onChange={(event) => setFrom(event.currentTarget.value)}
            />
          </label>
          <label className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground max-sm:flex-[1_1_calc(50%-0.3rem)] max-sm:flex-col max-sm:items-stretch max-sm:gap-1 max-sm:text-xs">
            {t("To", "Do")}
            <Input
              type="date"
              className="max-lg:min-h-11"
              value={to}
              min={from || data.retainedFrom}
              max={data.today}
              required
              aria-invalid={Boolean(from && to && !valid) || undefined}
              aria-describedby={from && to && !valid ? "ovr-range-error" : undefined}
              disabled={busy}
              onChange={(event) => setTo(event.currentTarget.value)}
            />
          </label>
          <div className="flex items-center gap-2 max-sm:w-full">
            <Button
              type="submit"
              variant="secondary"
              disabled={busy || !valid}
              className="max-lg:min-h-11 max-sm:flex-1"
            >
              {t("Apply", "Zastosuj")}
            </Button>
            {refresh}
          </div>
          {from && to && !valid && (
            <p id="ovr-range-error" role="alert" className="w-full text-sm text-destructive">
              {from > to
                ? t(
                    "The start date must not be after the end date.",
                    "Data początkowa nie może być późniejsza niż końcowa.",
                  )
                : t(
                    `Choose dates from ${formatDay(data.retainedFrom, "en", true)} to ${formatDay(data.today, "en", true)}.`,
                    `Wybierz daty od ${formatDay(data.retainedFrom, "pl", true)} do ${formatDay(data.today, "pl", true)}.`,
                  )}
            </p>
          )}
        </form>
      )}
      {!custom && refresh}
    </div>
  );
}
