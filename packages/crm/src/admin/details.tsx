"use client";
import { useState, useEffect, type ReactNode } from "react";
import {
  CheckIcon,
  CopyIcon,
  FlagIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  InboxIcon,
  ClipboardListIcon,
  MailIcon,
  Trash2Icon,
} from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { Button, buttonVariants } from "@7ovr/ui/button";
import { type Detail, type Mutation } from "@/contract";
import { type Contact } from "@/admin/client";
import { useCopy, Count, Timestamp, senderLabel } from "@/admin/presentation";

function CopyButton({
  value,
  label,
  onFailure,
}: {
  value: string;
  label: string;
  onFailure: (failed: boolean) => void;
}) {
  const t = useCopy();
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(0), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied((count) => count + 1);
      onFailure(false);
    } catch {
      setCopied(0);
      onFailure(true);
    }
  }
  const confirmation = t("Copied", "Skopiowano");
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={label} onClick={() => void copy()}>
        {copied ? <CheckIcon /> : <CopyIcon />}
        <span className="grid text-left *:col-start-1 *:row-start-1">
          <span className={copied ? "invisible" : undefined}>{label}</span>
          <span className={copied ? undefined : "invisible"}>{confirmation}</span>
        </span>
      </Button>
      <span role="status" className="sr-only">
        {copied ? confirmation : ""}
      </span>
    </>
  );
}

function ContactActions({
  email,
  phone,
}: {
  email?: string | null | undefined;
  phone?: string | null | undefined;
}) {
  const t = useCopy();
  const [failed, setFailed] = useState(false);
  if (!email && !phone) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {email && (
        <>
          <a
            className={buttonVariants({
              size: "sm",
              variant: "secondary",
              className: "max-md:min-h-11 pointer-coarse:min-h-11",
            })}
            href={"mailto:" + encodeURIComponent(email).replace("%40", "@")}
          >
            <MailIcon />
            {t("Reply by email", "Odpowiedz e-mailem")}
          </a>
          <CopyButton
            value={email}
            label={t("Copy email", "Kopiuj e-mail")}
            onFailure={setFailed}
          />
        </>
      )}
      {phone && (
        <CopyButton value={phone} label={t("Copy phone", "Kopiuj telefon")} onFailure={setFailed} />
      )}
      {failed && (
        <span role="status" className="text-xs text-muted-foreground">
          {t(
            "Copy unavailable. Select the text to copy it.",
            "Kopiowanie jest niedostępne. Zaznacz tekst, aby go skopiować.",
          )}
        </span>
      )}
    </div>
  );
}
export function ContactSidebar({ contact }: { contact: Contact }) {
  const t = useCopy();
  const fields: { label: string; value: ReactNode }[] = [
    { label: t("Name", "Imię i nazwisko"), value: contact.name },
    { label: t("Email", "E-mail"), value: contact.email },
    { label: t("Company", "Firma"), value: contact.company },
    { label: t("Phone", "Telefon"), value: contact.phone },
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
                <dd className="min-w-0 text-right wrap-anywhere">
                  {typeof value === "string" ? <bdi>{value}</bdi> : value}
                </dd>
              </div>
            ),
        )}
      </dl>
      <div className="p-3">
        <ContactActions email={contact.email} phone={contact.phone} />
      </div>
    </aside>
  );
}

function DetailHeader({
  title,
  email,
  children,
}: {
  title: string;
  email?: string | null | undefined;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-13 shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5">
      <div className="flex min-w-0 flex-1 basis-44 flex-col gap-0.5">
        <h1 className="text-document-title wrap-anywhere max-md:text-balance">
          <bdi>{title}</bdi>
        </h1>
        {email && email !== title && (
          <span className="text-sm wrap-anywhere text-muted-foreground">
            <bdi>{email}</bdi>
          </span>
        )}
      </div>
      {children}
    </header>
  );
}

export function Submission({
  previous,
  next,
  contactLink,
  item,
  busy,
  action,
}: {
  previous: (() => void) | undefined;
  next: (() => void) | undefined;
  contactLink: ReactNode;
  item: Detail;
  busy: boolean;
  action: (action: Mutation["action"]) => void;
}) {
  const t = useCopy();
  const phone = item.answers.find(
    (answer) =>
      item.phoneFields?.includes(answer.name) &&
      typeof answer.value === "string" &&
      answer.value.trim(),
  )?.value;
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
    <article className="flex min-w-0 flex-col">
      <DetailHeader title={senderLabel(item)} email={item.senderEmail}>
        {contactLink}
        <div className="flex gap-2">
          <Button
            size="icon"
            variant="secondary"
            disabled={!previous || busy}
            title={t("Previous enquiry", "Poprzednie zgłoszenie") + " (Alt+↑)"}
            aria-label={t("Previous enquiry", "Poprzednie zgłoszenie")}
            aria-keyshortcuts="Alt+ArrowUp"
            onClick={previous}
          >
            <ArrowLeftIcon />
          </Button>
          <Button
            size="icon"
            variant="secondary"
            disabled={!next || busy}
            title={t("Next enquiry", "Następne zgłoszenie") + " (Alt+↓)"}
            aria-label={t("Next enquiry", "Następne zgłoszenie")}
            aria-keyshortcuts="Alt+ArrowDown"
            onClick={next}
          >
            <ArrowRightIcon />
          </Button>
        </div>
      </DetailHeader>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:[&_button]:h-auto max-sm:[&_button]:min-h-11 max-sm:[&_button]:whitespace-normal max-sm:[&_button]:wrap-anywhere max-sm:[&_button]:px-2 max-sm:[&_button]:py-2">
        <div className="mr-auto hidden min-w-0 sm:flex">
          <Badge
            variant="secondary"
            className="h-auto min-h-8 max-w-full border-0 bg-muted p-[3px]"
          >
            <span className="inline-flex min-h-[26px] min-w-0 items-center gap-1.5 bg-background px-2.5 py-0.5 text-sm font-medium whitespace-normal text-foreground">
              <ClipboardListIcon className="size-4 shrink-0" aria-hidden="true" />
              <span className="wrap-anywhere">{item.label}</span>
            </span>
          </Badge>
        </div>
        <div className="contents sm:ml-auto sm:flex sm:flex-wrap sm:items-center sm:gap-2">
          <Button
            variant="secondary"
            className="max-sm:size-11"
            title={t("Mark unread", "Oznacz jako nieprzeczytane")}
            disabled={busy}
            onClick={() => action("unread")}
          >
            <MailIcon data-icon="inline-start" />
            <span className="max-sm:sr-only">{t("Mark unread", "Oznacz jako nieprzeczytane")}</span>
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => action(item.archived ? "restore" : "archive")}
          >
            {item.archived ? (
              <ArchiveRestoreIcon data-icon="inline-start" />
            ) : (
              <ArchiveIcon data-icon="inline-start" />
            )}
            {item.archived ? t("Restore", "Przywróć") : t("Archive", "Archiwizuj")}
          </Button>
          <Button
            disabled={busy}
            variant="destructive"
            aria-label={t("Delete", "Usuń")}
            className="max-sm:size-11"
            onClick={() => action("delete")}
          >
            <Trash2Icon data-icon="inline-start" />
            <span className="max-sm:sr-only">{t("Delete", "Usuń")}</span>
          </Button>
        </div>
      </div>
      <div className="mx-auto w-full min-w-0 max-w-3xl px-4 pt-4 pb-6 md:px-8 md:py-8">
        <div className="mb-4 flex flex-wrap items-center gap-3 max-md:gap-y-1.5">
          <h2 className="text-lg font-semibold">
            {t("Submission details", "Szczegóły zgłoszenia")}
          </h2>
          <Badge variant="secondary" className="gap-1.5">
            <span
              aria-hidden="true"
              className={item.archived ? "size-1.5 bg-warning" : "size-1.5 bg-success"}
            />
            {item.archived ? t("Archived", "Archiwum") : t("Read", "Przeczytane")}
          </Badge>
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <ContactActions
            email={item.senderEmail}
            phone={typeof phone === "string" ? phone : undefined}
          />
          <Button
            size="sm"
            variant="secondary"
            aria-pressed={!!item.flagged}
            aria-disabled={busy}
            onClick={() => {
              if (!busy) action(item.flagged ? "unflag" : "flag");
            }}
          >
            <FlagIcon />
            {t("Follow-up", "Do kontaktu")}
          </Button>
          {!item.retentionMonths && (
            <>
              <Button
                size="sm"
                variant="ghost"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) action("contacted");
                }}
              >
                {t("Record reply now", "Odnotuj odpowiedź teraz")}
              </Button>
              {item.lastContactAt && (
                <span>
                  {t("Last external reply", "Ostatnia odpowiedź poza panelem")}{" "}
                  <Timestamp date={item.lastContactAt} />
                </span>
              )}
            </>
          )}
        </div>
        <dl className="divide-y border-y max-lg:border max-lg:bg-card max-lg:[&>div]:px-3 max-lg:[&>div]:py-3 max-lg:[&_dd]:text-right max-lg:[&_dt]:text-[0.8125rem] [&>div]:grid [&>div]:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] [&>div]:items-baseline [&>div]:gap-4 [&>div]:py-4 [&_dt]:font-medium [&_dt]:wrap-anywhere [&_dt]:text-muted-foreground [&_dd]:wrap-anywhere">
          {item.retentionMonths && (
            <div>
              <dt>{t("Automatic deletion", "Automatyczne usuwanie")}</dt>
              <dd className="space-y-2">
                <p>
                  {item.retentionHold
                    ? t("This message is protected", "Ta wiadomość jest chroniona")
                    : t(
                        `After ${item.retentionMonths} months without contact`,
                        `Po ${item.retentionMonths} mies. bez kontaktu`,
                      )}
                </p>
                <div className="flex flex-wrap gap-2 max-lg:justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-disabled={busy}
                    onClick={() => {
                      if (!busy) action("contacted");
                    }}
                  >
                    {t("Record reply now", "Odnotuj odpowiedź teraz")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-disabled={busy}
                    onClick={() => {
                      if (!busy) action(item.retentionHold ? "release" : "hold");
                    }}
                  >
                    {item.retentionHold
                      ? t("Resume auto-delete", "Wznów usuwanie")
                      : t("Protect message", "Chroń wiadomość")}
                  </Button>
                </div>
                {item.lastContactAt && (
                  <p>
                    {t("Last external reply", "Ostatnia odpowiedź poza panelem")}{" "}
                    <Timestamp date={item.lastContactAt} />
                  </p>
                )}
              </dd>
            </div>
          )}
          <div className="sm:hidden!">
            <dt>{t("Form", "Formularz")}</dt>
            <dd>{item.label}</dd>
          </div>
          <div>
            <dt>{t("Received", "Otrzymano")}</dt>
            <dd>
              <Timestamp date={item.createdAt} />
            </dd>
          </div>
          {item.answers.map(({ name, label, value }) => (
            <div key={name}>
              <dt>{label}</dt>
              <dd className="whitespace-pre-wrap wrap-anywhere">
                {typeof value === "string" ? (
                  value
                ) : (
                  <Badge variant={value ? "success" : "secondary"}>
                    {value ? t("Agreed", "Wyrażono zgodę") : t("No", "Nie")}
                  </Badge>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </article>
  );
}
