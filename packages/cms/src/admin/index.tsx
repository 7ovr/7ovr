"use client";
import { SessionBoundary, useSessionSignal, useSessionExpiry } from "@7ovr/ui/session-boundary";
import { clearRecovery, notifySignOut, recoverySlot } from "@7ovr/ui/cms-session";
import { responses } from "@/admin/responses";
import { TableToolbarActions } from "@7ovr/ui/table-toolbar";
import { maxPasswordLength } from "@7ovr/core/limits";
import { useAdminLanguage, type AdminLanguage } from "@/admin/i18n";
import {
  useSearchPrivacy,
  useWorkspaceTitle,
  WorkspaceBrand,
  WorkspaceNavigation,
  WorkspaceHeader,
  WorkspacePane,
  WorkspaceStatus,
  WorkspaceBreadcrumbs,
  WorkspaceError,
} from "@7ovr/ui/workspace";
import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import { AdminProvider, useAdminUI, useAdminPreferences } from "@7ovr/ui/provider";
import { WorkspaceRoot } from "@7ovr/ui/shell";
import type { AdminBrand } from "@7ovr/ui/brand";
import { SignIn, AccountMenu } from "@7ovr/ui/account";
import { languageLabel } from "@/admin/language-select";
import {
  indexCollections,
  publicationSummary,
  recordSavedDraft,
  matchesTranslation,
} from "@/admin/collection-index";
import { publicUrl, seoFields } from "@/admin/seo";
import { DocumentEditor, type DocumentView } from "@/admin/document-editor";
import { WarningAlert } from "@7ovr/ui/alert";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon, FileTextIcon, NewspaperIcon, PlusIcon } from "lucide-react";

import { CollectionTable } from "@/admin/collection-table";
import { LibraryDialog } from "@/admin/library-dialog";
import {
  defaultList,
  readList,
  writeList,
  readCollection,
  writeCollection,
  type ListLocation,
} from "@/admin/collection-location";
import { Button } from "@7ovr/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@7ovr/ui/dropdown-menu";
import { Spinner } from "@7ovr/ui/spinner";
import {
  api,
  draftReadTimeout,
  endpoint,
  label,
  pathLabel,
  modelLabel,
  sharedScope,
  state,
  languageName,
  message,
  post,
  RequestError,
  type Catalog,
  type Kind,
  type Row,
} from "@/admin/client";
import { DiscardDialog } from "@/admin/discard-dialog";
import { previewPathname } from "@/admin/preview";

function historyPosition() {
  const browser = window as Window & { navigation?: { currentEntry?: { index: number } } };
  return browser.navigation?.currentEntry?.index ?? window.history.state?.cmsPosition ?? 0;
}

const kinds = ["pages", "posts"] as const;

const kindIcons = { pages: FileTextIcon, posts: NewspaperIcon };

export function CollectionLinks({
  basePath = "/admin",
  collections = kinds,
}: { basePath?: WorkspaceBase; collections?: readonly Kind[] } = {}) {
  const { lang } = useAdminUI();
  const pl = lang === "pl";
  return (
    <WorkspaceNavigation
      label={pl ? "Kolekcje" : "Collections"}
      groups={collections.map((key) => ({
        key,
        label: pl ? (key === "pages" ? "Strony" : "Wpisy") : label(key),
        icon: kindIcons[key],
        href: workspacePath(basePath, key),
      }))}
    />
  );
}

export interface AdminProps {
  searchInUrl?: boolean;
  basePath?: WorkspaceBase;
  pageNames?:
    | "title"
    | "path"
    | ((page: { model: string; path?: string; locale: string }) => string | undefined);
  defaultLanguage?: AdminLanguage;
  fieldTranslations?: Partial<Record<AdminLanguage, Readonly<Record<string, string>>>>;
  brand?: AdminBrand;
  previewPath?: string;
  navigation?: ReactNode;
}

export type { AdminLanguage } from "@/admin/i18n";
export function Admin({ defaultLanguage = "en", ...props }: AdminProps = {}) {
  const { language, themeKey, changeLanguage } = useAdminPreferences("cms", defaultLanguage);
  return (
    <AdminProvider lang={language} storageKey={themeKey}>
      <SessionBoundary owner="cms">
        <Workspace {...props} changeInterfaceLanguage={changeLanguage} />
      </SessionBoundary>
    </AdminProvider>
  );
}
function Workspace({
  fieldTranslations,
  brand,
  searchInUrl = false,
  basePath,
  pageNames = "title",
  previewPath,
  navigation,
  changeInterfaceLanguage,
}: AdminProps & { changeInterfaceLanguage: (value: AdminLanguage) => void }) {
  const signal = useSessionSignal();
  useSearchPrivacy(searchInUrl);
  const { t, uiLanguage } = useAdminLanguage();
  const translations = fieldTranslations?.[uiLanguage];
  const preview = useMemo(() => previewPathname(previewPath), [previewPath]);
  const [failure, setFailure] = useState<"password" | "session">();
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [login, setLogin] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<Kind>("pages"),
    [entryId, setEntryId] = useState<string | null>(null),
    [locale, setLocale] = useState("");

  const [session, setSession] = useState(0);
  const lostRecovery = useRef(false);
  const [dirty, setDirty] = useState(false),
    [leaving, setLeaving] = useState<(() => void) | null>(null);

  useSessionExpiry(
    dirty && !login ? () => report(new RequestError("Session expired", 401)) : undefined,
  );

  const [view, setView] = useState<DocumentView>("content");
  const [list, setList] = useState(defaultList);
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [kind, entryId, list.page, list.pageSize]);
  const position = useRef(0);
  const replay = useRef(false);
  useWorkspaceTitle(login ? t("Sign in") : catalog ? t(label(kind)) : null, brand);

  function restoreLocation(data: Catalog) {
    const url = new URL(window.location.href);
    const editPath = url.searchParams.get("editPath");
    if (editPath && !url.searchParams.has("entry")) {
      const target = data.entries.find(
        (item) => item.publicPath === editPath && item.liveRevision && item.scope,
      );
      if (target?.scope) {
        url.searchParams.set("entry", target.id);
        url.searchParams.set("locale", target.scope);
      } else setError(t("This page is not available in the CMS."));
    }
    url.searchParams.delete("editPath");
    const id = url.searchParams.get("entry");
    const row = id ? data.entries.find((item) => item.id === id) : undefined;
    const collection = readCollection(url, basePath);
    const available = kinds.filter((key) => Object.keys(data.site[key] ?? {}).length);
    const language = url.searchParams.get("locale");
    const tab = url.searchParams.get("tab");
    const nextView =
      row &&
      (tab === "preview" ||
        tab === "history" ||
        (tab === "seo" && seoFields(data.site[row.kind]?.[row.model] ?? {}).length))
        ? tab
        : "content";
    setView(nextView);
    const nextKind =
      row?.kind ?? available.find((key) => key === collection) ?? available[0] ?? "pages";
    setKind(nextKind);
    setList(readList(url.searchParams, nextKind));
    setEntryId(row?.id ?? null);
    setLocale(
      language && data.site.locales.includes(language) ? language : data.site.defaultLocale,
    );
    if (!row) url.searchParams.delete("entry");
    if (nextView === "content") url.searchParams.delete("tab");
    if (basePath) writeCollection(url, nextKind, basePath);
    writeLocation(url, true);
  }

  function writeLocation(url: URL, replace: boolean) {
    if (signal?.aborted) return;
    if (url.href === window.location.href) return;
    if (!replace) position.current++;
    window.history[replace ? "replaceState" : "pushState"](
      { ...window.history.state, cmsPosition: position.current },
      "",
      url,
    );
  }

  function changeList(next: ListLocation, replace = false) {
    const url = new URL(window.location.href);
    writeList(url.searchParams, searchInUrl ? next : { ...next, q: "" });
    writeLocation(url, replace);
    setList(next);
  }

  function routeUrl(
    nextKind: Kind,
    id: string | null,
    language: string,
    nextView: DocumentView = "content",
  ) {
    const url = new URL(window.location.href);
    if (nextView === "content") url.searchParams.delete("tab");
    else url.searchParams.set("tab", nextView);
    writeCollection(url, nextKind, basePath);
    if (id) url.searchParams.set("entry", id);
    else url.searchParams.delete("entry");
    if (language && language !== catalog?.site.defaultLocale)
      url.searchParams.set("locale", language);
    else url.searchParams.delete("locale");
    if (kind !== nextKind) writeList(url.searchParams, defaultList);
    return url;
  }

  function navigate(
    nextKind: Kind,
    id: string | null,
    language: string,
    nextView: DocumentView = "content",
    replace = false,
  ) {
    writeLocation(routeUrl(nextKind, id, language, nextView), replace);
    if (kind !== nextKind) setList(defaultList);
    setView(nextView);
    setKind(nextKind);
    setEntryId(id);
    setLocale(language);
    setError("");
  }

  useEffect(() => {
    position.current = historyPosition();
    window.history.replaceState({ ...window.history.state, cmsPosition: position.current }, "");
  }, []);
  useEffect(() => {
    if (!catalog) return;
    function onPop() {
      const next = historyPosition();
      const delta = next - position.current;
      if (!delta && !replay.current) return;
      const params = new URLSearchParams(window.location.search);
      const sameDraft =
        entryId !== null &&
        entryId === params.get("entry") &&
        locale === (params.get("locale") ?? catalog!.site.defaultLocale);
      if (!sameDraft && (dirty || busy) && !replay.current) {
        window.history.go(-delta);
        if (!busy)
          setLeaving(() => () => {
            replay.current = true;
            window.history.go(delta);
          });
        return;
      }
      replay.current = false;
      position.current = next;
      if (!sameDraft) setDirty(false);
      setError("");
      restoreLocation(catalog!);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [catalog, dirty, busy, entryId, locale]);

  useEffect(() => {
    if (catalog && !entryId) clearRecovery();
  }, [catalog, entryId]);
  function report(e: unknown) {
    if (signal?.aborted) return;
    if (e instanceof RequestError && e.status === 401) {
      if (!catalog && !lostRecovery.current) {
        try {
          lostRecovery.current = !!sessionStorage.getItem(recoverySlot);
        } catch {
          lostRecovery.current = false;
        }
      }
      clearRecovery();
      setLeaving(null);
      setLogin(true);
      setError("");
      return;
    }
    setError(t(message(e)));
  }
  async function refresh(restoreRoute = true) {
    const data = await api(responses.catalog, endpoint, {
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(draftReadTimeout)])
        : AbortSignal.timeout(draftReadTimeout),
    });
    signal?.throwIfAborted();
    if (!data.draftRecovery) clearRecovery();
    setCatalog(data);
    if (restoreRoute) restoreLocation(data);
    return data;
  }
  useEffect(() => {
    refresh().catch((e) => {
      report(e);
      if (e instanceof RequestError && e.status === 401) setError("");
    });
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function guard(action: () => void) {
    if (dirty) setLeaving(() => action);
    else action();
  }
  function openCollection(next: Kind) {
    if (next === kind && !entryId) return;
    guard(() => {
      setDirty(false);
      navigate(next, null, locale);
    });
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function create(model: string) {
    void run(async () => {
      const id = await post(responses.created, { operation: "create", kind, model });
      await refresh();
      navigate(kind, id, locale);
    });
  }

  const collections = useMemo(() => indexCollections(catalog?.entries ?? []), [catalog?.entries]);
  const collection = collections[kind];
  const entry = entryId ? (collection.get(entryId)?.row ?? null) : null;
  const listing = useMemo(() => {
    if (!catalog) return null;
    const site = catalog.site;
    const collator = new Intl.Collator(uiLanguage, { numeric: true, sensitivity: "base" });
    function display(row: Row, nameLocale: string = uiLanguage) {
      const document = collections[row.kind].get(row.id)!;
      const translated = document.scopes.get(locale)?.title;
      const fallback = document.fallbackTitle;
      const path =
        document.scopes.get(site.defaultLocale)?.path || document.scopes.get(locale)?.path;
      let pageName;
      if (row.kind === "pages") {
        if (typeof pageNames === "function")
          pageName = pageNames({
            model: row.model,
            ...(path != null && { path }),
            locale: nameLocale,
          });
        if (!pageName) {
          if (site.hostPages?.includes(row.model)) pageName = modelLabel(row.model, translations);
          else if (path === "/") pageName = t("Home");
          else if (pageNames === "path" && path) pageName = pathLabel(path);
        }
      }
      const title = pageName || translated || fallback;
      return {
        pageName,
        text:
          title ||
          t("Untitled {{model}}", {
            model: modelLabel(row.model, translations).toLocaleLowerCase(uiLanguage),
          }),
        fallbackTitle: Boolean(!pageName && !translated && fallback),
        untitled: !title,
      };
    }

    if (entry) {
      const linkTargets = Object.values(collections)
        .flatMap((collection) =>
          Array.from(collection.values()).flatMap(({ row, scopes }) => {
            const path = scopes.get(locale)?.publicPath;
            return path ? [{ id: row.id, title: display(row, locale).text, path }] : [];
          }),
        )
        .sort((a, b) => collator.compare(a.title, b.title));
      return { linkTargets, selected: display(entry, locale), documentRows: [] };
    }
    const names = new Map(site.locales.map((code) => [code, languageLabel(code, uiLanguage)]));
    const visible = Array.from(collection.values()).filter(({ scopes }) =>
      matchesTranslation(
        list.translation,
        state(scopes.get(locale)),
        state(scopes.get(sharedScope)),
      ),
    );
    const documentRows = visible
      .map(({ row, scopes }) => {
        const title = display(row);
        const publication = publicationSummary(scopes, site.locales);
        const path = scopes.get(locale)?.path;
        return {
          id: row.id,
          title: title.text,
          fallbackTitle: title.fallbackTitle,
          untitled: title.untitled,
          path:
            path && !(row.kind === "pages" && site.hostPages?.includes(row.model))
              ? publicUrl(site, locale, path, "")
              : "",
          model: modelLabel(row.model, translations),
          shared: state(scopes.get(sharedScope)),
          liveTranslations: site.locales.flatMap((code) => {
            const scope = scopes.get(code);
            return scope?.liveRevision && scope.revision !== null
              ? [{ code, name: names.get(code)!, revision: scope.revision }]
              : [];
          }),
          languages: site.locales.map((code) => ({
            status: state(scopes.get(code)),
            code,
            name: names.get(code)!,
          })),
          publicationStatus: publication.label,
          publication: t(publication.label, {
            live: publication.live,
            total: publication.total,
          }),
        };
      })
      .sort((a, b) => collator.compare(a.title, b.title));
    return { linkTargets: [], selected: null, documentRows };
  }, [
    catalog,
    collection,
    collections,
    entry,
    locale,
    list.translation,
    pageNames,
    t,
    translations,
    uiLanguage,
  ]);

  const signIn = (
    <SignIn
      passwordId="cms-password"
      expired={!!catalog}
      failure={failure}
      maxLength={maxPasswordLength}
      changeInterfaceLanguage={changeInterfaceLanguage}
      brand={brand}
      error={error}
      busy={busy}
      onSubmit={(password) =>
        void run(async () => {
          setFailure(undefined);
          let accepted = false;
          try {
            await post(responses.signedIn, { password }, "/api/cms/auth/password");
            accepted = true;
            clearRecovery();
            await refresh();
          } catch (reason) {
            if (reason instanceof RequestError && reason.status === 401) {
              setFailure(accepted ? "session" : "password");
              return;
            }
            throw reason;
          }
          if (lostRecovery.current) {
            lostRecovery.current = false;
            setError(t("Your previous sign-in ended. The recovery copy was discarded."));
          }
          setLogin(false);
          setSession((value) => value + 1);
        })
      }
    />
  );
  if (login && (!catalog || !entry)) return signIn;
  if (!catalog || !listing)
    return (
      <WorkspaceStatus
        className="cms-root"
        brand={brand}
        error={error}
        description={t("Preparing your workspace and loading the pages and posts you can edit.")}
        onRetry={() => void run(async () => void (await refresh()))}
      />
    );

  const site = catalog.site;
  const postModels = Object.keys(site.posts ?? {});
  const [firstModel] = postModels;
  return (
    <>
      {login && signIn}
      <WorkspaceRoot
        hidden={login}
        className="cms-root cms-workspace"
        sidebar={
          !login && (
            <>
              <WorkspaceBrand brand={brand} />
              <WorkspaceNavigation
                label={t("Collections")}
                current={kind}
                busy={busy}
                onSelect={openCollection}
                groups={kinds
                  .filter((k) => Object.keys(site[k] ?? {}).length)
                  .map((k) => ({
                    key: k,
                    label: t(label(k)),
                    icon: kindIcons[k],
                    href: routeUrl(k, null, locale).href,
                  }))}
              />
              {navigation}
            </>
          )
        }
      >
        <WorkspacePane ref={content} aria-label={t(label(kind))}>
          <WorkspaceHeader>
            {entry && (
              <WorkspaceBreadcrumbs
                label={t("Breadcrumb")}
                disabled={busy}
                parents={[{ label: t(label(kind)), onClick: () => openCollection(kind) }]}
                current={listing.selected!.text}
              />
            )}
            {!login && (
              <AccountMenu
                cmsSession
                changeInterfaceLanguage={changeInterfaceLanguage}
                busy={busy}
                onSignOut={() =>
                  guard(
                    () =>
                      void run(async () => {
                        await post(responses.signedOut, {}, "/api/cms/auth/sign-out");
                        changeList(defaultList, true);
                        setCatalog(null);
                        setLogin(true);
                        navigate(kind, null, locale, "content", true);
                        setDirty(false);
                        notifySignOut("cms");
                      }),
                  )
                }
              />
            )}
          </WorkspaceHeader>
          {catalog.pendingRefreshes?.length > 0 && (
            <WarningAlert
              title={t("Publication updated. Site refresh pending.")}
              description={t("The public site may still show its previous version.")}
            >
              <div className="flex max-h-32 flex-wrap gap-2 overflow-y-auto">
                {catalog.pendingRefreshes.map(({ entryId, locale, title }) => (
                  <Button
                    key={entryId + "/" + (locale ?? "")}
                    size="sm"
                    disabled={busy || login}
                    onClick={() =>
                      void run(async () => {
                        await post(responses.done, {
                          operation: "refresh",
                          scope: { entryId, locale },
                        });
                        await refresh(false);
                      })
                    }
                  >
                    {t("Retry {{scope}} refresh", {
                      scope:
                        title +
                        " / " +
                        (locale ? languageName(locale, uiLanguage) : t("All languages")),
                    })}
                  </Button>
                ))}
              </div>
            </WarningAlert>
          )}
          {error && (
            <WorkspaceError message={error} dismiss={t("Dismiss")} onDismiss={() => setError("")} />
          )}
          {entry ? (
            <DocumentEditor
              publicOrigin={catalog.publicOrigin}
              linkTargets={listing.linkTargets}
              fieldTranslations={translations}
              view={view}
              setView={(tab) => navigate(kind, entry.id, locale, tab)}
              pageName={listing.selected?.pageName}
              key={entry.id}
              suspended={login}
              recoveryEnabled={catalog.draftRecovery === true && !login}
              session={session}
              previewPath={preview}
              row={entry}
              scopes={collection.get(entry.id)!.scopes}
              site={site}
              locale={locale}
              busy={busy || login}
              leaving={leaving !== null}
              setBusy={setBusy}
              setDirty={setDirty}
              changeLocale={(next) =>
                guard(() => {
                  setDirty(false);
                  navigate(kind, entry.id, next, view);
                })
              }
              guard={guard}
              report={report}
              clearError={() => setError("")}
              onDraftSaved={(scope, draft) =>
                setCatalog(
                  (current) =>
                    current && {
                      ...current,
                      entries: recordSavedDraft(current.entries, entry.id, scope, draft),
                    },
                )
              }
              refresh={() => refresh(false)}
            />
          ) : (
            <CollectionTable
              key={kind}
              busy={busy}
              onUnpublish={(entryId, locale, revision) =>
                void run(async () => {
                  try {
                    await post(responses.published, {
                      operation: "unpublish",
                      scope: { entryId, locale },
                      revision,
                    });
                  } finally {
                    await refresh();
                  }
                })
              }
              onDelete={(id) =>
                void run(async () => {
                  await post(responses.deleted, {
                    operation: "deletePost",
                    entryId: id,
                  });
                  await refresh();
                })
              }
              list={list}
              onChange={changeList}
              kind={kind}
              locale={locale}
              locales={site.locales}
              changeLanguage={(next) => {
                navigate(kind, null, next);
                changeList({ ...list, page: 1 }, true);
              }}
              data={listing.documentRows}
              showModel={kind === "posts" && postModels.length > 1}
              onOpen={(id, view) => {
                navigate(kind, id, locale, view);
              }}
            >
              {kind === "posts" && (
                <TableToolbarActions>
                  <LibraryDialog view="trash" locale={locale} refresh={refresh} disabled={busy} />
                  {postModels.length > 1 ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<Button data-grow="" disabled={busy} />}>
                        <PlusIcon />
                        {t("Create Post")}
                        <ChevronDownIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel>{t("Post type")}</DropdownMenuLabel>
                          {postModels.map((model) => (
                            <DropdownMenuItem key={model} onClick={() => create(model)}>
                              {modelLabel(model, translations)}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <Button
                      data-grow=""
                      disabled={busy || !firstModel}
                      onClick={() => firstModel && create(firstModel)}
                    >
                      {busy ? <Spinner /> : <PlusIcon />}
                      {t("Create Post")}
                    </Button>
                  )}
                </TableToolbarActions>
              )}
            </CollectionTable>
          )}
        </WorkspacePane>
        <DiscardDialog
          open={leaving !== null}
          onKeepEditing={() => setLeaving(null)}
          onDiscard={() => {
            const action = leaving;
            setLeaving(null);
            action?.();
          }}
        />
      </WorkspaceRoot>
    </>
  );
}
