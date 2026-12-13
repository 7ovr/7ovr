"use client";
import { useAdminLanguage } from "@/admin/i18n";
import { StatePanel } from "@/admin/state-panel";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  fieldValue,
  changedFields,
  mergeDraft,
  setValue,
  type Difference,
} from "@/admin/merge-draft";
import { cn } from "cn";
import {
  EyeIcon,
  EyeOffIcon,
  HistoryIcon,
  LinkIcon,
  LockKeyholeIcon,
  EllipsisIcon,
  PencilLineIcon,
  SaveIcon,
  SearchIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react";
import { Button } from "@/admin/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/admin/ui/alert-dialog";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/admin/ui/card";
import { FieldSections } from "@/admin/field-sections";
import { InlineCode } from "@/admin/inline-copy";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/admin/ui/input-group";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
} from "@/admin/ui/dropdown-menu";
import { Spinner } from "@/admin/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/admin/ui/tabs";
import { FieldShell, fieldId } from "@/admin/content-field";
import { LanguageSelect } from "@/admin/language-select";
import { PublicationHistory } from "@/admin/publication-history";
import { PreviewPanel } from "@/admin/preview-panel";
import { previewSource } from "@/admin/preview";
import { StructuredField } from "@/admin/structured-field";
import type { LinkTarget } from "@/admin/link-input";
import { SeoSection } from "@/admin/seo-section";
import { StatusBadge } from "@/admin/status-badge";
import { Badge } from "@/admin/ui/badge";
import {
  api,
  endpoint,
  label,
  languageName,
  message,
  post,
  RequestError,
  sharedScope,
  state,
  type Row,
} from "@/admin/client";
import { publicUrl, seoFields } from "@/admin/seo";
import { fieldLabel } from "@/admin/client";
import type { Draft, Publication, Snapshot } from "@/postgres/index";
import type { Fields, SiteConfig } from "@/schema";

export type DocumentView = "content" | "seo" | "preview" | "history";

export interface DocumentEditorProps {
  linkTargets: readonly LinkTarget[];
  fieldTranslations: Readonly<Record<string, string>> | undefined;
  view: DocumentView;
  setView: (view: DocumentView) => void;
  pageName: string | undefined;
  session: number;
  row: Row;
  site: SiteConfig;
  scopes: ReadonlyMap<string, Row>;
  locale: string;
  previewPath: string | null;
  busy: boolean;
  leaving: boolean;
  setBusy: (value: boolean) => void;
  setDirty: (value: boolean) => void;
  changeLocale: (locale: string) => void;
  guard: (action: () => void) => void;
  report: (error: unknown) => void;
  clearError: () => void;
  refresh: () => Promise<unknown>;
}

interface ScopeEditorProps extends DocumentEditorProps {
  fields: Fields;
  sections: Record<ScopeKey, string | null>;
  selectSection: (scope: ScopeKey, section: string) => void;
}

type ScopeKey = "local" | "shared";
type Drafts = Record<ScopeKey, Draft | null>;
type Pending =
  | "save"
  | "publish"
  | "publish-shared"
  | "restore"
  | "upload"
  | "refresh"
  | "unpublish"
  | null;
type TabMark = "error" | "dirty" | null;

const emptyDraft: Draft = { revision: 0, path: null, content: {} };

function normalized(draft: Draft): Draft {
  const content = Object.fromEntries(
    Object.entries(draft.content).filter(([, value]) => value !== "" && value !== null),
  );
  return { revision: draft.revision, path: draft.path || null, content };
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function missingFields(fields: Fields, names: string[], content: Draft["content"]) {
  return names.filter((name) => {
    if (!fields[name]?.required) return false;
    const value = content[name];
    return value === undefined || (typeof value === "string" && !value.trim());
  });
}

function fieldErrorFor(error: unknown): [string, string] | null {
  if (!(error instanceof RequestError)) return null;
  const url = /^Invalid URL: (.+)$/.exec(error.message);
  if (url?.[1]) return [url[1], "Enter a web address, a site path, or a fragment."];
  const required = /^Missing required field: (.+)$/.exec(error.message);
  const arrayLength = /^Invalid array length: (.+)$/.exec(error.message);
  if (arrayLength?.[1]) return [arrayLength[1], "Check the number of items."];
  if (required?.[1]) return [required[1], "Required to publish."];
  const alt = /^Missing image alt text: (.+)$/.exec(error.message);
  if (alt?.[1]) return [alt[1], "Add alt text or mark the image as decorative."];
  if (error.message === "Missing publication path") return ["path", "Add a path to publish."];
  if (/URL is already published|Reserved|Path collides|Public path collision/.test(error.message))
    return ["path", error.message];
  return null;
}

function TabMarker({ mark }: { mark: TabMark }) {
  const { t } = useAdminLanguage();
  if (!mark) return null;
  return (
    <>
      <span className="sr-only">
        {", " + (mark === "error" ? t("Needs attention") : t("Unsaved changes"))}
      </span>
      <span
        aria-hidden="true"
        data-mark={mark}
        className={cn(
          "size-1.5",
          mark === "error" ? "rotate-45 bg-destructive" : "rounded-full bg-warning",
        )}
      />
    </>
  );
}

function translateFields(fields: Fields, copy: Readonly<Record<string, string>>): Fields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => {
      const label = copy[field.label ?? fieldLabel(key)];
      return [
        key,
        {
          ...field,
          ...(label !== undefined && { label }),
          ...(field.help && { help: copy[field.help] ?? field.help }),
          ...(field.type === "select" && {
            options: field.options.map((option) => ({
              ...option,
              label: copy[option.label] ?? option.label,
            })),
          }),
          ...((field.type === "group" || field.type === "array") && {
            fields: translateFields(field.fields, copy),
          }),
        },
      ];
    }),
  );
}

export function DocumentEditor(props: DocumentEditorProps) {
  const { t } = useAdminLanguage();
  const [sections, setSections] = useState<Record<ScopeKey, string | null>>({
    local: null,
    shared: null,
  });
  const definitions = props.site[props.row.kind]?.[props.row.model];
  const fields = useMemo(
    () =>
      definitions && props.fieldTranslations
        ? translateFields(definitions, props.fieldTranslations)
        : definitions,
    [definitions, props.fieldTranslations],
  );
  if (!fields)
    return (
      <div className="p-6">
        <StatePanel
          role="alert"
          title={t("This model is missing from the site configuration.")}
        ></StatePanel>
      </div>
    );
  return (
    <ScopeEditor
      key={props.locale}
      {...props}
      fields={fields}
      sections={sections}
      selectSection={(scope, section) =>
        setSections((current) => ({ ...current, [scope]: section }))
      }
    />
  );
}

function ScopeEditor(props: ScopeEditorProps) {
  const { t, uiLanguage } = useAdminLanguage();
  const { row, site, fields, locale, view, setView } = props;
  const language = languageName(locale, uiLanguage);
  const entries = Object.entries(fields);
  const localizedNames = entries.filter(([, field]) => field.localized).map(([name]) => name);
  const hostPage = row.kind === "pages" && site.hostPages?.includes(row.model);
  const seo = seoFields(fields);
  const localNames = localizedNames.filter((name) => !seo.some((key) => key === name));
  const sharedNames = entries.filter(([, field]) => !field.localized).map(([name]) => name);
  const hasShared = sharedNames.length > 0;
  const tabOf = (name: string): DocumentView =>
    seo.some((key) => key === name) || (name === "path" && view === "seo") ? "seo" : "content";
  const scopeFor = (key: ScopeKey) => ({
    entryId: row.id,
    locale: key === "local" ? locale : null,
  });
  const queryFor = (key: ScopeKey) =>
    new URLSearchParams({ entryId: row.id, locale: key === "local" ? locale : "" }).toString();
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [baseline, setBaseline] = useState<Drafts>({ local: null, shared: null });
  const [draftAttempt, setDraftAttempt] = useState(0);
  const [draftError, setDraftError] = useState("");
  const [historyScope, setHistoryScope] = useState<ScopeKey>("local");
  const [differences, setDifferences] = useState<(Difference & { scope: ScopeKey })[]>([]);
  const [saved, setSaved] = useState(0);
  const [tabError, setTabError] = useState("");
  const [tabAttempt, setTabAttempt] = useState(0);
  const [history, setHistory] = useState<Publication[] | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null | undefined>(undefined);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pathDialogOpen, setPathDialogOpen] = useState(false);
  const [pendingPath, setPendingPath] = useState("");
  const [publishScope, setPublishScope] = useState<ScopeKey | null>(null);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const running = useRef(false);
  const [uploading, setUploading] = useState("");

  useEffect(() => {
    let active = true;
    setDraftError("");
    Promise.all([
      api<Draft | null>(endpoint + "?view=draft&" + queryFor("local")),
      hasShared
        ? api<Draft | null>(endpoint + "?view=draft&" + queryFor("shared"))
        : Promise.resolve(null),
    ])
      .then(([local, shared]) => {
        if (!active) return;
        const loaded = {
          local: normalized(local ?? emptyDraft),
          shared: hasShared ? normalized(shared ?? emptyDraft) : null,
        };
        if (
          drafts &&
          (loaded.local.revision !== baseline.local?.revision ||
            loaded.shared?.revision !== baseline.shared?.revision)
        )
          setConflict(true);
        if (!drafts) {
          setDrafts(loaded);
          setBaseline(loaded);
        }
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof RequestError && error.status === 401) props.report(error);
        else setDraftError(message(error));
      });
    return () => {
      active = false;
    };
  }, [props.session, draftAttempt]);

  useEffect(() => {
    if (view !== "history") return;
    let active = true;
    setTabError("");
    setHistory(null);
    api<Publication[]>(endpoint + "?view=history&" + queryFor(historyScope))
      .then((items) => active && setHistory(items))
      .catch((error) => {
        if (!active) return;
        if (error instanceof RequestError && error.status === 401) props.report(error);
        else setTabError(message(error));
      });
    return () => {
      active = false;
    };
  }, [view, saved, historyScope, props.session, tabAttempt]);

  useEffect(() => {
    if (view !== "preview" || props.previewPath) return;
    let active = true;
    setTabError("");
    setSnapshot(undefined);
    api<Snapshot | null>(endpoint + "?view=preview&" + queryFor("local"))
      .then((value) => active && setSnapshot(value))
      .catch((error) => {
        if (!active) return;
        if (error instanceof RequestError && error.status === 401) props.report(error);
        else setTabError(message(error));
      });
    return () => {
      active = false;
    };
  }, [view, saved, historyScope, props.session, tabAttempt]);

  useEffect(() => {
    if (!focusTarget || view !== tabOf(focusTarget)) return;
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById(fieldId(focusTarget));
      for (let node = target?.parentElement; node; node = node.parentElement)
        if (node instanceof HTMLDetailsElement) node.open = true;
      target?.focus();
      setFocusTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTarget, view, drafts !== null]);

  const localChanges = useMemo(
    () => changedFields(drafts?.local, baseline.local),
    [drafts?.local, baseline.local],
  );
  const sharedChanges = useMemo(
    () => changedFields(drafts?.shared, baseline.shared),
    [drafts?.shared, baseline.shared],
  );
  const localDirty = localChanges.length > 0;
  const sharedDirty = sharedChanges.length > 0;
  const dirty = localDirty || sharedDirty;
  useEffect(() => props.setDirty(dirty), [dirty]);
  useEffect(() => () => props.setDirty(false), []);

  const rowFor = (scope: string) => props.scopes.get(scope);
  const localState = state(rowFor(locale));
  const sharedState = state(rowFor(sharedScope));
  const canPublish =
    Boolean(drafts) &&
    ((hostPage && localState === "Not started") ||
      localDirty ||
      localState === "Draft" ||
      localState === "Changed");
  const canPublishShared =
    hasShared &&
    Boolean(drafts) &&
    (sharedDirty || sharedState === "Draft" || sharedState === "Changed");

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (
          !pathDialogOpen &&
          !publishScope &&
          !props.leaving &&
          dirty &&
          !props.busy &&
          !conflict &&
          !differences.length
        )
          save();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function focusField(name: string) {
    const [first = ""] = name.split(".", 1);
    const field = fields[Object.hasOwn(fields, name) ? name : first];
    if (name !== "path" && field && tabOf(name) === "content")
      props.selectSection(field.localized ? "local" : "shared", field.section ?? t("General"));
    if (name === "path" && view === "seo" && row.kind === "posts") {
      setPendingPath(drafts?.local?.path ?? "");
      setPathDialogOpen(true);
    }
    if (view !== tabOf(name)) setView(tabOf(name));
    setFocusTarget(name);
  }

  function markFor(tab: DocumentView): TabMark {
    if (Object.keys(errors).some((name) => tabOf(name) === tab)) return "error";
    const changes = tab === "content" ? [...localChanges, ...sharedChanges] : localChanges;
    return changes.some((name) => tabOf(name) === tab) ? "dirty" : null;
  }

  function edit(key: ScopeKey, name: string, value: unknown) {
    setDrafts((current) => {
      const draft = current?.[key];
      if (!current || !draft) return current;
      return { ...current, [key]: setValue(draft, name, value === "" ? undefined : value, fields) };
    });
    setErrors(({ [name]: _cleared, ...rest }) => rest);
    setNotice("");
  }

  function editPath(value: string) {
    setDrafts((current) =>
      current?.local ? { ...current, local: { ...current.local, path: value || null } } : current,
    );
    setErrors(({ path: _cleared, ...rest }) => rest);
    setNotice("");
  }

  async function run(kind: Pending, action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    props.clearError();
    props.setBusy(true);
    setPending(kind);
    setNotice("");
    try {
      await action();
    } catch (error) {
      const fieldError = fieldErrorFor(error);
      if (fieldError) {
        setErrors((current) => ({ ...current, [fieldError[0]]: fieldError[1] }));
        setNotice(t("Fix the highlighted fields."));
        focusField(fieldError[0]);
      } else if (error instanceof RequestError && error.status === 409) setConflict(true);
      else props.report(error);
    } finally {
      running.current = false;
      setPending(null);
      props.setBusy(false);
    }
  }

  async function persist(current: Drafts, pendingEmptyLocal = false) {
    let next = current;
    for (const key of ["shared", "local"] as const) {
      const draft = next[key];
      if (!draft) continue;
      const firstHostPublication =
        pendingEmptyLocal && hostPage && key === "local" && !draft.revision;
      const changed = key === "local" ? localDirty : sharedDirty;
      if (!firstHostPublication && (!changed || draft === baseline[key])) continue;
      const revision = await post<number>({
        operation: "save",
        scope: scopeFor(key),
        revision: draft.revision,
        snapshot: { content: draft.content, path: key === "local" ? draft.path : null },
      });
      const stored = { ...draft, revision };
      next = { ...next, [key]: stored };
      setBaseline((value) => ({ ...value, [key]: stored }));
      setDrafts((value) =>
        value?.[key] ? { ...value, [key]: { ...value[key]!, revision } } : value,
      );
    }
    return next;
  }

  function validate(key: ScopeKey) {
    const draft = drafts?.[key];
    if (!draft) return false;
    const found: Record<string, string> = {};
    for (const name of missingFields(
      fields,
      key === "local" ? localizedNames : sharedNames,
      draft.content,
    ))
      found[name] = t("Required to publish.");
    if (!hostPage && key === "local" && !draft.path) found.path = t("Add a path to publish.");
    const invalid = Object.keys(found);
    const [first] = invalid;
    if (first === undefined) return true;
    setErrors(found);
    setNotice(t("Fill in the highlighted fields to publish."));
    focusField(invalid.find((name) => tabOf(name) === view) ?? first);
    return false;
  }

  function save() {
    if (!drafts || conflict || differences.length) return;
    void run("save", async () => {
      await persist(drafts);
      setSaved((value) => value + 1);
      setNotice(t("Draft saved"));
      await props.refresh();
    });
  }

  function publish() {
    if (!drafts || !validate("local")) return;
    void run("publish", async () => {
      const next = await persist(drafts, true);
      const result = await post<number | { revision: number; refreshPending: true }>({
        operation: "publish",
        scope: scopeFor("local"),
        revision: next.local!.revision,
      });
      const revision = typeof result === "number" ? result : result.revision;
      setBaseline((value) => ({ ...value, local: { ...value.local!, revision } }));
      setDrafts((value) =>
        value?.local ? { ...value, local: { ...value.local, revision } } : value,
      );
      setSaved((value) => value + 1);
      setNotice(t("Published in {{language}}", { language }));
      await props.refresh();
    });
  }

  function publishShared() {
    if (!drafts?.shared || !validate("shared")) return;
    void run("publish-shared", async () => {
      const next = await persist({ local: baseline.local, shared: drafts.shared });
      const result = await post<number | { revision: number; refreshPending: true }>({
        operation: "publish",
        scope: scopeFor("shared"),
        revision: next.shared!.revision,
      });
      const revision = typeof result === "number" ? result : result.revision;
      setBaseline((value) => ({ ...value, shared: { ...value.shared!, revision } }));
      setDrafts((value) =>
        value?.shared ? { ...value, shared: { ...value.shared, revision } } : value,
      );
      setSaved((value) => value + 1);
      setNotice(t("Shared fields published to every language"));
      await props.refresh();
    });
  }

  function upload(key: ScopeKey, name: string, file: File) {
    if (props.busy || running.current) return;
    const replacing = fieldValue(drafts?.[key]?.content ?? {}, name);
    setUploading(name);
    void run("upload", async () => {
      try {
        const result = await api<{ id: string }>(
          endpoint + "?operation=upload&filename=" + encodeURIComponent(file.name),
          {
            method: "POST",
            body: file,
          },
        );
        setDrafts((current) => {
          const draft = current?.[key];
          if (!current || !draft) return current;
          const image = fieldValue(draft.content, name);
          if (
            replacing &&
            typeof replacing === "object" &&
            "id" in replacing &&
            (!image || typeof image !== "object" || !("id" in image) || image.id !== replacing.id)
          )
            return current;
          return {
            ...current,
            [key]: setValue(
              draft,
              name,
              {
                ...(typeof image === "object" ? image : { alt: "" }),
                id: result.id,
              },
              fields,
            ),
          };
        });
        setErrors(({ [name]: _cleared, ...rest }) => rest);
      } finally {
        setUploading("");
      }
    });
  }

  function discard() {
    props.guard(() => {
      setDrafts(baseline);
      setErrors({});
      setNotice(t("Changes discarded"));
    });
  }

  function reconcile(keep: boolean) {
    if (!drafts) return;
    const action = () =>
      void run("refresh", async () => {
        const latest = { ...baseline },
          merged = { ...drafts };
        const overlaps: (Difference & { scope: ScopeKey })[] = [];
        for (const scope of ["local", "shared"] as const) {
          if (!drafts[scope] || !baseline[scope]) continue;
          const remote = normalized(
            (await api<Draft | null>(endpoint + "?view=draft&" + queryFor(scope))) ?? emptyDraft,
          );
          latest[scope] = remote;
          const result = mergeDraft(baseline[scope]!, drafts[scope]!, remote, fields);
          merged[scope] = keep ? result.merged : remote;
          if (keep) overlaps.push(...result.differences.map((d) => ({ ...d, scope })));
        }
        setBaseline(latest);
        setDrafts(merged);
        setDifferences(overlaps);
        setConflict(false);
        setErrors({});
        setNotice(keep ? t("Latest draft loaded. Review your edits.") : t("Latest draft loaded."));
        await props.refresh();
      });
    if (keep) action();
    else props.guard(action);
  }
  function resolveDifference(d: Difference & { scope: ScopeKey }, value: unknown) {
    setDrafts(
      (current) =>
        current && { ...current, [d.scope]: setValue(current[d.scope]!, d.field, value, fields) },
    );
    setDifferences((current) => current.filter((item) => item !== d));
  }
  function unpublish() {
    if (
      !drafts?.local ||
      !window.confirm(
        t("Unpublish the {{language}} translation? Its draft and history will be kept.", {
          language,
        }),
      )
    )
      return;
    void run("unpublish", async () => {
      const result = await post<number | { revision: number; refreshPending: true }>({
        operation: "unpublish",
        scope: scopeFor("local"),
        revision: drafts.local!.revision,
      });
      const revision = typeof result === "number" ? result : result.revision;
      setBaseline((current) => ({ ...current, local: { ...current.local!, revision } }));
      setDrafts((current) => current && { ...current, local: { ...current.local!, revision } });
      setSaved((value) => value + 1);
      setNotice(t("Unpublished in {{language}}", { language }));
      await props.refresh();
    });
  }

  function restore(item: Publication) {
    props.guard(
      () =>
        void run("restore", async () => {
          const revision = await post<number>({
            operation: "restore",
            scope: scopeFor(historyScope),
            revision: drafts![historyScope]!.revision,
            publication: item.revision,
          });
          const restored = normalized({
            ...item,
            path: row.kind === "pages" ? (baseline[historyScope]?.path ?? null) : item.path,
            revision,
          });
          setDrafts((value) => (value ? { ...value, [historyScope]: restored } : value));
          setBaseline((value) => ({ ...value, [historyScope]: restored }));
          setSaved((value) => value + 1);
          setView("content");
          setNotice(t("Restored version {{revision}} to draft", { revision: item.revision }));
          await props.refresh();
        }),
    );
  }

  const loading = !drafts;
  const local = drafts?.local ?? {
    ...emptyDraft,
    revision: rowFor(locale)?.revision ?? 0,
    path: rowFor(locale)?.path ?? null,
  };
  const title =
    props.pageName ||
    text(local?.content.title) ||
    text(drafts?.shared?.content.title) ||
    rowFor(locale)?.title ||
    t("Untitled {{model}}", { model: label(row.model).toLowerCase() });
  const prefixed = site.prefixDefaultLocale || locale !== site.defaultLocale;
  const origin = typeof window === "undefined" ? "https://example.com" : window.location.origin;
  const statusText = loading
    ? t("Loading document")
    : pending === "save"
      ? t("Saving…")
      : pending === "publish" || pending === "publish-shared"
        ? t("Publishing…")
        : notice ||
          (dirty
            ? t("Unsaved changes")
            : local?.revision
              ? t("All changes saved")
              : t("Not saved yet"));
  const statusTone =
    Object.keys(errors).length > 0 ? "bg-destructive" : dirty ? "bg-warning" : "bg-success";
  const blocked = loading || conflict || differences.length > 0;
  const documentActions = [
    ...(dirty ? [{ label: t("Discard changes"), icon: Undo2Icon, run: discard }] : []),
    ...(row.kind === "posts" && rowFor(locale)?.liveRevision
      ? [{ label: t("Unpublish {{language}}", { language }), icon: EyeOffIcon, run: unpublish }]
      : []),
  ];
  const editLocked = loading || (props.busy && pending !== "upload") || differences.length > 0;
  const saveStatus = (
    <Badge
      role="status"
      data-loading={loading || undefined}
      variant="secondary"
      className="cms-save-status gap-1.5 font-normal"
    >
      {loading || pending ? (
        <Spinner />
      ) : (
        <span aria-hidden="true" className={cn("size-1.5 rounded-full", statusTone)} />
      )}
      {statusText}
    </Badge>
  );
  const tabFailure = tabError && (
    <StatePanel role="alert" title={t("Could not load this view")} description={t(tabError)}>
      <Button size="sm" onClick={() => setTabAttempt((value) => value + 1)}>
        {t("Retry")}
      </Button>
    </StatePanel>
  );
  if (draftError)
    return (
      <StatePanel role="alert" title={t("Could not load this draft")} description={t(draftError)}>
        <Button
          onClick={() => {
            setDraftError("");
            setDraftAttempt((value) => value + 1);
          }}
        >
          {t("Retry")}
        </Button>
      </StatePanel>
    );

  const renderPath = (value: string, change: (value: string) => void) => (
    <FieldShell
      name="path"
      title={t("Path")}
      required
      error={value === (local.path ?? "") ? errors.path : undefined}
      description={
        value.trim() ? (
          <>
            {t("After publishing, open this page at")}{" "}
            <InlineCode>{publicUrl(site, locale, value, origin)}</InlineCode>.
          </>
        ) : (
          t("Enter a path to see the public address.")
        )
      }
    >
      <InputGroup>
        <InputGroupAddon>
          {row.kind === "pages" ? (
            <LockKeyholeIcon aria-hidden="true" />
          ) : (
            <LinkIcon aria-hidden="true" />
          )}
          {prefixed && <span className="font-mono text-xs">/{locale}</span>}
        </InputGroupAddon>
        <InputGroupInput
          id={fieldId("path")}
          aria-describedby={fieldId("path") + "-help"}
          aria-required
          aria-invalid={errors.path ? true : undefined}
          disabled={editLocked || row.kind === "pages"}
          value={value}
          placeholder="/"
          onChange={(event) => change(event.target.value)}
        />
      </InputGroup>
    </FieldShell>
  );
  const renderField = (scope: ScopeKey, name: string) => {
    const field = fields[name];
    if (!field) return null;
    return (
      <StructuredField
        linkTargets={props.linkTargets}
        key={name}
        name={name}
        field={field}
        content={drafts?.[scope]?.content ?? {}}
        disabled={editLocked}
        loading={loading}
        errors={errors}
        uploading={uploading}
        onUpload={(path, file) => upload(scope, path, file)}
        onChange={(path, value) => edit(scope, path, value)}
      />
    );
  };
  const renderLocalField = (name: string) => renderField("local", name);
  const sharedFields = hasShared && (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("Shared fields")}</h2>
        </CardTitle>
        <CardDescription>
          {t("One value for every language. Publishing them updates all live translations.")}
        </CardDescription>
        <CardAction className="col-span-full col-start-1 row-start-auto flex flex-wrap items-center justify-self-start gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-self-end">
          {row.kind === "posts" && <StatusBadge status={sharedState} />}
          <Button
            size="sm"
            disabled={props.busy || blocked || !canPublishShared}
            onClick={() => validate("shared") && setPublishScope("shared")}
          >
            {pending === "publish-shared" ? <Spinner /> : <SendIcon />}
            {t("Publish shared fields")}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <fieldset disabled={editLocked} className="contents">
          <FieldSections
            fields={fields}
            names={sharedNames}
            changes={sharedChanges}
            errors={errors}
            scope="shared"
            selected={props.sections.shared}
            titles={props.fieldTranslations}
            onSelect={(section) => props.selectSection("shared", section)}
          >
            {(name) => renderField("shared", name)}
          </FieldSections>
        </fieldset>
      </CardContent>
    </Card>
  );
  return (
    <Tabs
      value={view}
      onValueChange={(next) => setView(next as DocumentView)}
      className="gap-0 xl:min-h-0 xl:flex-1"
    >
      <div className="sticky top-12 z-20 shrink-0 bg-background">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2">
          <div className="flex flex-wrap items-center gap-3">
            <LanguageSelect
              locales={site.locales}
              value={locale}
              disabled={props.busy}
              onChange={props.changeLocale}
            />
            <h1 className="min-w-0 wrap-anywhere text-document-title">{title}</h1>
          </div>
          {row.kind === "posts" && <StatusBadge status={localState} />}
        </header>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2">
          <div className="min-w-0 max-w-full overflow-x-auto overflow-y-hidden">
            <TabsList activateOnFocus={false} aria-label={t("Document views")} className="gap-0.5">
              <TabsTrigger value="content" className="flex-none px-2 sm:px-3">
                <PencilLineIcon aria-hidden="true" />
                {t("Content")}
                <TabMarker mark={markFor("content")} />
              </TabsTrigger>
              {seo.length > 0 && (
                <TabsTrigger value="seo" className="flex-none px-2 sm:px-3">
                  <SearchIcon aria-hidden="true" />
                  SEO
                  <TabMarker mark={markFor("seo")} />
                </TabsTrigger>
              )}
              <TabsTrigger value="preview" className="flex-none px-2 sm:px-3">
                <EyeIcon aria-hidden="true" />
                {t("Preview")}
              </TabsTrigger>
              <TabsTrigger value="history" className="flex-none px-2 sm:px-3">
                <HistoryIcon aria-hidden="true" />
                {t("History")}
              </TabsTrigger>
            </TabsList>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(view === "preview" || view === "history") && saveStatus}
            {documentActions.map(({ label, icon: Icon, run }) => (
              <Button
                key={label}
                className="hidden md:inline-flex"
                variant="destructive"
                disabled={props.busy || blocked}
                onClick={run}
              >
                <Icon aria-hidden="true" />
                {label}
              </Button>
            ))}
            {documentActions.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      variant="ghost"
                      className="md:hidden"
                      aria-label={t("More document actions")}
                      disabled={props.busy}
                    />
                  }
                >
                  <EllipsisIcon />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuGroup>
                    {documentActions.map(({ label, icon: Icon, run }) => (
                      <DropdownMenuItem
                        key={label}
                        variant="destructive"
                        disabled={props.busy || blocked}
                        onClick={run}
                      >
                        <Icon aria-hidden="true" />
                        {label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <Button variant="secondary" disabled={props.busy || blocked || !dirty} onClick={save}>
              {pending === "save" ? <Spinner /> : <SaveIcon />}
              {t("Save")}
            </Button>
            <Button
              disabled={props.busy || blocked || !canPublish}
              onClick={() => validate("local") && setPublishScope("local")}
            >
              {pending === "publish" ? <Spinner /> : <SendIcon />}
              {t("Publish")}
            </Button>
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4 xl:min-h-0 xl:flex-1">
        {conflict && (
          <StatePanel
            role="alert"
            title={t("Another editor changed this draft.")}
            description={t("Review the latest draft and reapply your edits, or discard them.")}
          >
            <div className="col-span-full flex flex-wrap gap-2">
              <Button size="sm" disabled={props.busy} onClick={() => reconcile(true)}>
                {t("Keep my changes")}
              </Button>
              <Button
                size="sm"
                disabled={props.busy}
                variant="secondary"
                onClick={() => reconcile(false)}
              >
                {t("Reload draft")}
              </Button>
            </div>
          </StatePanel>
        )}
        {differences.map((d) => (
          <StatePanel
            key={JSON.stringify([d.scope, d.field])}
            role="alert"
            title={t("Resolve {{scope}} {{field}}", {
              scope: d.scope === "shared" ? t("Shared fields") : language,
              field: d.field ? (fields[d.field]?.label ?? label(d.field)) : t("Path"),
            })}
            description={t("Both editors changed this value.")}
          >
            <div className="col-span-full grid gap-2">
              {(
                [
                  ["Keep mine", d.mine],
                  ["Use latest", d.latest],
                ] as const
              ).map(([action, value]) => (
                <div key={action} className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant={action === "Keep mine" ? "default" : "secondary"}
                    onClick={() => resolveDifference(d, value)}
                  >
                    {t(action)}
                  </Button>
                  <span className="break-all">
                    {typeof value === "string" ? value : (JSON.stringify(value) ?? t("(empty)"))}
                  </span>
                </div>
              ))}
            </div>
          </StatePanel>
        ))}
        <TabsContent value="content" className="mt-0 xl:min-h-0">
          <div className="grid items-stretch lg:grid-cols-[minmax(0,1fr)_17rem] xl:h-full xl:grid-rows-[minmax(0,1fr)]">
            <div className="flex min-h-0 min-w-0 flex-col px-4 py-6 md:px-8 xl:p-0">
              <FieldSections
                disabled={editLocked}
                loading={loading}
                footer={sharedFields}
                empty={<StatePanel title={t("No translated content fields")} />}
                fields={fields}
                names={localNames}
                changes={localChanges}
                errors={errors}
                scope="local"
                status={saveStatus}
                selected={props.sections.local}
                titles={props.fieldTranslations}
                onSelect={(section) => props.selectSection("local", section)}
              >
                {renderLocalField}
              </FieldSections>
            </div>
            <aside
              aria-label={t("Publication details")}
              className="flex min-w-0 flex-col border-t lg:border-t-0 lg:border-l"
            >
              <h2 className="border-b p-3 font-semibold">{t("Publication details")}</h2>
              <dl className="mb-3 divide-y border-b text-sm">
                <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{t("Model")}</dt>
                  <dd className="min-w-0 text-right font-mono wrap-anywhere">
                    {props.fieldTranslations?.[label(row.model)] ?? label(row.model)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{t("Revision")}</dt>
                  <dd className="tabular-nums">{local.revision}</dd>
                </div>
              </dl>
              {!hostPage && <div className="px-3">{renderPath(local.path ?? "", editPath)}</div>}
            </aside>
          </div>
        </TabsContent>
        {seo.length > 0 && (
          <TabsContent value="seo" className="min-w-0 xl:min-h-0 xl:overflow-y-auto">
            <SeoSection
              status={saveStatus}
              loading={loading}
              fields={fields}
              names={seo.filter((name) => name !== "seoImage")}
              imageField={seo.includes("seoImage") && renderLocalField("seoImage")}
              errors={errors}
              disabled={editLocked}
              site={site}
              origin={origin}
              locale={locale}
              path={local.path}
              title={text(local.content.title) || text(drafts?.shared?.content.title)}
              seoTitle={text(local.content.seoTitle)}
              seoDescription={text(local.content.seoDescription)}
              onChange={(name, value) => edit("local", name, value)}
              onEditPath={row.kind === "posts" ? () => focusField("path") : undefined}
              showPath={!hostPage}
            />
          </TabsContent>
        )}
        <TabsContent value="preview" className="min-w-0 xl:min-h-0 xl:overflow-y-auto">
          <PreviewPanel
            loading={loading}
            failure={props.previewPath ? null : tabFailure}
            language={language}
            publicUrl={
              hostPage
                ? label(row.model)
                : publicUrl(site, locale, baseline.local?.path ?? null, origin)
            }
            source={props.previewPath ? previewSource(props.previewPath, row.id, locale) : null}
            snapshot={snapshot}
            version={saved}
            hasDraft={Boolean(baseline.local?.revision)}
            dirty={dirty}
            busy={props.busy}
            saving={pending === "save"}
            onSave={save}
          />
        </TabsContent>
        <TabsContent value="history" className="min-w-0 xl:min-h-0 xl:overflow-hidden">
          <PublicationHistory
            key={historyScope}
            versions={history}
            pathLocked={row.kind === "pages"}
            draft={drafts?.[historyScope] ?? null}
            fields={fields}
            liveRevision={rowFor(historyScope === "local" ? locale : sharedScope)?.liveRevision}
            disabled={props.busy || blocked}
            failure={tabFailure}
            scope={historyScope === "local" ? language : t("Shared fields")}
            scopePicker={
              hasShared && (
                <div className="flex flex-wrap gap-2">
                  {(["local", "shared"] as const).map((key) => (
                    <Button
                      key={key}
                      variant={historyScope === key ? "default" : "ghost"}
                      aria-pressed={historyScope === key}
                      onClick={() => {
                        if (key !== historyScope) {
                          setHistory(null);
                          setHistoryScope(key);
                        }
                      }}
                    >
                      {key === "local" ? language : t("Shared fields")}
                    </Button>
                  ))}
                </div>
              )
            }
            onRestore={restore}
          />
        </TabsContent>
      </div>
      <AlertDialog open={pathDialogOpen} onOpenChange={setPathDialogOpen}>
        <AlertDialogContent
          role="dialog"
          initialFocus={() => document.getElementById(fieldId("path"))}
          finalFocus={() => document.getElementById("cms-edit-page-url")}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Edit URL")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Set the path for the {{language}} draft.", { language })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!pendingPath.trim() || editLocked) return;
              editPath(pendingPath);
              setPathDialogOpen(false);
            }}
          >
            {renderPath(pendingPath, setPendingPath)}
            <AlertDialogFooter>
              <AlertDialogCancel type="button">{t("Cancel")}</AlertDialogCancel>
              <AlertDialogAction type="submit" disabled={editLocked || !pendingPath.trim()}>
                {t("Apply")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={publishScope !== null}
        onOpenChange={(open) => {
          if (!open) setPublishScope(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("Are you sure you want to publish “{{title}}”?", { title })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {publishScope === "shared"
                ? t("The shared fields will go live across all published translations.")
                : t("The {{language}} draft will go live on your site.", { language })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={props.busy || blocked}
              onClick={() => {
                setPublishScope(null);
                if (publishScope === "shared") publishShared();
                if (publishScope === "local") publish();
              }}
            >
              {t("Publish")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Tabs>
  );
}
