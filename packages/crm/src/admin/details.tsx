"use client";
import { type ReactNode } from "react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  InboxIcon,
  ClipboardListIcon,
  MailIcon,
  Trash2Icon,
} from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { Button } from "@7ovr/ui/button";
import { type Detail, type Mutation } from "@/contract";
import { type Contact } from "@/admin/client";
import { useCopy, Count, Timestamp, senderLabel } from "@/admin/presentation";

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
  contactLink,
  item,
  busy,
  action,
}: {
  contactLink: ReactNode;
  item: Detail;
  busy: boolean;
  action: (action: Mutation["action"]) => void;
}) {
  const t = useCopy();
  return (
    <article className="flex min-w-0 flex-col">
      <DetailHeader title={senderLabel(item)} email={item.senderEmail}>
        {contactLink}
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
                {item.lastContactAt && (
                  <p>
                    {t("Last external reply", "Ostatnia odpowiedź poza panelem")}{" "}
                    <Timestamp date={item.lastContactAt} />
                  </p>
                )}
                <div className="flex flex-wrap gap-2 max-lg:justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => action("contacted")}
                  >
                    {t("Record reply now", "Odnotuj odpowiedź teraz")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={() => action(item.retentionHold ? "release" : "hold")}
                  >
                    {item.retentionHold
                      ? t("Resume auto-delete", "Wznów usuwanie")
                      : t("Protect message", "Chroń wiadomość")}
                  </Button>
                </div>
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
