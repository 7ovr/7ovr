"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowLeftIcon,
  InboxIcon,
  LogOutIcon,
  MailIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { AdminProvider, useAdminUI } from "@7ovr/ui/provider";
import { AdminRoot, WorkspaceRoot, WorkspaceSidebar } from "@7ovr/ui/shell";
import { Brand, type AdminBrand } from "@7ovr/ui/brand";
import { Badge } from "@7ovr/ui/badge";
import { Button, buttonVariants } from "@7ovr/ui/button";
import { FieldGroup, Field, FieldLabel, FieldError } from "@7ovr/ui/field";
import { Input } from "@7ovr/ui/input";
import { StatePanel } from "@7ovr/ui/state-panel";
import { Spinner } from "@7ovr/ui/spinner";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@7ovr/ui/select";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogTrigger,
} from "@7ovr/ui/alert-dialog";
import type { Listing, Detail, Mutation, Folder } from "@/contract";
import {
  entries,
  fetchUnread,
  openSubmission,
  change,
  signIn,
  signOut,
  RequestError,
  type Page,
} from "@/admin/client";

export interface AdminProps {
  brand?: AdminBrand;
  navigation?: ReactNode;
  defaultLanguage?: "en" | "pl";
}

const initial: Page = { folder: "inbox", form: "", search: "", cursors: [] };
function useCopy() {
  const { lang } = useAdminUI();
  return (en: string, pl: string) => (lang === "pl" ? pl : en);
}

export function InboxLink({
  href = "/admin/inbox",
  children,
}: {
  href?: string;
  children?: ReactNode;
}) {
  const t = useCopy();
  const [count, setCount] = useState<number>();
  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const unread = await fetchUnread();
        if (active) setCount(unread);
      } catch {
        if (active) setCount(undefined);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return (
    <a href={href} data-slot="button" className={buttonVariants({ variant: "ghost" })}>
      <InboxIcon data-icon="inline-start" />
      {children ?? t("Inbox", "Skrzynka")}
      {count !== undefined && count > 0 && (
        <Badge variant="secondary" aria-label={t("Unread", "Nieprzeczytane") + " " + count}>
          {count}
        </Badge>
      )}
    </a>
  );
}

function InboxSearch({
  query,
  busy,
  onSearch,
}: {
  query: string;
  busy: boolean;
  onSearch: (value: string) => void;
}) {
  const t = useCopy();
  const [draft, setDraft] = useState(query);
  return (
    <form
      role="search"
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <FieldGroup>
        <Field orientation="horizontal">
          <FieldLabel className="sr-only" htmlFor="crm-search">
            {t("Search submissions", "Szukaj w zgłoszeniach")}
          </FieldLabel>
          <Input
            id="crm-search"
            type="search"
            autoComplete="off"
            maxLength={120}
            disabled={busy}
            placeholder={t("Search answers", "Szukaj w odpowiedziach")}
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={busy}
            aria-label={t("Search", "Szukaj")}
            size="icon"
          >
            <SearchIcon />
          </Button>
          {query && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => onSearch("")}>
              {t("Clear", "Wyczyść")}
            </Button>
          )}
        </Field>
      </FieldGroup>
    </form>
  );
}

function Choice({
  label,
  value,
  items,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className="min-w-0 max-w-48">
        <SelectValue className="truncate" />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

function Preferences({ setLanguage }: { setLanguage: (lang: "en" | "pl") => void }) {
  const { lang, theme, changeTheme } = useAdminUI();
  const t = useCopy();
  return (
    <div className="flex flex-wrap gap-2">
      <Choice
        label={t("Interface language", "Język panelu")}
        value={lang}
        items={[
          { value: "en", label: "English" },
          { value: "pl", label: "Polski" },
        ]}
        onChange={(v) => {
          if (v === "en" || v === "pl") setLanguage(v);
        }}
      />
      <Choice
        label={t("Theme", "Motyw")}
        value={theme}
        items={[
          { value: "system", label: t("System", "Systemowy") },
          { value: "light", label: t("Light", "Jasny") },
          { value: "dark", label: t("Dark", "Ciemny") },
        ]}
        onChange={(v) => {
          if (v === "system" || v === "light" || v === "dark") changeTheme(v);
        }}
      />
    </div>
  );
}

function Timestamp({ date }: { date: string }) {
  const { lang } = useAdminUI();
  return (
    <time className="shrink-0 text-xs text-muted-foreground" dateTime={date}>
      {new Date(date).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" })}
    </time>
  );
}

function Submission({
  item,
  busy,
  back,
  action,
}: {
  item: Detail;
  busy: boolean;
  back: () => void;
  action: (action: Mutation["action"]) => void;
}) {
  const t = useCopy();
  const [confirm, setConfirm] = useState(false);
  return (
    <article className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <Button variant="ghost" disabled={busy} onClick={back}>
          <ArrowLeftIcon data-icon="inline-start" />
          {t("Back", "Wróć")}
        </Button>
        <div className="flex-1" />
        <Button variant="secondary" disabled={busy} onClick={() => action("unread")}>
          <MailIcon data-icon="inline-start" />
          {t("Mark unread", "Oznacz jako nieprzeczytane")}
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
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogTrigger render={<Button disabled={busy} variant="destructive" />}>
            <Trash2Icon data-icon="inline-start" />
            {t("Delete", "Usuń")}
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogTitle>
              {t("Delete this submission?", "Usunąć to zgłoszenie?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "This permanently removes the submission and its consent record.",
                "Zgłoszenie i zapis zgody zostaną trwale usunięte.",
              )}
            </AlertDialogDescription>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Cancel", "Anuluj")}</AlertDialogCancel>
              <Button
                variant="destructive"
                onClick={() => {
                  setConfirm(false);
                  action("delete");
                }}
              >
                {t("Delete permanently", "Usuń trwale")}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <div className="grid min-w-0 max-w-3xl gap-6 px-6 pb-8">
        <header className="grid gap-1">
          <h1 className="text-document-title wrap-anywhere">{item.label}</h1>
          <Timestamp date={item.createdAt} />
        </header>
        <dl className="grid min-w-0 gap-5">
          {item.answers.map(({ name, label, value }) => (
            <div key={name} className="grid min-w-0 gap-1">
              <dt className="text-sm font-medium wrap-anywhere text-muted-foreground">{label}</dt>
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

export function Admin({ defaultLanguage = "en", ...props }: AdminProps = {}) {
  const [language, setLanguage] = useState(defaultLanguage);
  const [mode, setMode] = useState<Listing["auth"]>("crm");
  const prefix = "7ovr-" + mode;
  useEffect(() => {
    try {
      const saved = localStorage.getItem(prefix + "-language");
      setLanguage(saved === "en" || saved === "pl" ? saved : defaultLanguage);
    } catch {}
  }, [prefix, defaultLanguage]);
  return (
    <AdminProvider
      lang={language}
      storageKey={prefix + "-theme"}
      labels={
        language === "pl"
          ? { close: "Zamknij", loading: "Wczytywanie" }
          : { close: "Close", loading: "Loading" }
      }
    >
      <Inbox
        {...props}
        mode={mode}
        setMode={setMode}
        preferences={
          <Preferences
            setLanguage={(next) => {
              setLanguage(next);
              try {
                localStorage.setItem(prefix + "-language", next);
              } catch {}
            }}
          />
        }
      />
    </AdminProvider>
  );
}

function Inbox({
  brand,
  navigation,
  mode,
  setMode,
  preferences,
}: AdminProps & {
  mode: Listing["auth"];
  setMode: (mode: Listing["auth"]) => void;
  preferences: ReactNode;
}) {
  const t = useCopy();
  const [page, setPage] = useState(initial);
  const [data, setData] = useState<Listing>();
  const [item, setItem] = useState<Detail>();
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const heading = useRef<HTMLElement>(null);

  function clear() {
    setLogin(true);
    setData(undefined);
    setItem(undefined);
    setPage(initial);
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
      } else if (reason instanceof RequestError && reason.status === 429)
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
    }
  }
  async function load(next: Page) {
    const result = await entries(next);
    setData(result);
    setPage(next);
    setMode(result.auth);
    setItem(undefined);
    setLogin(false);
  }
  useEffect(() => {
    void run(() => load(initial));
    function onReturn(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", onReturn);
    return () => window.removeEventListener("pageshow", onReturn);
  }, []);
  useEffect(() => {
    if (data) {
      heading.current?.scrollTo(0, 0);
      heading.current?.focus();
    }
  }, [item, data]);

  if (!data)
    return (
      <AdminRoot className="flex min-h-dvh items-center justify-center bg-background p-6 font-sans text-foreground antialiased">
        {login ? (
          <div className="grid w-full max-w-[22rem] gap-5">
            <header className="flex flex-col items-center gap-3">
              <Brand brand={brand} />
              <h1 className="text-document-title">{t("Sign in", "Zaloguj się")}</h1>
            </header>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const password = new FormData(event.currentTarget).get("password");
                if (typeof password === "string")
                  void run(async () => {
                    await signIn(mode, password);
                    await load(initial);
                  });
              }}
            >
              <Field>
                <FieldLabel htmlFor="crm-password">{t("Password", "Hasło")}</FieldLabel>
                <Input
                  id="crm-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={1024}
                  required
                  autoFocus
                />
                {error && <FieldError>{error}</FieldError>}
              </Field>
              <Button type="submit" disabled={busy}>
                {busy && <Spinner />}
                {t("Sign in", "Zaloguj się")}
              </Button>
            </form>
            {preferences}
          </div>
        ) : error ? (
          <StatePanel role="alert" title={error}>
            <Button onClick={() => void run(() => load(initial))}>
              {t("Retry", "Spróbuj ponownie")}
            </Button>
          </StatePanel>
        ) : (
          <Spinner />
        )}
      </AdminRoot>
    );

  const folders = [
    { key: "inbox", label: t("Inbox", "Skrzynka"), icon: InboxIcon },
    { key: "unread", label: t("Unread", "Nieprzeczytane"), icon: MailIcon },
    { key: "archived", label: t("Archived", "Archiwum"), icon: ArchiveIcon },
  ] as const;
  const go = (next: Page) => void run(() => load(next));
  function switchFolder(folder: Folder) {
    go({ ...page, folder, cursors: [] });
  }
  return (
    <WorkspaceRoot>
      <WorkspaceSidebar>
        <div className="flex min-w-0 max-w-full items-center gap-2 px-2">
          <Brand brand={brand} />
          <span className="truncate font-medium">{brand?.name ?? "7Ovr"}</span>
        </div>
        {navigation}
        <nav
          aria-label={t("Submissions", "Zgłoszenia")}
          className="flex w-full flex-wrap gap-1 md:flex-1 md:flex-col"
        >
          {folders.map(({ key, label, icon: Icon }) => (
            <Button
              key={key}
              variant={page.folder === key ? "secondary" : "ghost"}
              aria-current={page.folder === key ? "page" : undefined}
              className="justify-start"
              disabled={busy}
              onClick={() => switchFolder(key)}
            >
              <Icon data-icon="inline-start" />
              {label}
              {key === "unread" && <Badge variant="secondary">{data.unread}</Badge>}
            </Button>
          ))}
        </nav>
        {preferences}
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await signOut(mode);
              clear();
            })
          }
        >
          <LogOutIcon data-icon="inline-start" />
          {t("Sign out", "Wyloguj")}
        </Button>
      </WorkspaceSidebar>
      <section
        ref={heading}
        tabIndex={-1}
        aria-busy={busy}
        aria-label={t("Submissions", "Zgłoszenia")}
        className="flex min-h-0 min-w-0 flex-col overflow-y-auto bg-background focus:outline-none md:mt-2 md:border-t md:border-l"
      >
        {error && (
          <div role="alert" className="border-b p-4 text-destructive">
            {error}
          </div>
        )}
        {item ? (
          <Submission
            item={item}
            busy={busy}
            back={() => go(page)}
            action={(action) =>
              void run(async () => {
                await change({ id: item.id, action });
                setItem(undefined);
                setData(undefined);
                await load({ ...page, cursors: [] });
              })
            }
          />
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-3 border-b px-5 py-4">
              <h1 className="flex-1 text-document-title">
                {folders.find((f) => f.key === page.folder)?.label}
              </h1>
              <Choice
                label={t("Form", "Formularz")}
                value={page.form}
                items={[
                  { value: "", label: t("All forms", "Wszystkie formularze") },
                  ...data.forms.map((f) => ({ value: f.name, label: f.label })),
                ]}
                disabled={busy}
                onChange={(form) => go({ ...page, form, cursors: [] })}
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("Refresh", "Odśwież")}
                disabled={busy}
                onClick={() => go({ ...page, cursors: [] })}
              >
                {busy ? <Spinner /> : <RefreshCwIcon />}
              </Button>
              <InboxSearch
                key={page.search}
                query={page.search}
                busy={busy}
                onSearch={(search) => go({ ...page, search, cursors: [] })}
              />
            </header>
            {data.items.length ? (
              <ul>
                {data.items.map((entry) => (
                  <li key={entry.id} className="border-b">
                    <button
                      type="button"
                      className="grid w-full min-w-0 gap-2 px-5 py-4 text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const opened = await openSubmission(entry.id);
                          if (!opened.read && !opened.archived)
                            setData({ ...data, unread: Math.max(0, data.unread - 1) });
                          setItem(opened);
                        })
                      }
                    >
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{entry.label}</span>
                        {!entry.read && <Badge>{t("New", "Nowe")}</Badge>}
                        <Timestamp date={entry.createdAt} />
                      </span>
                      <span className="truncate text-muted-foreground">{entry.preview}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <StatePanel
                title={
                  page.search
                    ? t("No matching submissions", "Brak pasujących zgłoszeń")
                    : t("No submissions", "Brak zgłoszeń")
                }
                media={page.search ? <SearchIcon /> : <InboxIcon />}
              />
            )}
            {(data.next || page.cursors.length > 0) && (
              <div className="flex justify-between gap-2 p-4">
                <Button
                  disabled={busy || !page.cursors.length}
                  variant="secondary"
                  onClick={() => go({ ...page, cursors: page.cursors.slice(0, -1) })}
                >
                  {t("Newer", "Nowsze")}
                </Button>
                <Button
                  disabled={busy || !data.next}
                  variant="secondary"
                  onClick={() => {
                    if (data.next) go({ ...page, cursors: [...page.cursors, data.next] });
                  }}
                >
                  {t("Older", "Starsze")}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </WorkspaceRoot>
  );
}
