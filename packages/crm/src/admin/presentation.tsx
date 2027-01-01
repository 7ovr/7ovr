"use client";
import {
  FlagIcon,
  ArchiveIcon,
  CalendarDaysIcon,
  CheckCheckIcon,
  ClipboardListIcon,
  MailIcon,
  MailOpenIcon,
} from "lucide-react";
import { memo } from "react";
import { useAdminUI } from "@7ovr/ui/provider";
import { Badge } from "@7ovr/ui/badge";
import { type Listing } from "@/contract";

export function useCopy() {
  const { lang } = useAdminUI();
  return (en: string, pl: string) => (lang === "pl" ? pl : en);
}

export function Count({ value }: { value: number }) {
  const { lang } = useAdminUI();
  return <>{value.toLocaleString(lang)}</>;
}

export const FormBadge = memo(function FormBadge({ label }: { label: string }) {
  return (
    <Badge variant="secondary" className="h-auto min-h-5 max-w-full gap-1.5 whitespace-normal">
      <ClipboardListIcon className="shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 wrap-anywhere">{label}</span>
    </Badge>
  );
});

const timestampOptions = { dateStyle: "medium", timeStyle: "short" } as const;
const formatters = new Map<string, Intl.DateTimeFormat>();

function timestamp(lang: string, date: string) {
  let formatter = formatters.get(lang);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(lang, timestampOptions);
    if (lang === "en" || lang === "pl") formatters.set(lang, formatter);
  }
  const value = new Date(date);
  return Number.isNaN(value.getTime())
    ? value.toLocaleString(lang, timestampOptions)
    : formatter.format(value);
}

export function Moment({ date }: { date: string }) {
  const { lang } = useAdminUI();
  return <time dateTime={date}>{timestamp(lang, date)}</time>;
}

export function ShortMoment({ date }: { date: string }) {
  const { lang } = useAdminUI();
  const value = new Date(date);
  return (
    <time dateTime={date}>
      {value.toLocaleString(lang, {
        day: "numeric",
        month: "short",
        hour: lang === "pl" ? "2-digit" : "numeric",
        minute: "2-digit",
        ...(value.getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
      })}
    </time>
  );
}

export const Timestamp = memo(function Timestamp({ date }: { date: string }) {
  return (
    <Badge
      variant="secondary"
      className="h-auto min-h-5 max-w-full gap-1.5 font-normal whitespace-normal"
    >
      <CalendarDaysIcon aria-hidden="true" className="text-muted-foreground" />
      <Moment date={date} />
    </Badge>
  );
});

export type Entry = Listing["items"][number];
export function senderLabel(entry: Entry) {
  return entry.contactName || entry.senderEmail || entry.preview || entry.label;
}

export function FlagMark() {
  const t = useCopy();
  return (
    <FlagIcon
      role="img"
      aria-label={t("Flagged", "Z flagą")}
      className="size-4 shrink-0 text-warning"
    />
  );
}

export function SubmissionStatus({ entry }: { entry: Entry }) {
  const t = useCopy();
  const [Icon, label, className] = entry.archived
    ? [ArchiveIcon, t("Archived", "Archiwum"), "gap-1.5 bg-warning/15 text-warning"]
    : !entry.read
      ? [MailIcon, t("Unread", "Nieprzeczytane"), "gap-1.5 bg-info/15 text-info"]
      : entry.lastContactAt
        ? [CheckCheckIcon, t("Replied", "Odpowiedziano"), "gap-1.5 bg-success/15 text-success"]
        : [MailOpenIcon, t("Read", "Przeczytane"), "gap-1.5 font-normal"];
  return (
    <Badge variant="secondary" className={className}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}
