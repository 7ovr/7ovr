"use client";
import { useState } from "react";
import { ExportDialog } from "@/admin/export-dialog";
import { TableFilter } from "@7ovr/ui/table-filter";
import { TableToolbar, TableToolbarActions, TableToolbarFilters } from "@7ovr/ui/table-toolbar";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ChevronsUpDownIcon,
  UsersIcon,
  InboxIcon,
  ListFilterIcon,
  CircleCheckIcon,
  CircleDotIcon,
  MailIcon,
  MailOpenIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { Button } from "@7ovr/ui/button";
import { WorkspaceContent } from "@7ovr/ui/workspace";
import {
  ListTable,
  TableBody,
  TableCell,
  TableHead,
  ListTableHeader,
  ListTableRow,
} from "@7ovr/ui/table";
import { SortableTableHead, TableSort } from "@7ovr/ui/table-sort";
import { TablePagination } from "@7ovr/ui/pagination";
import { TableActions } from "@7ovr/ui/table-actions";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuGroup,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@7ovr/ui/dropdown-menu";
import { EmptyState, EmptyTableRow } from "@7ovr/ui/empty-state";
import { Spinner } from "@7ovr/ui/spinner";
import { pageSizes, type Listing, type Mutation, type Sort } from "@/contract";
import { defaultStatus, firstPage, type Page } from "@/admin/client";
import {
  useCopy,
  Count,
  Timestamp,
  FormBadge,
  SubmissionStatus,
  senderLabel,
  type Entry,
} from "@/admin/presentation";
import { InboxSearch } from "@/admin/filters";

function RowActions({
  directory,
  entry,
  busy,
  open,
  action,
}: {
  directory: boolean;
  entry: Entry;
  busy: boolean;
  open: () => void;
  action: (value: Mutation["action"]) => void;
}) {
  const t = useCopy();
  return (
    <TableActions name={directory ? entry.preview : senderLabel(entry)} disabled={busy}>
      <DropdownMenuItem onClick={open}>
        {directory ? <UsersIcon /> : <InboxIcon />}
        {directory
          ? t("Open contact", "Otwórz kontakt")
          : t("Open submission", "Otwórz zgłoszenie")}
      </DropdownMenuItem>
      {!directory && (
        <>
          <DropdownMenuItem onClick={() => action(entry.read ? "unread" : "read")}>
            {entry.read ? <MailIcon /> : <MailOpenIcon />}
            {entry.read
              ? t("Mark unread", "Oznacz jako nieprzeczytane")
              : t("Mark read", "Oznacz jako przeczytane")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => action(entry.flagged ? "unflag" : "flag")}>
            {entry.flagged
              ? t("Remove flag", "Usuń flagę")
              : t("Flag for follow-up", "Oznacz do kontaktu")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => action(entry.archived ? "restore" : "archive")}>
            {entry.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            {entry.archived ? t("Restore", "Przywróć") : t("Archive", "Archiwizuj")}
          </DropdownMenuItem>
        </>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => action("delete")}>
        <Trash2Icon />
        {t("Delete", "Usuń")}
      </DropdownMenuItem>
    </TableActions>
  );
}

function EmptyInbox({ page, reset }: { page: Page; reset: () => void }) {
  const t = useCopy();
  const filtered = Boolean(
    page.status === "flagged" ||
    page.status === "awaiting" ||
    page.search ||
    page.form ||
    (page.folder === "contacts" && page.status !== "all"),
  );
  const unread = page.status === "unread";
  const archived = page.status === "archived";
  const contacts = page.folder === "contacts" && !page.contact;
  const Icon = filtered
    ? SearchIcon
    : unread
      ? CircleCheckIcon
      : archived
        ? ArchiveIcon
        : contacts
          ? UsersIcon
          : InboxIcon;
  const title = filtered
    ? contacts
      ? t("No matching contacts", "Brak pasujących kontaktów")
      : t("No matching submissions", "Brak pasujących zgłoszeń")
    : unread
      ? t("You’re all caught up", "Wszystko przeczytane")
      : archived
        ? t("No archived submissions", "Brak zarchiwizowanych zgłoszeń")
        : contacts
          ? t("No contacts yet", "Brak kontaktów")
          : page.status === "read"
            ? t("No read submissions", "Brak przeczytanych zgłoszeń")
            : t("No submissions yet", "Brak zgłoszeń");
  const description = filtered
    ? t("Try a different search or clear the filters.", "Zmień zapytanie lub wyczyść filtry.")
    : unread
      ? t("You have no unread submissions.", "Nie masz nieprzeczytanych zgłoszeń.")
      : archived
        ? t("Submissions you archive will appear here.", "Tu zobaczysz zarchiwizowane zgłoszenia.")
        : contacts
          ? t(
              "Senders appear here when they submit an email address.",
              "Tu zobaczysz nadawców, którzy podali adres e-mail.",
            )
          : page.status === "read"
            ? t("Submissions you open will appear here.", "Tu zobaczysz otwarte zgłoszenia.")
            : t(
                "New form submissions will appear here.",
                "Tu pojawią się nowe zgłoszenia z formularzy.",
              );
  return (
    <EmptyState
      title={title}
      description={description}
      icon={Icon}
      tone={unread && !filtered ? "success" : "neutral"}
    >
      {(filtered || page.status !== defaultStatus(page.folder)) && (
        <Button variant="secondary" onClick={reset}>
          {filtered || page.contact
            ? t("Clear filters", "Wyczyść filtry")
            : t("Back to inbox", "Wróć do skrzynki")}
        </Button>
      )}
    </EmptyState>
  );
}

export function InboxTable({
  notice,
  page,
  data,
  folderLabel,
  busy,
  go,
  open,
  perform,
  onRefresh,
  onExpired,
}: {
  notice?: React.ReactNode;
  page: Page;
  data: Listing;
  folderLabel: string;
  busy: boolean;
  go: (next: Page, replace?: boolean) => void;
  open: (entry: Entry) => void;
  perform: (entry: Entry, action: Mutation["action"]) => void;
  onRefresh: () => void;
  onExpired: () => void;
}) {
  const t = useCopy();
  const directory = page.folder === "contacts" && !page.contact;
  const labels = {
    name: t("Name", "Imię i nazwisko"),
    email: t("Email", "E-mail"),
    submissions: t("Submissions", "Zgłoszenia"),
    form: t("Form", "Formularz"),
    message: t("Message", "Wiadomość"),
    submission: t("Submission", "Zgłoszenie"),
    status: t("Status", "Status"),
    received: directory ? t("Last submission", "Ostatnie zgłoszenie") : t("Received", "Otrzymano"),
  };
  const columns: Sort["column"][] = directory
    ? ["name", "email", "submissions", "received"]
    : ["form", page.contact ? "message" : "submission", "received", "status"];
  const headers = columns.map((key) => ({ key, label: labels[key] }));
  const contactLabel = t("Contact", "Kontakt");
  const contactSort =
    page.sort.column === "name" || page.sort.column === "email" ? page.sort.column : undefined;
  const ContactIcon = !contactSort
    ? ChevronsUpDownIcon
    : page.sort.direction === "asc"
      ? ChevronUpIcon
      : ChevronDownIcon;
  function sortBy(column: Sort["column"], descending: boolean) {
    go({ ...page, ...firstPage, sort: { column, direction: descending ? "desc" : "asc" } });
  }
  const statuses: { value: Page["status"]; label: string }[] = [
    { value: "inbox", label: t("Active", "Aktywne") },
    { value: "flagged", label: t("Follow-up", "Do kontaktu") },
    { value: "awaiting", label: t("No reply recorded", "Bez odnotowanej odpowiedzi") },
    { value: "unread", label: t("Unread", "Nieprzeczytane") },
    { value: "read", label: t("Read", "Przeczytane") },
    { value: "archived", label: t("Archived", "Archiwum") },
    { value: "all", label: t("All", "Wszystkie") },
  ];
  const [searchPending, setSearchPending] = useState(false);
  const currentPage = page.number;
  return (
    <WorkspaceContent>
      <TableToolbar
        title={page.contact ? t("Submissions", "Zgłoszenia") : folderLabel}
        compactTitle={!!page.contact}
        search={
          <>
            {notice}
            <InboxSearch
              key={page.contact?.id ?? page.folder}
              label={
                directory
                  ? t("Search contacts", "Szukaj kontaktów")
                  : t("Search submissions", "Szukaj w zgłoszeniach")
              }
              query={page.search}
              onPending={setSearchPending}
              busy={busy}
              onSearch={(search) => go({ ...page, search, ...firstPage }, true)}
            />
          </>
        }
        filters={
          <TableToolbarFilters>
            <TableFilter
              icon={ListFilterIcon}
              label={t("Type", "Typ")}
              value={page.form}
              items={[
                { value: "", label: t("All", "Wszystkie") },
                ...data.forms.map((f) => ({ value: f.name, label: f.label })),
              ]}
              disabled={busy}
              onChange={(form) => go({ ...page, form, ...firstPage })}
            />
            <TableFilter<Page["status"]>
              icon={CircleDotIcon}
              label={t("Status", "Status")}
              value={page.status}
              items={statuses}
              disabled={busy}
              onChange={(status) => go({ ...page, status, ...firstPage })}
            />
          </TableToolbarFilters>
        }
        actions={
          <TableToolbarActions>
            {!page.contact && (
              <ExportDialog
                key={JSON.stringify([page.folder, page.form, page.status, page.search, page.sort])}
                page={page}
                forms={data.forms}
                status={statuses.find((s) => s.value === page.status)!.label}
                disabled={busy || searchPending || !data.items.length}
                onExpired={onExpired}
              />
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Refresh", "Odśwież")}
              disabled={busy}
              onClick={onRefresh}
            >
              {busy ? <Spinner /> : <RefreshCwIcon />}
            </Button>
          </TableToolbarActions>
        }
        sort={
          <TableSort
            columns={headers}
            column={page.sort.column}
            descending={page.sort.direction === "desc"}
            disabled={busy}
            onChange={sortBy}
          />
        }
      />
      <div className="min-w-0 @min-[47rem]/document-list:border-y">
        <ListTable data-collection={directory ? "contacts" : "submissions"} className="table-fixed">
          <colgroup>
            {!directory && <col className="w-1/5" />}
            <col />
            {directory && <col className="w-32" />}
            <col className="w-52" />
            {!directory && <col className="w-36" />}
            <col className="w-20" />
          </colgroup>
          <ListTableHeader actionsLabel={t("Actions", "Akcje")}>
            {directory && (
              <TableHead
                scope="col"
                aria-sort={
                  !contactSort
                    ? undefined
                    : page.sort.direction === "asc"
                      ? "ascending"
                      : "descending"
                }
              >
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        disabled={busy}
                        variant="ghost"
                        size="sm"
                        className="px-0 font-semibold"
                      />
                    }
                  >
                    {contactLabel}
                    {contactSort && (
                      <span className="text-muted-foreground"> · {labels[contactSort]}</span>
                    )}
                    <ContactIcon aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuGroup>
                      {(["name", "email"] as const).map((field) => (
                        <DropdownMenuItem
                          key={field}
                          onClick={() =>
                            sortBy(field, contactSort === field && page.sort.direction === "asc")
                          }
                        >
                          {labels[field]}
                          {contactSort === field && <ContactIcon aria-hidden="true" />}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableHead>
            )}
            {headers.map(({ key, label }) => {
              if (directory && (key === "name" || key === "email")) return null;
              const direction = page.sort.column === key ? page.sort.direction : undefined;
              return (
                <SortableTableHead
                  key={key}
                  label={label}
                  direction={direction}
                  disabled={busy}
                  onClick={() => sortBy(key, direction === "asc")}
                />
              );
            })}
          </ListTableHeader>
          <TableBody>
            {data.items.map((entry) => (
              <ListTableRow
                key={entry.id}
                tone={
                  directory
                    ? "neutral"
                    : entry.archived
                      ? "warning"
                      : entry.read
                        ? "neutral"
                        : "info"
                }
                onClick={() => open(entry)}
              >
                {!directory && (
                  <TableCell mobileLabel={labels.form}>
                    <FormBadge label={entry.label} />
                  </TableCell>
                )}
                <TableCell
                  mobileLabel={
                    directory ? contactLabel : page.contact ? labels.message : labels.submission
                  }
                >
                  <Button
                    variant="link"
                    disabled={busy}
                    className="h-auto max-w-full justify-start px-0 text-left font-medium whitespace-normal text-foreground hover:no-underline"
                    onClick={(event) => {
                      event.stopPropagation();
                      open(entry);
                    }}
                  >
                    {page.contact ? (
                      <span className="line-clamp-2 min-w-0 wrap-anywhere">
                        {entry.message || (
                          <span className="font-normal text-muted-foreground">
                            {t("No message", "Brak wiadomości")}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="min-w-0 wrap-anywhere">
                        <span
                          className={
                            directory || (!entry.read && !entry.archived)
                              ? "font-semibold"
                              : undefined
                          }
                        >
                          <bdi>{senderLabel(entry)}</bdi>
                        </span>
                        {entry.contactName &&
                          entry.senderEmail &&
                          entry.contactName !== entry.senderEmail && (
                            <span className="font-normal text-muted-foreground @max-[47rem]/document-list:mt-0.5 @max-[47rem]/document-list:block @max-[47rem]/document-list:text-[0.8125rem]">
                              {" "}
                              (<bdi>{entry.senderEmail}</bdi>)
                            </span>
                          )}
                      </span>
                    )}
                  </Button>
                </TableCell>
                {directory && (
                  <TableCell mobileLabel={labels.submissions}>
                    <Badge variant="secondary" className="gap-1.5 tabular-nums">
                      <InboxIcon aria-hidden="true" className="text-muted-foreground" />
                      {entry.submissions !== undefined && <Count value={entry.submissions} />}
                    </Badge>
                  </TableCell>
                )}
                <TableCell mobileLabel={labels.received} className="whitespace-normal">
                  <Timestamp date={entry.createdAt} />
                </TableCell>
                {!directory && (
                  <TableCell mobileLabel={labels.status}>
                    <SubmissionStatus entry={entry} />
                  </TableCell>
                )}
                <RowActions
                  directory={directory}
                  entry={entry}
                  busy={busy}
                  open={() => open(entry)}
                  action={(action) => perform(entry, action)}
                />
              </ListTableRow>
            ))}
            {!data.items.length && (
              <EmptyTableRow columns={directory ? 4 : 5}>
                <EmptyInbox
                  page={page}
                  reset={() =>
                    go({
                      ...page,
                      status: defaultStatus(page.folder),
                      form: "",
                      search: "",
                      ...firstPage,
                    })
                  }
                />
              </EmptyTableRow>
            )}
          </TableBody>
        </ListTable>
      </div>
      {(data.items.length > 0 || currentPage > 1) && (
        <TablePagination
          sizes={pageSizes}
          size={page.pageSize}
          page={currentPage}
          disabled={busy}
          canNext={!!data.next}
          onSize={(pageSize) => go({ ...page, pageSize, ...firstPage })}
          onPrevious={() => go({ ...page, number: currentPage - 1, before: undefined })}
          onNext={() => {
            if (data.next) go({ ...page, number: currentPage + 1, before: data.next });
          }}
        />
      )}
    </WorkspaceContent>
  );
}
