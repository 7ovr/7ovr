"use client";
import { useState, useEffect, type ReactNode } from "react";
import {
  ArchiveIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  CheckIcon,
  CopyIcon,
  InboxIcon,
} from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { Button } from "@7ovr/ui/button";
import { type Detail } from "@/contract";
import { webLink } from "@/link";
import { answersOf, type Contact } from "@/admin/client";
import { EnquiryMenu, ReplyLink, type Act, type ContactTarget } from "@/admin/enquiry-actions";
import {
  useCopy,
  Count,
  FlagMark,
  ShortMoment,
  Timestamp,
  senderLabel,
} from "@/admin/presentation";
import { Group, StatusPanel } from "@/admin/status-panel";

function Copyable({ value, label, href }: { value: string; label: string; href?: string }) {
  const t = useCopy();
  const [result, setResult] = useState<{ copied: boolean }>();
  useEffect(() => {
    if (!result?.copied) return;
    const timer = window.setTimeout(() => setResult(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setResult({ copied: true });
    } catch {
      setResult({ copied: false });
    }
  }
  return (
    <span className={href ? undefined : "inline-flex max-w-full flex-wrap items-center gap-x-1"}>
      <span className={href ? undefined : "inline-flex max-w-full items-center gap-1"}>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="mr-1 rounded-sm underline underline-offset-4 wrap-anywhere"
          >
            <bdi>{value}</bdi>
            <ArrowUpRightIcon aria-hidden="true" className="ml-0.5 inline size-3.5" />
            <span className="sr-only">
              {" "}
              {t("(opens in a new tab)", "(otwiera się w nowej karcie)")}
            </span>
          </a>
        ) : (
          <bdi className="min-w-0 wrap-anywhere">{value}</bdi>
        )}
        <Button
          size="icon-xs"
          variant="ghost"
          title={label}
          aria-label={label}
          onClick={() => void copy()}
        >
          {result?.copied ? <CheckIcon className="text-success" /> : <CopyIcon />}
        </Button>
      </span>
      <span role="status" className={result?.copied === false ? "text-xs" : "sr-only"}>
        {result &&
          (result.copied
            ? t("Copied", "Skopiowano")
            : t(
                "Copy unavailable. Select the text to copy it.",
                "Kopiowanie jest niedostępne. Zaznacz tekst, aby go skopiować.",
              ))}
      </span>
    </span>
  );
}

function CopyableEmail({ value }: { value: string }) {
  return <Copyable value={value} label={useCopy()("Copy email", "Kopiuj e-mail")} />;
}

function CopyablePhone({ value }: { value: string }) {
  return <Copyable value={value} label={useCopy()("Copy phone", "Kopiuj telefon")} />;
}

function CopyableLink({ href }: { href: string }) {
  return <Copyable value={href} href={href} label={useCopy()("Copy link", "Kopiuj link")} />;
}

export function ContactSidebar({ contact }: { contact: Contact }) {
  const t = useCopy();
  const fields: { label: string; value: ReactNode }[] = [
    { label: t("Name", "Imię i nazwisko"), value: contact.name },
    {
      label: t("Email", "E-mail"),
      value: contact.email && <CopyableEmail value={contact.email} />,
    },
    { label: t("Company", "Firma"), value: contact.company },
    {
      label: t("Phone", "Telefon"),
      value: contact.phone && <CopyablePhone value={contact.phone} />,
    },
    {
      label: t("Submissions", "Zgłoszenia"),
      value: (
        <Badge variant="secondary" className="gap-1.5 tabular-nums">
          <InboxIcon aria-hidden="true" className="text-muted-foreground" />
          <Count value={contact.submissions} />
        </Badge>
      ),
    },
    {
      label: t("Last submission", "Ostatnie zgłoszenie"),
      value: <Timestamp date={contact.lastSubmission} />,
    },
  ];
  return (
    <aside
      aria-label={t("Contact information", "Dane kontaktowe")}
      className="min-w-0 border-b xl:border-r xl:border-b-0"
    >
      <h2 className="border-b p-3 font-semibold max-md:px-4">
        {t("Contact information", "Dane kontaktowe")}
      </h2>
      <dl className="divide-y xl:border-b">
        {fields.map(
          ({ label, value }) =>
            value != null && (
              <div
                key={label}
                className="flex min-w-0 items-baseline justify-between gap-3 px-3 py-2.5 max-md:min-h-11 max-md:px-4 max-md:py-3"
              >
                <dt className="max-w-2/5 shrink-0 text-xs text-muted-foreground">{label}</dt>
                <dd className="min-w-0 text-right wrap-anywhere [&_button]:-mr-1.5 max-md:[&_button]:-mr-4 pointer-coarse:[&_button]:-mr-4">
                  {typeof value === "string" ? <bdi>{value}</bdi> : value}
                </dd>
              </div>
            ),
        )}
      </dl>
      <div className="p-3 max-md:px-4">
        <ReplyLink email={contact.email} />
      </div>
    </aside>
  );
}

type AnswerValue = Detail["answers"][number];

const isLong = ({ value }: AnswerValue) =>
  typeof value === "string" && (value.length > 60 || value.trim().includes("\n"));

const linkOf = (item: Detail, { name, value }: AnswerValue) =>
  typeof value === "string" && item.linkFields?.includes(name) ? webLink(value) : undefined;

function Answer({ item, answer }: { item: Detail; answer: AnswerValue }) {
  const { name, value } = answer;
  const t = useCopy();
  if (typeof value !== "string")
    return (
      <Badge variant={value ? "success" : "secondary"}>
        {value ? t("Agreed", "Wyrażono zgodę") : t("No", "Nie")}
      </Badge>
    );
  if (!value.trim())
    return (
      <span className="font-normal text-muted-foreground">{t("No answer", "Brak odpowiedzi")}</span>
    );
  if (item.phoneFields?.includes(name)) return <CopyablePhone value={value} />;
  const href = linkOf(item, answer);
  return href ? <CopyableLink href={href} /> : <bdi>{value}</bdi>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-4 px-4 py-2">
      <dt className="max-w-1/2 min-w-0 shrink-0 wrap-anywhere text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-medium wrap-anywhere [&_button]:-mr-1.5 max-md:[&_button]:-mr-4 pointer-coarse:[&_button]:-mr-4">
        {children}
      </dd>
    </div>
  );
}

export function Submission({
  previous,
  next,
  contact,
  item,
  busy,
  action,
}: {
  previous: (() => void) | undefined;
  next: (() => void) | undefined;
  contact: ContactTarget | undefined;
  item: Detail;
  busy: boolean;
  action: Act;
}) {
  const t = useCopy();
  const title = senderLabel(item);
  const { message, rest } = answersOf(item, title);
  const body = message ? rest.filter((answer) => isLong(answer) || linkOf(item, answer)) : rest;
  const facts = rest.filter((answer) => !body.includes(answer));
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.isComposing ||
        event.repeat ||
        event.defaultPrevented ||
        busy
      )
        return;
      if (
        document.querySelector(
          '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]',
        ) ||
        document.activeElement?.closest("input,textarea,select,[contenteditable=true]")
      )
        return;
      const move =
        event.key === "ArrowDown" ? next : event.key === "ArrowUp" ? previous : undefined;
      if (move) {
        event.preventDefault();
        move();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [busy, next, previous]);
  return (
    <article className="@container/enquiry flex min-w-0 flex-1 flex-col">
      <header className="flex min-h-13 shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="text-document-title min-w-0 wrap-anywhere max-md:text-balance">
              <bdi>{title}</bdi>
            </h1>
            <span className={item.flagged ? undefined : "invisible"}>
              <FlagMark />
            </span>
            {item.archived && (
              <Badge variant="secondary" className="gap-1.5 bg-warning/15 text-warning">
                <ArchiveIcon aria-hidden="true" />
                {t("Archived", "Archiwum")}
              </Badge>
            )}
          </div>
          {item.senderEmail && (
            <div className="text-sm text-muted-foreground">
              <CopyableEmail value={item.senderEmail} />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {item.senderEmail && <ReplyLink email={item.senderEmail} />}
          <EnquiryMenu entry={item} contact={contact} busy={busy} action={action} />
          <Button
            size="icon"
            variant="secondary"
            disabled={!previous}
            aria-disabled={busy}
            title={t("Previous submission", "Poprzednie zgłoszenie") + " (Alt+↑)"}
            aria-label={t("Previous submission", "Poprzednie zgłoszenie")}
            aria-keyshortcuts="Alt+ArrowUp"
            onClick={previous}
          >
            <ArrowLeftIcon />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            disabled={!next}
            aria-disabled={busy}
            title={t("Next submission", "Następne zgłoszenie") + " (Alt+↓)"}
            aria-label={t("Next submission", "Następne zgłoszenie")}
            aria-keyshortcuts="Alt+ArrowDown"
            onClick={next}
          >
            <ArrowRightIcon />
          </Button>
        </div>
      </header>
      <div className="grid min-w-0 flex-1 content-start @min-[46rem]/enquiry:grid-cols-[minmax(0,1fr)_17rem] @min-[46rem]/enquiry:content-stretch">
        <div className="flex min-w-0 flex-col gap-6 px-4 py-5">
          <h2 className="sr-only">{t("Submission details", "Szczegóły zgłoszenia")}</h2>
          {message && (
            <p className="max-w-prose text-base leading-7 whitespace-pre-wrap wrap-anywhere">
              {message}
            </p>
          )}
          {body.length > 0 && (
            <dl className="flex max-w-prose flex-col gap-5">
              {body.map((answer) => (
                <div key={answer.name} className="flex flex-col gap-1">
                  <dt className="wrap-anywhere text-muted-foreground">{answer.label}</dt>
                  <dd className="text-base leading-7 whitespace-pre-wrap wrap-anywhere">
                    <Answer item={item} answer={answer} />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <StatusPanel item={item} busy={busy} action={action}>
          <Group title={t("Details", "Szczegóły")}>
            <dl>
              <Fact label={t("Received", "Otrzymano")}>
                <ShortMoment date={item.createdAt} />
              </Fact>
              {facts.map((answer) => (
                <Fact key={answer.name} label={answer.label}>
                  <Answer item={item} answer={answer} />
                </Fact>
              ))}
              <Fact label={t("Form", "Formularz")}>{item.label}</Fact>
            </dl>
          </Group>
        </StatusPanel>
      </div>
    </article>
  );
}
