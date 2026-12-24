"use client";
import { SessionBoundary, useSessionSignal } from "@7ovr/ui/session-boundary";
import { notifySignOut } from "@7ovr/ui/cms-session";
import type { AdminBrand } from "@7ovr/ui/brand";
import { maxPasswordLength } from "@7ovr/core/limits";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { UserRoundIcon, Trash2Icon } from "lucide-react";
import { AdminProvider, useAdminPreferences } from "@7ovr/ui/provider";
import { WorkspaceRoot } from "@7ovr/ui/shell";
import { Button, buttonVariants } from "@7ovr/ui/button";
import { SignIn, AccountMenu } from "@7ovr/ui/account";
import {
  useSearchPrivacy,
  useWorkspaceTitle,
  WorkspaceBrand,
  WorkspaceHeader,
  WorkspacePane,
  WorkspaceStatus,
  WorkspaceBreadcrumbs,
  WorkspaceError,
  WorkspaceNavigation,
} from "@7ovr/ui/workspace";
import { type WorkspaceBase } from "@7ovr/ui/workspace-path";
import { type Listing, type Detail, type Mutation } from "@/contract";
import {
  entries,
  EnquirySequence,
  defaultStatus,
  firstPage,
  initial,
  readLocation,
  pageUrl,
  resolveContact,
  readSubmission,
  markSubmissionRead,
  change,
  signIn,
  signOut,
  RequestError,
  type Page,
} from "@/admin/client";
import { useCopy, senderLabel, type Entry } from "@/admin/presentation";
import { useFolders, UnreadBadge } from "@/admin/navigation";
import { ContactSidebar, Submission } from "@/admin/details";
import { DeleteDialog, type DeleteTarget } from "@/admin/delete-dialog";
import { useNotificationControls } from "@/admin/notification-settings";
import { InboxTable } from "@/admin/inbox-table";

export interface AdminProps {
  searchInUrl?: boolean;
  basePath?: WorkspaceBase;
  brand?: AdminBrand;
  navigation?: ReactNode;
  /** Sidebar groups following Inbox and Contacts, such as Analytics reports. */
  afterFolders?: ReactNode;
  defaultLanguage?: "en" | "pl";
}

export { FolderLinks, InboxLink } from "@/admin/navigation";
export function Admin({ defaultLanguage = "en", ...props }: AdminProps = {}) {
  const [mode, setMode] = useState<Listing["auth"]>();
  const { language, changeLanguage, themeKey } = useAdminPreferences(
    mode ?? "crm",
    defaultLanguage,
  );
  return (
    <AdminProvider lang={language} storageKey={themeKey}>
      <SessionBoundary owner={mode}>
        <Inbox
          {...props}
          mode={mode ?? "crm"}
          setMode={setMode}
          changeInterfaceLanguage={changeLanguage}
        />
      </SessionBoundary>
    </AdminProvider>
  );
}

function Inbox({
  searchInUrl = false,
  basePath,
  brand,
  navigation,
  afterFolders,
  mode,
  setMode,
  changeInterfaceLanguage,
}: AdminProps & {
  mode: Listing["auth"];
  setMode: (mode: Listing["auth"]) => void;
  changeInterfaceLanguage: (next: "en" | "pl") => void;
}) {
  useSearchPrivacy(searchInUrl);
  const t = useCopy();
  const [page, setPage] = useState(initial);
  const [data, setData] = useState<Listing>();
  const [item, setItem] = useState<Detail>();
  const [sequence] = useState(() => new EnquirySequence());
  const [searches] = useState(() => new Map<string, string>());
  const [archived, setArchived] = useState<string>();
  const [deleting, setDeleting] = useState<DeleteTarget>();

  const sessionSignal = useSessionSignal();
  const [expired, setExpired] = useState(false);
  const [failure, setFailure] = useState<"password" | "session">();
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const restorePending = useRef(false);
  const heading = useRef<HTMLElement>(null);

  function clear() {
    if (data) setExpired(true);
    sequence.reset();
    searches.clear();
    setArchived(undefined);
    setLogin(true);
    setData(undefined);
    setItem(undefined);
    setPage(initial);
    setDeleting(undefined);
  }
  async function run(task: () => Promise<void>) {
    if (sessionSignal?.aborted || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (reason) {
      if (sessionSignal?.aborted) return;
      if (reason instanceof RequestError && reason.status === 401) {
        if (!login) setMode(reason.auth);
        clear();
      } else if (reason instanceof RequestError && reason.status === 409)
        setError(
          t(
            "This contact has changed. Refresh and review the submissions before deleting.",
            "Kontakt uległ zmianie. Odśwież listę i sprawdź zgłoszenia przed usunięciem.",
          ),
        );
      else if (reason instanceof RequestError && reason.status === 429)
        setError(
          t(
            "Too many attempts. Try again in a minute.",
            "Zbyt wiele prób. Spróbuj ponownie za minutę.",
          ),
        );
      else
        setError(
          t(
            "Could not complete the request. Try again.",
            "Nie udało się wykonać operacji. Spróbuj ponownie.",
          ),
        );
    } finally {
      pending.current = false;
      setBusy(false);
      if (restorePending.current) {
        restorePending.current = false;
        void latest.current.run(() => latest.current.restore(true));
      }
    }
  }
  function navigate(next: Page, replace: boolean, submission?: string) {
    if (sessionSignal?.aborted || restorePending.current) return;
    const url = pageUrl(
      new URL(window.location.href),
      searchInUrl ? next : { ...next, search: "" },
      submission,
      basePath,
    );
    const changed = url.href !== window.location.href;
    const search = searchInUrl ? "" : next.search;
    const previous = window.history.state?.crmSearch;
    if (!changed && (searches.get(previous) ?? "") === search) return;
    let key: string | undefined;
    if (search) {
      key = searches.get(previous) === search ? previous : crypto.randomUUID();
      searches.set(key!, search);
      if (searches.size > 200) searches.delete(searches.keys().next().value!);
    }
    const state = key ? { crmSearch: key } : null;
    window.history[replace || !changed ? "replaceState" : "pushState"](state, "", url);
  }

  async function restore(history = false) {
    const {
      page: next,
      contact,
      submission,
    } = readLocation(new URL(window.location.href), basePath);
    if (history && !searchInUrl) next.search = searches.get(window.history.state?.crmSearch) ?? "";
    if (contact) {
      try {
        next.contact = await resolveContact(contact, sessionSignal);
      } catch (reason) {
        if (!(reason instanceof RequestError && reason.status === 404)) throw reason;
        await load({ ...initial, folder: "contacts", status: "all" });
        return;
      }
    }
    let opened: Detail | undefined;
    if (submission) {
      try {
        const record = await readSubmission(submission, sessionSignal);
        if (next.contact ? record.senderEmail === next.contact.email : next.folder === "inbox")
          opened = await markSubmissionRead(record, sessionSignal);
      } catch (reason) {
        if (!(reason instanceof RequestError && reason.status === 404)) throw reason;
      }
    }
    if (
      opened &&
      sequence.get(next.number)?.ids.includes(opened.id) &&
      next.folder === page.folder &&
      next.status === page.status &&
      next.form === page.form &&
      next.pageSize === page.pageSize &&
      next.contact?.id === page.contact?.id &&
      next.sort.column === page.sort.column &&
      next.sort.direction === page.sort.direction &&
      next.search === page.search
    ) {
      setItem(opened);
      setPage(next);
      return;
    }
    try {
      if (
        opened &&
        (next.status === "unread" ||
          (next.status === "flagged" && !opened.flagged) ||
          (next.status === "awaiting" && opened.lastContactAt) ||
          (next.sort.column === "status" && next.sort.direction === "asc"))
      )
        Object.assign(next, firstPage);
      await load(next, true, opened);
    } catch (reason) {
      if (!(reason instanceof RequestError && reason.status === 400 && next.form)) throw reason;
      await load({ ...next, ...firstPage, form: "" }, true, opened);
    }
  }
  async function load(next: Page, replace = true, opened?: Detail, locate?: string) {
    let result = await entries(next, sessionSignal, undefined, locate);
    if (locate) next = { ...next, ...firstPage, number: result.locatedPage ?? 1 };
    else if (
      opened &&
      next.number > 1 &&
      (next.status === "flagged" || next.status === "awaiting") &&
      !result.items.some((row) => row.id === opened.id)
    ) {
      result = await entries(next, sessionSignal, undefined, opened.id);
      next = { ...next, ...firstPage, number: result.locatedPage ?? 1 };
    }
    if (!result.items.length && next.number > 1) {
      await load({ ...next, ...firstPage }, replace, opened);
      return;
    }
    if (sessionSignal?.aborted || restorePending.current) return;
    sequence.reset();
    if (opened) {
      const ids = result.items.some((row) => row.id === opened.id)
        ? result.items
        : [opened, ...result.items];
      sequence.remember(next.number, ids, !!result.next, result.next);
      if (!result.items.some((row) => row.id === opened.id)) sequence.prepend(opened.id);
    }
    navigate(next, replace, opened?.id);
    setData(result);
    setPage(next);
    setMode(result.auth);
    setItem(opened);
    setExpired(false);
    setLogin(false);
  }
  const latest = useRef({ run, restore });
  useEffect(() => {
    latest.current = { run, restore };
  });
  useEffect(() => {
    void run(restore);
    function onPop() {
      setDeleting(undefined);
      if (pending.current) restorePending.current = true;
      else void latest.current.run(() => latest.current.restore(true));
    }
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  useEffect(() => {
    if (data) {
      if (heading.current?.querySelector('[role="searchbox"]:focus')) return;
      heading.current?.scrollTo(0, 0);
      heading.current?.focus();
    }
  }, [item?.id, item ? null : page, item ? null : data]);

  const folders = useFolders();
  const notifications = useNotificationControls(
    !!data?.ownerAlerts,
    page.folder === "inbox" && !item && !page.contact,
  );
  const folderLabel =
    folders.find((folder) => folder.key === page.folder)?.label ?? folders[0].label;
  const directory = page.folder === "contacts" && !page.contact;
  const contactTitle = page.contact?.name || page.contact?.email;
  useWorkspaceTitle(login ? t("Sign in", "Zaloguj się") : data ? folderLabel : null, brand);
  if (login)
    return (
      <SignIn
        brand={brand}
        passwordId="crm-password"
        maxLength={maxPasswordLength}
        expired={expired}
        failure={failure}
        error={error}
        busy={busy}
        changeInterfaceLanguage={changeInterfaceLanguage}
        onSubmit={(password) =>
          void run(async () => {
            setFailure(undefined);
            let accepted = false;
            try {
              await signIn(mode, password);
              accepted = true;
              await restore();
            } catch (reason) {
              if (reason instanceof RequestError && reason.status === 401) {
                setFailure(accepted ? "session" : "password");
                return;
              }
              throw reason;
            }
          })
        }
      />
    );
  if (!data)
    return (
      <WorkspaceStatus
        brand={brand}
        error={error}
        description={t(
          "Preparing your workspace and loading your inbox and contacts.",
          "Przygotowujemy panel i wczytujemy skrzynkę oraz kontakty.",
        )}
        onRetry={() => void run(restore)}
      />
    );
  const go = (next: Page, replace = false) => void run(() => load(next, replace));
  const rootPage: Page = {
    ...initial,
    folder: page.folder,
    status: defaultStatus(page.folder),
    pageSize: page.pageSize,
  };
  const folderPage = (folder: Page["folder"]): Page => ({
    ...rootPage,
    folder,
    status: defaultStatus(folder),
  });
  const openContact = (id: string) =>
    void run(async () =>
      load({ ...folderPage("contacts"), contact: await resolveContact(id, sessionSignal) }, false),
    );
  async function show(id: string, next: Page, listing: Listing) {
    const record = await readSubmission(id, sessionSignal);
    if (restorePending.current || sessionSignal?.aborted) return;
    const opened = await markSubmissionRead(record, sessionSignal);
    if (restorePending.current || sessionSignal?.aborted) return;
    if (next.status === "unread") sequence.leave(id);
    else if (
      next.sort.column === "status" &&
      next.sort.direction === "asc" &&
      !record.archived &&
      !record.read
    )
      sequence.move(id);
    navigate(next, false, id);
    setPage(next);
    setData({
      ...listing,
      unread: !record.read && !record.archived ? Math.max(0, listing.unread - 1) : listing.unread,
      items: listing.items.map((row) => (row.id === id ? { ...row, read: true } : row)),
    });
    setItem(opened);
  }
  const open = (entry: Entry) => {
    if (directory) return openContact(entry.id);
    if (entry.id === item?.id) return;
    sequence.reset();
    sequence.remember(page.number, data.items, !!data.next, data.next);
    void run(() => show(entry.id, page, data));
  };
  const current = sequence.get(page.number);
  const position = current?.ids.indexOf(item?.id ?? "") ?? -1;
  function step(direction: -1 | 1) {
    if (position < 0 || !item || busy || !current || !data) return;
    const listing = data;
    void run(async () => {
      const adjacent = current.ids[position + direction];
      if (adjacent) return show(adjacent, page, listing);
      const cursor =
        direction === 1 && page.sort.column === "received"
          ? (current.cursor ?? undefined)
          : undefined;
      const next = { ...page, number: page.number + direction, before: cursor };
      if (next.number < 1 || (direction === 1 && !current.more)) return;
      const cached = sequence.get(next.number);
      const target = cached?.ids.at(direction === 1 ? 0 : -1);
      if (target) return show(target, next, listing);
      const offset = sequence.offset(next.number, next.pageSize);
      let result = await entries(next, sessionSignal, cursor ? undefined : offset);
      const skipped: string[] = [];
      if (direction === 1 && next.sort.column === "status" && next.sort.direction === "asc") {
        for (;;) {
          const fresh = result.items.filter((row) => {
            if (!sequence.has(row.id)) return true;
            skipped.push(row.id);
            return false;
          });
          if (fresh.length || !result.next) {
            result = { ...result, items: fresh };
            break;
          }
          if (restorePending.current || sessionSignal?.aborted) return;
          result = await entries(
            { ...next, pageSize: 100 },
            sessionSignal,
            offset + skipped.length,
          );
        }
      }
      if (restorePending.current || sessionSignal?.aborted) return;
      const entry = result.items.at(direction === 1 ? 0 : -1);
      if (!entry) {
        if (direction === 1) current.more = false;
        if (skipped.length) return;
        setError(
          t(
            "The list changed. Return to the inbox to refresh.",
            "Lista zmieniła się. Wróć do skrzynki, aby ją odświeżyć.",
          ),
        );
        return;
      }
      sequence.remember(next.number, result.items, !!result.next, result.next, skipped);
      await show(entry.id, next, result);
    });
  }
  function mutate(entry: Entry, action: Mutation["action"]) {
    void run(async () => {
      await change({ id: entry.id, action });
      if (sessionSignal?.aborted || restorePending.current) return;
      if (
        (page.status === "awaiting" && action === "contacted") ||
        (page.status === "flagged" && action === "unflag")
      )
        sequence.leave(entry.id);
      if (page.status === "flagged" && action === "flag" && item && !sequence.rejoin(entry.id)) {
        const flagged = { ...item, flagged: true };
        setItem(flagged);
        await load(page, true, flagged, entry.id);
        return;
      }
      if (action === "archive" && !entry.archived) setArchived(entry.id);
      else if (archived === entry.id) setArchived(undefined);
      if ((action === "flag" || action === "unflag") && item) {
        setItem({ ...item, flagged: action === "flag" });
        setData({
          ...data!,
          items: data!.items.map((row) =>
            row.id === entry.id ? { ...row, flagged: action === "flag" } : row,
          ),
        });
        return;
      }
      if (action === "hold" || action === "release" || action === "contacted") {
        setItem(await readSubmission(entry.id, sessionSignal));
        return;
      }
      if (page.contact && action === "delete") {
        await load(
          page.contact.id === entry.id
            ? rootPage
            : { ...page, contact: await resolveContact(page.contact.id, sessionSignal) },
        );
      } else await load(page);
    });
  }
  function perform(entry: Entry, action: Mutation["action"]) {
    if (action !== "delete") return mutate(entry, action);
    if (!directory) setDeleting({ kind: "submission", entry });
    else if (entry.submissions)
      setDeleting({
        kind: "contact",
        contact: {
          id: entry.id,
          email: entry.preview,
          name: entry.contactName ?? null,
          submissions: entry.submissions,
        },
      });
  }
  function confirmDelete(target: DeleteTarget) {
    setDeleting(undefined);
    if (target.kind === "submission") return mutate(target.entry, "delete");
    const { id, email, submissions } = target.contact;
    void run(async () => {
      await change({ action: "deleteContact", id, email, submissions });
      await load(page.contact ? rootPage : page);
    });
  }
  const contactId = item?.senderEmail ? (page.contact?.id ?? item.id) : undefined;
  const contactLink = contactId && (
    <a
      className={buttonVariants({
        variant: "secondary",
        className: "max-md:min-h-11 max-[400px]:size-11 pointer-coarse:min-h-11",
      })}
      href={
        busy
          ? undefined
          : pageUrl(
              new URL(window.location.href),
              { ...folderPage("contacts"), contact: { id: contactId } },
              undefined,
              basePath,
            ).href
      }
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
          return;
        event.preventDefault();
        if (!busy) openContact(contactId);
      }}
    >
      <UserRoundIcon data-icon="inline-start" aria-hidden="true" />
      <span className="max-[400px]:sr-only">{t("View contact", "Zobacz kontakt")}</span>
    </a>
  );
  return (
    <WorkspaceRoot
      sidebar={
        <>
          <WorkspaceBrand brand={brand} />
          {navigation}
          <WorkspaceNavigation
            label={t("Folders", "Foldery")}
            current={page.folder}
            busy={busy}
            onSelect={(folder) => go(folderPage(folder))}
            groups={folders.map((folder) => ({
              ...folder,
              href: pageUrl(
                new URL(window.location.href),
                folderPage(folder.key),
                undefined,
                basePath,
              ).href,
              trailing:
                folder.key === "inbox" && data.unread > 0 ? (
                  <UnreadBadge count={data.unread} />
                ) : null,
            }))}
          />
          {afterFolders}
        </>
      }
    >
      <WorkspacePane ref={heading} tabIndex={-1} aria-busy={busy} aria-label={folderLabel}>
        <WorkspaceHeader>
          {(item || page.contact) && (
            <WorkspaceBreadcrumbs
              label={t("Breadcrumb", "Nawigacja")}
              disabled={busy}
              parents={[
                { label: folderLabel, onClick: () => go(page.contact ? rootPage : page) },
                ...(page.contact && item ? [{ label: contactTitle, onClick: () => go(page) }] : []),
              ]}
              current={item ? (page.contact ? item.label : senderLabel(item)) : contactTitle}
            />
          )}
          <div className="ml-auto flex items-center gap-1">
            {notifications.bell}
            <AccountMenu
              cmsSession={mode === "cms"}
              changeInterfaceLanguage={changeInterfaceLanguage}
              busy={busy}
              onSignOut={() =>
                void run(async () => {
                  await signOut(mode);
                  navigate(initial, true);
                  clear();
                  notifySignOut(mode);
                })
              }
            />
          </div>
        </WorkspaceHeader>
        {!item && page.contact && (
          <header className="flex min-h-13 shrink-0 items-center justify-end border-b px-4 py-2.5">
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                if (page.contact) setDeleting({ kind: "contact", contact: page.contact });
              }}
            >
              <Trash2Icon aria-hidden="true" data-icon="inline-start" />
              {t("Delete contact", "Usuń kontakt")}
            </Button>
          </header>
        )}
        {error && (
          <WorkspaceError
            message={error}
            dismiss={t("Dismiss", "Zamknij")}
            onDismiss={() => setError("")}
          />
        )}
        {archived && !item && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm"
          >
            {t("Message archived", "Wiadomość zarchiwizowana")}
            <Button
              variant="link"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await change({ id: archived, action: "restore" });
                  setArchived(undefined);
                  await load(page);
                })
              }
            >
              {t("Undo archive", "Cofnij archiwizację")}
            </Button>
            <Button variant="ghost" onClick={() => setArchived(undefined)}>
              {t("Dismiss", "Zamknij")}
            </Button>
          </div>
        )}
        <DeleteDialog
          busy={busy}
          deleting={deleting}
          onCancel={() => setDeleting(undefined)}
          confirmDelete={confirmDelete}
        />
        {item ? (
          <Submission
            key={item.id}
            previous={
              position > 0 || (position === 0 && page.number > 1) ? () => step(-1) : undefined
            }
            next={
              position >= 0 && (position < (current?.ids.length ?? 0) - 1 || current?.more)
                ? () => step(1)
                : undefined
            }
            item={item}
            contactLink={contactLink}
            busy={busy}
            action={(action) => perform(item, action)}
          />
        ) : (
          <div
            className={
              page.contact
                ? "grid min-w-0 flex-1 grid-cols-1 content-start xl:grid-cols-[19rem_minmax(0,1fr)] xl:content-stretch"
                : "contents"
            }
          >
            {page.contact && <ContactSidebar contact={page.contact} />}
            <InboxTable
              onExpired={clear}
              notice={notifications.notice}
              page={page}
              data={data}
              busy={busy}
              folderLabel={folderLabel}
              go={go}
              open={open}
              perform={perform}
              onRefresh={() =>
                void run(async () =>
                  load({
                    ...page,
                    ...firstPage,
                    contact: page.contact
                      ? await resolveContact(page.contact.id, sessionSignal)
                      : undefined,
                  }),
                )
              }
            />
          </div>
        )}
      </WorkspacePane>
    </WorkspaceRoot>
  );
}
