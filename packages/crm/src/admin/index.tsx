"use client";
import { notifyCmsSignOut } from "@7ovr/ui/cms-session";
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
  const [mode, setMode] = useState<Listing["auth"]>("crm");
  const { language, changeLanguage, themeKey } = useAdminPreferences(mode, defaultLanguage);
  return (
    <AdminProvider lang={language} storageKey={themeKey}>
      <Inbox {...props} mode={mode} setMode={setMode} changeInterfaceLanguage={changeLanguage} />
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
  const [deleting, setDeleting] = useState<DeleteTarget>();

  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const restorePending = useRef(false);
  const heading = useRef<HTMLElement>(null);

  function clear() {
    setLogin(true);
    setData(undefined);
    setItem(undefined);
    setPage(initial);
    setDeleting(undefined);
  }
  async function run(task: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (reason) {
      if (reason instanceof RequestError && reason.status === 401) {
        if (!login) setMode(reason.auth);
        clear();
        if (login) setError(t("Incorrect password.", "Nieprawidłowe hasło."));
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
        void run(restore);
      }
    }
  }
  function navigate(next: Page, replace: boolean, submission?: string) {
    if (restorePending.current) return;
    const url = pageUrl(
      new URL(window.location.href),
      searchInUrl ? next : { ...next, search: "" },
      submission,
      basePath,
    );
    if (url.href !== window.location.href)
      window.history[replace ? "replaceState" : "pushState"](null, "", url);
  }

  async function restore() {
    const {
      page: next,
      contact,
      submission,
    } = readLocation(new URL(window.location.href), basePath);
    if (contact) {
      try {
        next.contact = await resolveContact(contact);
      } catch (reason) {
        if (!(reason instanceof RequestError && reason.status === 404)) throw reason;
        await load({ ...initial, folder: "contacts", status: "all" });
        return;
      }
    }
    let opened: Detail | undefined;
    if (submission) {
      try {
        const record = await readSubmission(submission);
        if (next.contact ? record.senderEmail === next.contact.email : next.folder === "inbox")
          opened = await markSubmissionRead(record);
      } catch (reason) {
        if (!(reason instanceof RequestError && reason.status === 404)) throw reason;
      }
    }
    try {
      await load(next, true, opened);
    } catch (reason) {
      if (!(reason instanceof RequestError && reason.status === 400 && next.form)) throw reason;
      await load({ ...next, ...firstPage, form: "" }, true, opened);
    }
  }
  async function load(next: Page, replace = true, opened?: Detail) {
    const result = await entries(next);
    if (!result.items.length && next.number > 1) {
      await load({ ...next, ...firstPage }, replace, opened);
      return;
    }
    if (restorePending.current) return;
    navigate(next, replace, opened?.id);
    setData(result);
    setPage(next);
    setMode(result.auth);
    setItem(opened);
    setLogin(false);
  }
  useEffect(() => {
    void run(restore);
    function onPop() {
      setDeleting(undefined);
      if (pending.current) restorePending.current = true;
      else void run(restore);
    }
    window.addEventListener("popstate", onPop);
    function onReturn(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", onReturn);
    return () => {
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  useEffect(() => {
    if (data) {
      if (heading.current?.querySelector('[role="searchbox"]:focus')) return;
      heading.current?.scrollTo(0, 0);
      heading.current?.focus();
    }
  }, [item, data]);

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
        error={error}
        busy={busy}
        changeInterfaceLanguage={changeInterfaceLanguage}
        onSubmit={(password) =>
          void run(async () => {
            await signIn(mode, password);
            await restore();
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
      load({ ...folderPage("contacts"), contact: await resolveContact(id) }, false),
    );
  const open = (entry: Listing["items"][number]) => {
    if (directory) return openContact(entry.id);
    if (entry.id === item?.id) return;
    void run(async () => {
      const record = await readSubmission(entry.id);
      const opened = await markSubmissionRead(record);
      setData({
        ...data,
        unread: !record.read && !record.archived ? Math.max(0, data.unread - 1) : data.unread,
        items: data.items.map((row) => (row.id === entry.id ? { ...row, read: true } : row)),
      });
      navigate(page, false, opened.id);
      setItem(opened);
    });
  };
  function mutate(entry: Entry, action: Mutation["action"]) {
    void run(async () => {
      await change({ id: entry.id, action });
      if (action === "hold" || action === "release" || action === "contacted") {
        setItem(await readSubmission(entry.id));
        return;
      }
      if (page.contact && action === "delete") {
        await load(
          page.contact.id === entry.id
            ? rootPage
            : { ...page, contact: await resolveContact(page.contact.id) },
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
                  if (mode === "cms") notifyCmsSignOut();
                  navigate(initial, true);
                  clear();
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
        <DeleteDialog
          busy={busy}
          deleting={deleting}
          onCancel={() => setDeleting(undefined)}
          confirmDelete={confirmDelete}
        />
        {item ? (
          <Submission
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
                    contact: page.contact ? await resolveContact(page.contact.id) : undefined,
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
