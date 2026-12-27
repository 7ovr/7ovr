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
import { useCopy } from "@/admin/presentation";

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
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-center gap-2 max-sm:w-full">
      <div className="flex min-w-0 items-center gap-2">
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
          <SelectTrigger aria-label={label} className="min-w-44 max-sm:flex-1">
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
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("Refresh", "Odśwież")}
          title={t("Refresh", "Odśwież")}
          disabled={busy}
          onClick={onRefresh}
        >
          {busy ? <Spinner /> : <RefreshCwIcon aria-hidden="true" />}
        </Button>
      </div>
      {custom && (
        <form
          className="flex min-w-0 flex-wrap items-end gap-2 max-sm:w-full"
          aria-label={t("Custom range", "Własny zakres")}
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) onChange({ ...view, range: "custom", from, to, page: 1 });
          }}
        >
          <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground max-sm:flex-1">
            {t("From", "Od")}
            <Input
              type="date"
              value={from}
              min={data.retainedFrom}
              max={to || data.today}
              required
              disabled={busy}
              onChange={(event) => setFrom(event.currentTarget.value)}
            />
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground max-sm:flex-1">
            {t("To", "Do")}
            <Input
              type="date"
              value={to}
              min={from || data.retainedFrom}
              max={data.today}
              required
              disabled={busy}
              onChange={(event) => setTo(event.currentTarget.value)}
            />
          </label>
          <Button
            type="submit"
            variant="secondary"
            disabled={busy || !valid}
            className="max-sm:w-full"
          >
            {t("Apply", "Zastosuj")}
          </Button>
        </form>
      )}
    </div>
  );
}
