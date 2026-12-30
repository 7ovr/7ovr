"use client";
import { useAdminUI } from "@7ovr/ui/provider";

export function useCopy() {
  const { lang } = useAdminUI();
  return (en: string, pl: string) => (lang === "pl" ? pl : en);
}

const numberFormats = new Map<string, Intl.NumberFormat>();
const dayFormats = new Map<string, Intl.DateTimeFormat>();

function cached<T>(store: Map<string, T>, key: string, create: () => T) {
  let value = store.get(key);
  if (!value) {
    value = create();
    if (store.size < 8) store.set(key, value);
  }
  return value;
}

export function formatNumber(value: number, lang: string) {
  return cached(numberFormats, lang, () => new Intl.NumberFormat(lang)).format(value);
}

export function timeZoneName(timeZone: string, lang: string) {
  if (timeZone === "UTC") return timeZone;
  return (
    new Intl.DateTimeFormat(lang, { timeZone, timeZoneName: "longGeneric" })
      .formatToParts()
      .find((part) => part.type === "timeZoneName")?.value ?? timeZone
  );
}
export function formatDay(day: string, lang: string, withYear = false) {
  const options: Intl.DateTimeFormatOptions = withYear
    ? { dateStyle: "medium", timeZone: "UTC" }
    : { month: "short", day: "numeric", timeZone: "UTC" };
  return cached(dayFormats, lang + withYear, () => new Intl.DateTimeFormat(lang, options)).format(
    new Date(day + "T00:00:00Z"),
  );
}

export function formatBytes(bytes: number, lang: string) {
  const megabytes = bytes / 1048576;
  return (
    new Intl.NumberFormat(lang, { maximumFractionDigits: megabytes < 10 ? 1 : 0 }).format(
      megabytes,
    ) + " MB"
  );
}

export function periodLabel({ from, to }: { from: string; to: string }, lang: string) {
  const formatter = cached(
    dayFormats,
    lang + "period",
    () => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }),
  );
  return formatter.formatRange(new Date(from + "T00:00:00Z"), new Date(to + "T00:00:00Z"));
}

export function formatChange(current: number, previous: number, lang: string) {
  const difference = current - previous;
  const signed = cached(
    numberFormats,
    lang + "signed",
    () => new Intl.NumberFormat(lang, { signDisplay: "exceptZero" }),
  );
  const absolute = signed.format(difference);
  if (!previous) return absolute;
  const ratio = difference / previous;
  const small = difference !== 0 && Math.abs(ratio) < 0.001;
  const percent = cached(
    numberFormats,
    lang + (small ? "small-percent" : "percent"),
    () =>
      new Intl.NumberFormat(lang, {
        style: "percent",
        signDisplay: "exceptZero",
        ...(small ? { maximumSignificantDigits: 1 } : { maximumFractionDigits: 1 }),
      }),
  );
  return absolute + " (" + percent.format(ratio) + ")";
}
