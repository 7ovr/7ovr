"use client";
import {
  FlagIcon,
  ArchiveIcon,
  CalendarDaysIcon,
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

export const Timestamp = memo(function Timestamp({ date }: { date: string }) {
  const { lang } = useAdminUI();
  return (
    <Badge
      variant="secondary"
      className="h-auto min-h-5 max-w-full gap-1.5 font-normal whitespace-normal"
    >
      <CalendarDaysIcon aria-hidden="true" className="text-muted-foreground" />
      <time dateTime={date}>{timestamp(lang, date)}</time>
    </Badge>
  );
});

export type Entry = Listing["items"][number];
export function senderLabel(entry: Entry) {
  return entry.contactName || entry.senderEmail || entry.preview || entry.label;
}

export function SubmissionStatus({ entry }: { entry: Entry }) {
  const t = useCopy();
  const Icon = entry.archived ? ArchiveIcon : entry.read ? MailOpenIcon : MailIcon;
  const label = entry.archived
    ? t("Archived", "Archiwum")
    : entry.read
      ? t("Read", "Przeczytane")
      : t("Unread", "Nieprzeczytane");
  return (
    <Badge
      variant="secondary"
      className={
        entry.archived
          ? "gap-1.5 bg-warning/15 text-warning"
          : entry.read
            ? "gap-1.5 font-normal"
            : "gap-1.5 bg-info/15 text-info"
      }
    >
      {entry.flagged && (
        <FlagIcon aria-label={t("Follow-up", "Do kontaktu")} className="text-warning" />
      )}
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  );
}
