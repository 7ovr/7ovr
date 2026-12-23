const dayPattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const dayMs = 86400000;
export const rangePresets = ["today", "yesterday", "7d", "30d", "90d", "365d"] as const;
export type RangePreset = (typeof rangePresets)[number];
export const defaultPreset: RangePreset = "30d";
export const maxRangeDays = 3660;

export function validateTimeZone(timeZone: string) {
  if (typeof timeZone !== "string" || !timeZone) throw new RangeError("Expected an IANA time zone");
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone;
  } catch {
    throw new RangeError("Unknown time zone " + timeZone);
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

export function localDay(date: Date, timeZone: string) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      calendar: "gregory",
      numberingSystem: "latn",
    });
    if (formatters.size < 16) formatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = dayPattern.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 2000 &&
    year <= 9999 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dayValue(day: string) {
  if (!isDay(day)) throw new RangeError("Expected a calendar day in YYYY-MM-DD format");
  return Date.parse(day + "T00:00:00Z");
}

export function addDays(day: string, days: number) {
  return new Date(dayValue(day) + days * dayMs).toISOString().slice(0, 10);
}

export function daySpan(from: string, to: string) {
  return Math.round((dayValue(to) - dayValue(from)) / dayMs) + 1;
}

export type RangeInput = { preset: RangePreset } | { from: string; to: string };

export function presetRange(preset: RangePreset, today: string) {
  if (preset === "today") return { from: today, to: today };
  if (preset === "yesterday") {
    const yesterday = addDays(today, -1);
    return { from: yesterday, to: yesterday };
  }
  return { from: addDays(today, 1 - Number(preset.slice(0, -1))), to: today };
}

export function resolveRange(input: RangeInput, today: string, retainedFrom: string) {
  const preset = "preset" in input ? input.preset : null;
  const { from, to } = "preset" in input ? presetRange(input.preset, today) : input;
  const span = daySpan(from, to);
  if (span < 1 || span > maxRangeDays || to > today || to < retainedFrom)
    throw new RangeError("Invalid date range");
  const clamped = from < retainedFrom;
  return { from: clamped ? retainedFrom : from, to, preset, clamped };
}

export function retentionCutoff(today: string, retentionDays: number) {
  return addDays(today, 1 - retentionDays);
}

export function previousPeriod(range: { from: string; to: string }, retainedFrom: string) {
  const from = addDays(range.from, -daySpan(range.from, range.to));
  if (from < retainedFrom) return null;
  return { from, to: addDays(range.from, -1) };
}
