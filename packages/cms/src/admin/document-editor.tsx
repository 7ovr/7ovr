"use client";
import { SessionMask } from "@7ovr/ui/provider";
import { useSessionSignal } from "@7ovr/ui/session-boundary";
import { RecoveryControl } from "@/admin/recovery-control";
import { recoveryFields } from "@/admin/recovery";
import type { SavedDraft } from "@/admin/collection-index";
import { useDraftRecovery } from "@/admin/use-draft-recovery";
import { responses } from "@/admin/responses";
import { useAdminLanguage } from "@/admin/i18n";
import { WarningAlert } from "@7ovr/ui/alert";
import { EmptyState } from "@7ovr/ui/empty-state";
import { StatePanel } from "@7ovr/ui/state-panel";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  fieldValue,
  changedFields,
  mergeDraft,
  setValue,
  type Difference,
} from "@/admin/merge-draft";
import { cn } from "cn";
import {
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  HistoryIcon,
  LanguagesIcon,
  LinkIcon,
  LockKeyholeIcon,
  PencilLineIcon,
  SaveIcon,
  SearchIcon,
  SendIcon,
  Undo2Icon,
} from "lucide-react";
import { Button } from "@7ovr/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@7ovr/ui/alert-dialog";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@7ovr/ui/card";
import { FieldSections } from "@/admin/field-sections";
import { InlineCode } from "@/admin/inline-copy";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@7ovr/ui/input-group";
import { Spinner } from "@7ovr/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@7ovr/ui/tabs";
import { FieldShell, fieldId } from "@/admin/content-field";
import { ConfirmDialog } from "@/admin/confirm-dialog";
import { fitImage } from "@/admin/fit-image";
import { languageLabel, LanguageSelect } from "@/admin/language-select";
import { PublicationDialog, type PublicationCheck } from "@/admin/publication-dialog";
import {
  checkedPath,
  clearFieldErrors,
  livePagePath,
  publicationFields,
} from "@/admin/publication";
import { HistoryValue, PublicationHistory } from "@/admin/publication-history";
import { PreviewPanel } from "@/admin/preview-panel";
import { previewSource } from "@/admin/preview";
import { TranslationPanel } from "@/admin/translation-panel";
import { FieldFinder } from "@/admin/field-finder";
import type { Removal } from "@/admin/field-tools";
import { StructuredField } from "@/admin/structured-field";
import type { LinkTarget } from "@/admin/link-input";
import { SeoSection } from "@/admin/seo-section";
import { StatusBadge } from "@/admin/status-badge";
import { Badge } from "@7ovr/ui/badge";
import {
  api,
  draftReadTimeout,
  endpoint,
  languageName,
  modelLabel,
  collectionLabels,
  message,
  post,
  RequestError,
  sharedScope,
  state,
  type Row,
} from "@/admin/client";
import { publicUrl, seoFields } from "@/admin/seo";
import { fieldLabel, plainMessage } from "@/admin/client";
import { fieldIndex } from "@/admin/field-tools";
import type { Draft, Publication, Snapshot } from "@/postgres/index";
import {
  collectionRowLabel,
  computeFields,
  computedLocalized,
  kindFields,
  storedFields,
  type Fields,
  type SiteConfig,
} from "@/schema";
import { ComputedField } from "@/admin/computed-field";

export type DocumentView = "content" | "seo" | "preview" | "history";

export interface DocumentEditorProps {
  publicOrigin?: string | undefined;
  linkTargets: readonly LinkTarget[];
  fieldTranslations: Readonly<Record<string, string>> | undefined;
  view: DocumentView;
  setView: (view: DocumentView) => void;
  pageName: string | undefined;
  session: number;
  suspended: boolean;
  recoveryEnabled: boolean;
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
  onDraftSaved: (scope: string, draft: SavedDraft) => void;
  unsaved: boolean;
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

function fieldErrorFor(error: unknown): [string, string] | null {
  if (!(error instanceof RequestError)) return null;
  const length = /^Invalid text length: (.+)$/.exec(error.message);
  if (length?.[1]) return [length[1], "Shorten this text before publishing."];
  const url = /^Invalid URL: (.+)$/.exec(error.message);
  if (url?.[1]) return [url[1], "Enter a web address, a site path, or a fragment."];
  const value = /^Invalid value: (.+)$/.exec(error.message);
  if (value?.[1]) return [value[1], "Enter a number, such as 12.50."];
  const number = /^Invalid number: (.+)$/.exec(error.message);
  if (number?.[1]) return [number[1], "This number is too low."];
  const required = /^Missing required field: (.+)$/.exec(error.message);
  const arrayLength = /^Invalid array length: (.+)$/.exec(error.message);
  if (arrayLength?.[1]) return [arrayLength[1], "Check the number of items."];
  if (required?.[1]) return [required[1], "Required to publish."];
  const alt = /^Missing image alt text: (.+)$/.exec(error.message);
  if (alt?.[1]) return [alt[1], "Add alt text or mark the image as decorative."];
  if (/^(Expected absolute pathname|Invalid path segment)/.test(error.message))
    return ["path", "Start with / and leave out spaces, ? and #. Example: /my-page"];
  if (error.message === "Missing publication path") return ["path", "Add a path to publish."];
  if (/URL is already published|Reserved|Path collides|Public path collision/.test(error.message))
    return ["path", plainMessage(error.message)];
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
  const definitions = kindFields(props.site, props.row.kind, props.row.model);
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
  const lifetime = useSessionSignal();
  const { t, uiLanguage } = useAdminLanguage();
  const { row, site, fields, locale, view, setView } = props;
  const language = languageName(locale, uiLanguage);
  const item = row.kind === "collections";
  const model = item
    ? collectionLabels(site, row.model, props.fieldTranslations, t).singular
    : modelLabel(row.model, props.fieldTranslations);
  const titleKey =
    (item && site.collections?.[row.model] && collectionRowLabel(site.collections[row.model]!)) ||
    "title";
  const previewPath = item ? null : props.previewPath;
  const entries = Object.entries(fields);
  const localizedNames = entries
    .filter(([name]) => computedLocalized(fields, name))
    .map(([name]) => name);
  const hostPage = item || (row.kind === "pages" && site.hostPages?.includes(row.model));
  const seo = item ? [] : seoFields(fields);
  const localNames = localizedNames.filter((name) => !seo.some((key) => key === name));
  const sharedNames = entries
    .filter(([name]) => !computedLocalized(fields, name))
    .map(([name]) => name);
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
  const [removals, setRemovals] = useState(() => new Map<string, Removal[]>());
  function forgetRemoved(key: ScopeKey) {
    setRemovals(
      (current) =>
        new Map(
          [...current].filter(
            ([name]) => Boolean(fields[name.split(".")[0]!]?.localized) !== (key === "local"),
          ),
        ),
    );
  }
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
  const [unpublishing, setUnpublishing] = useState(false);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState("");
  const [said, setSaid] = useState<[string, Record<string, string | number>?]>([""]);
  const notice = said[0] && t(said[0], { language, ...said[1] });
  const setNotice = (...text: typeof said) => setSaid(text);
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const running = useRef(false);
  const [uploading, setUploading] = useState("");
  useEffect(() => {
    if (props.suspended) {
      setPublishScope(null);
      setUnpublishing(false);
      setPathDialogOpen(false);
      setFocusTarget(null);
    }
  }, [props.suspended]);

  useEffect(() => {
    let active = true;
    setDraftError("");
    Promise.all([
      api(responses.draft, endpoint + "?view=draft&" + queryFor("local"), {
        signal: lifetime ?? null,
      }),
      hasShared
        ? api(responses.draft, endpoint + "?view=draft&" + queryFor("shared"), {
            signal: lifetime ?? null,
          })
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
    api(responses.history, endpoint + "?view=history&" + queryFor(historyScope), {
      signal: lifetime ?? null,
    })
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
    if (view !== "preview" || previewPath) return;
    let active = true;
    setTabError("");
    setSnapshot(undefined);
    api(responses.preview, endpoint + "?view=preview&" + queryFor("local"), {
      signal: lifetime ?? null,
    })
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
    const id = fieldId(focusTarget);
    const cancel = () => setFocusTarget(null);
    const focus = () => {
      const input = document.getElementById(id);
      if (!input) return;
      const target = input.hidden
        ? (document.querySelector<HTMLElement>("#" + CSS.escape(id + "-alt") + ":enabled") ??
          input.closest('[data-slot="field"]')?.querySelector("button"))
        : input;
      for (let node = target?.parentElement; node; node = node.parentElement)
        if (node instanceof HTMLDetailsElement) node.open = true;
      target?.focus();
      cancel();
    };
    const observer = new MutationObserver(focus);
    const frame = requestAnimationFrame(() => {
      if (!document.getElementById(id)) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["id"],
        });
        document.addEventListener("pointerdown", cancel);
        document.addEventListener("keydown", cancel);
      }
      focus();
    });
    const timer = setTimeout(cancel, 15000);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("pointerdown", cancel);
      document.removeEventListener("keydown", cancel);
    };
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
  const recoveryScope = useMemo(
    () =>
      props.recoveryEnabled
        ? JSON.stringify([
            row.kind,
            row.model,
            row.id,
            locale,
            recoveryFields(kindFields(site, row.kind, row.model) ?? {}),
          ])
        : "",
    [props.recoveryEnabled, row.kind, row.model, row.id, locale, site],
  );
  const masked = useContext(SessionMask);
  const recovery = useDraftRecovery(
    props.recoveryEnabled,
    recoveryScope,
    baseline,
    dirty && !differences.length ? drafts : null,
    props.report,
  );
  useEffect(() => props.setDirty(dirty), [dirty]);
  useEffect(() => () => props.setDirty(false), []);

  const rowFor = (scope: string) => props.scopes.get(scope);
  const localState = state(rowFor(locale));
  const sharedState = state(rowFor(sharedScope));
  const livePath = livePagePath(rowFor(locale));
  const pendingShared = sharedDirty || sharedState === "Changed" || sharedState === "Draft";
  const checks = useMemo(() => {
    const local = publicationFields(fields, drafts?.local ?? emptyDraft, false, t);
    const shared = publicationFields(fields, drafts?.shared ?? emptyDraft, true, t);
    if (!hostPage && !checkedPath(drafts?.local?.path)) {
      local.labels.set("path", t("Path"));
      local.errors.set(
        "path",
        drafts?.local?.path?.trim()
          ? "Start with / and leave out spaces, ? and #. Example: /my-page"
          : "Add a path to publish.",
      );
    }
    return { local, shared };
  }, [drafts, fields, hostPage, t]);
  const readiness = useMemo(() => {
    const issues = (["local", "shared"] as const).flatMap((key) =>
      Array.from(checks[key].errors, ([name, reason]) => ({ key, name, reason })),
    );
    if (checks.local.links.size || checks.shared.links.size) {
      const available = new Set(props.linkTargets.map((target) => target.id));
      for (const key of ["local", "shared"] as const)
        for (const [name, id] of checks[key].links)
          if (!available.has(id))
            issues.push({ key, name, reason: "Unavailable in this language" });
    }
    return issues;
  }, [checks, props.linkTargets]);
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
    if (props.suspended) return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (
          !pathDialogOpen &&
          !publishScope &&
          !unpublishing &&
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
      props.selectSection(
        computedLocalized(fields, Object.hasOwn(fields, name) ? name : first) ? "local" : "shared",
        field.section ?? "General",
      );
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
    setErrors((current) => clearFieldErrors(current, name));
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
      if (recovery.pending && !(error instanceof RequestError && error.status === 401))
        setRestoreError(message(error));
      const fieldError = fieldErrorFor(error);
      if (fieldError) {
        setErrors((current) => ({ ...current, [fieldError[0]]: fieldError[1] }));
        setNotice("Fix the highlighted fields.");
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
      lifetime?.throwIfAborted();
      const draft = next[key];
      if (!draft) continue;
      const firstHostPublication =
        pendingEmptyLocal && hostPage && key === "local" && !draft.revision;
      const changed = key === "local" ? localDirty : sharedDirty;
      if (!firstHostPublication && (!changed || draft === baseline[key])) continue;
      const result = await post(responses.saved, {
        operation: "save",
        includePublication: true,
        scope: scopeFor(key),
        ...(props.unsaved && { create: { kind: row.kind, model: row.model } }),
        revision: draft.revision,
        snapshot: { content: draft.content, path: key === "local" ? draft.path : null },
      });
      lifetime?.throwIfAborted();
      const revision = typeof result === "number" ? result : result.revision;
      const stored = { ...draft, revision };
      props.onDraftSaved(
        key === "local" ? locale : sharedScope,
        typeof result === "number" ? stored : { ...stored, publication: result },
      );
      next = { ...next, [key]: stored };
      forgetRemoved(key);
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
    const found = Object.fromEntries(checks[key].errors);
    const invalid = Object.keys(found);
    const [first] = invalid;
    setErrors((current) => ({
      ...Object.fromEntries(
        Object.entries(current).filter(([name]) => {
          if (name === "path") return key === "shared";
          const field = fields[Object.hasOwn(fields, name) ? name : name.split(".")[0]!];
          return field && Boolean(field.localized) === (key === "shared");
        }),
      ),
      ...found,
    }));
    if (first === undefined) return true;
    setNotice("Fill in the highlighted fields to publish.");
    focusField(invalid.find((name) => tabOf(name) === view) ?? first);
    return false;
  }

  function save() {
    if (!drafts || conflict || differences.length) return;
    void run("save", async () => {
      await persist(drafts);
      setSaved((value) => value + 1);
      setNotice("Draft saved");
    });
  }

  function publish(review: PublicationCheck) {
    if (!drafts || !validate("local")) return;
    void run("publish", async () => {
      const next = await persist(drafts, true);
      const result = await post(responses.published, {
        operation: "publish",
        review,
        scope: scopeFor("local"),
        revision: next.local!.revision,
      });
      const revision = typeof result === "number" ? result : result.revision;
      setBaseline((value) => ({ ...value, local: { ...value.local!, revision } }));
      setDrafts((value) =>
        value?.local ? { ...value, local: { ...value.local, revision } } : value,
      );
      setSaved((value) => value + 1);
      setNotice("Published in {{language}}");
      await props.refresh();
    });
  }

  function publishShared(review: PublicationCheck) {
    if (!drafts?.shared || !validate("shared")) return;
    void run("publish-shared", async () => {
      const next = await persist({ local: baseline.local, shared: drafts.shared });
      const result = await post(responses.published, {
        operation: "publish",
        review,
        scope: scopeFor("shared"),
        revision: next.shared!.revision,
      });
      const revision = typeof result === "number" ? result : result.revision;
      setBaseline((value) => ({ ...value, shared: { ...value.shared!, revision } }));
      setDrafts((value) =>
        value?.shared ? { ...value, shared: { ...value.shared, revision } } : value,
      );
      setSaved((value) => value + 1);
      setNotice(
        review.locales.length
          ? "Shared fields published to all live translations"
          : "Shared fields published",
      );
      await props.refresh();
    });
  }

  function upload(key: ScopeKey, name: string, file: File) {
    if (props.busy || running.current) return;
    const replacing = fieldValue(drafts?.[key]?.content ?? {}, name);
    setUploading(name);
    void run("upload", async () => {
      try {
        const image = await fitImage(file);
        const result = await api(responses.uploaded, endpoint + "?operation=upload", {
          method: "POST",
          headers: { "x-cms-filename": encodeURIComponent(file.name) },
          body: image,
        });
        if (result.duplicate)
          setNotice("An identical image exists. This upload is a separate copy.");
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
        setErrors((current) => clearFieldErrors(current, name));
      } finally {
        setUploading("");
      }
    });
  }

  function discard() {
    props.guard(() => {
      setRemovals(new Map());
      setDrafts(baseline);
      setErrors({});
      setNotice("Changes discarded");
    });
  }

  function reconcile(keep: boolean, restoring = false) {
    if (!drafts) return;
    const action = () =>
      void run("refresh", async () => {
        setRestoreError("");
        const deadline = AbortSignal.timeout(draftReadTimeout);
        const signal = lifetime ? AbortSignal.any([lifetime, deadline]) : deadline;
        const loadScope = async (scope: ScopeKey) => {
          if (!baseline[scope]) return null;
          const remote = await api(responses.draft, endpoint + "?view=draft&" + queryFor(scope), {
            signal,
          });
          return normalized(remote ?? emptyDraft);
        };
        const [local, shared] = await Promise.all([loadScope("local"), loadScope("shared")]);
        const latest = { local, shared };
        const recovered = restoring ? await recovery.restore() : null;
        if (restoring && !recovered) return;
        const base = recovered?.baseline ?? baseline;
        const mine = recovered?.drafts ?? drafts;
        const merged = { ...drafts };
        const overlaps: (Difference & { scope: ScopeKey })[] = [];
        for (const scope of ["local", "shared"] as const) {
          const remote = latest[scope];
          if (!remote) continue;
          if (
            !base[scope] ||
            !mine[scope] ||
            (recovered && base[scope].revision > remote.revision)
          ) {
            recovery.discard();
            throw new RequestError("The saved draft no longer matches this recovery copy.", 400);
          }
          const result = mergeDraft(base[scope], mine[scope], remote, fields);
          merged[scope] = keep ? result.merged : remote;
          if (keep) overlaps.push(...result.differences.map((d) => ({ ...d, scope })));
        }
        if (restoring) recovery.accepted();
        setBaseline(latest);
        setRemovals(new Map());
        setDrafts(merged);
        setDifferences(overlaps);
        setConflict(false);
        setErrors({});
        setNotice(keep ? "Latest draft loaded. Review your edits." : "Latest draft loaded.");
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
    if (!drafts?.local) return;
    void run("unpublish", async () => {
      const result = await post(responses.published, {
        operation: "unpublish",
        scope: scopeFor("local"),
        revision: drafts.local!.revision,
      });
      const revision = typeof result === "number" ? result : result.revision;
      setBaseline((current) => ({ ...current, local: { ...current.local!, revision } }));
      setDrafts((current) => current && { ...current, local: { ...current.local!, revision } });
      setSaved((value) => value + 1);
      setNotice("Unpublished in {{language}}");
      await props.refresh();
    });
  }

  function restore(item: Publication) {
    props.guard(
      () =>
        void run("restore", async () => {
          const revision = await post(responses.revision, {
            operation: "restore",
            scope: scopeFor(historyScope),
            revision: drafts![historyScope]!.revision,
            publication: item.revision,
          });
          const restored = normalized({
            ...item,
            content: storedFields(fields, item.content),
            path: row.kind === "pages" ? (baseline[historyScope]?.path ?? null) : item.path,
            revision,
          });
          setDrafts((value) => (value ? { ...value, [historyScope]: restored } : value));
          forgetRemoved(historyScope);
          setBaseline((value) => ({ ...value, [historyScope]: restored }));
          setSaved((value) => value + 1);
          setView("content");
          setNotice("Restored version {{revision}} to draft", { revision: item.revision });
          await props.refresh();
        }),
    );
  }

  const loading = !drafts || recovery.checking;
  const local = drafts?.local ?? {
    ...emptyDraft,
    revision: rowFor(locale)?.revision ?? 0,
    path: rowFor(locale)?.path ?? null,
  };
  const computed = useMemo(
    () =>
      computeFields(fields, { ...drafts?.shared?.content, ...drafts?.local?.content }) as Record<
        string,
        unknown
      >,
    [fields, drafts?.shared?.content, drafts?.local?.content],
  );
  const title =
    props.pageName ||
    text(local?.content[titleKey]) ||
    text(drafts?.shared?.content[titleKey]) ||
    text(computed[titleKey]) ||
    rowFor(locale)?.title ||
    t("Untitled {{model}}", { model: model.toLocaleLowerCase(uiLanguage) });
  const prefixed = site.prefixDefaultLocale || locale !== site.defaultLocale;
  const origin =
    props.publicOrigin ??
    (typeof window === "undefined" ? "https://example.com" : window.location.origin);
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
              ? props.recoveryEnabled
                ? t("Saved version")
                : t("All changes saved")
              : t("Not saved yet"));
  const statusTone =
    Object.keys(errors).length > 0
      ? "bg-destructive"
      : dirty || !local?.revision
        ? "bg-warning"
        : "bg-success";
  const blocked = loading || recovery.pending || conflict || differences.length > 0;
  const documentActions = [
    ...(dirty ? [{ label: t("Discard changes"), icon: Undo2Icon, run: discard }] : []),
    ...(row.kind !== "pages" && rowFor(locale)?.liveRevision
      ? [
          {
            label: t("Unpublish {{language}}", { language }),
            icon: EyeOffIcon,
            run: () => setUnpublishing(true),
          },
        ]
      : []),
  ];
  const editLocked =
    loading || recovery.pending || (props.busy && pending !== "upload") || differences.length > 0;
  const saveStatus = (
    <Badge
      role="status"
      data-loading={loading || undefined}
      data-recovery-ready={recovery.ready || undefined}
      variant="secondary"
      className="cms-save-status h-auto min-h-5 max-w-full gap-1.5 font-normal whitespace-normal wrap-anywhere"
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
  if (props.suspended) return null;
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
        value === (local.path ?? "") && errors.path ? undefined : checkedPath(value) ? (
          <>
            {t("After publishing, open this page at")}{" "}
            <InlineCode>{publicUrl(site, locale, checkedPath(value), origin)}</InlineCode>
          </>
        ) : value.trim() ? (
          t("Start with / and leave out spaces, ? and #. Example: /my-page")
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
          {prefixed && <span className="text-xs">/{locale}</span>}
        </InputGroupAddon>
        <InputGroupInput
          id={fieldId("path")}
          aria-describedby={fieldId("path") + "-help"}
          aria-required
          aria-invalid={errors.path ? true : undefined}
          disabled={editLocked || row.kind === "pages"}
          value={value}
          placeholder="/"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => change(event.target.value)}
        />
      </InputGroup>
    </FieldShell>
  );
  const renderField = (scope: ScopeKey, name: string) => {
    const field = fields[name];
    if (!field) return null;
    if (field.type === "computed")
      return (
        <ComputedField
          key={name}
          name={name}
          field={field}
          fields={fields}
          value={computed[name]}
        />
      );
    return (
      <StructuredField
        removals={removals}
        onRemoval={(key, stack) => setRemovals((current) => new Map(current).set(key, stack))}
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
    <Card className="mx-auto w-full max-w-[38rem] xl:has-[nav]:max-w-[59rem]">
      <CardHeader>
        <CardTitle className="col-span-full flex flex-wrap items-center gap-2 @[28rem]/card-header:col-span-1">
          <h2>{t("Shared fields")}</h2>
          <StatusBadge status={sharedState} />
        </CardTitle>
        <CardDescription className="col-span-full">
          {t("One value for every language. Publishing them updates all live translations.")}
        </CardDescription>
        <CardAction className="col-span-full row-span-1 row-start-auto mt-1 justify-self-start @[28rem]/card-header:col-span-1 @[28rem]/card-header:col-start-2 @[28rem]/card-header:row-start-1 @[28rem]/card-header:mt-0">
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
      <div className="shrink-0 bg-background md:top-12 md:z-20 md:[@media(min-height:36rem)]:sticky">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 max-md:gap-2 max-md:py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-3 max-md:contents">
            <LanguageSelect
              locales={site.locales}
              scopes={props.scopes}
              value={locale}
              disabled={props.busy}
              onChange={props.changeLocale}
            />
            <h1 className="min-w-0 wrap-anywhere text-document-title max-md:order-first max-md:w-full max-md:text-balance">
              {title}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={localState} />
            <FieldFinder
              fields={fields}
              content={{ ...local.content, ...drafts?.shared?.content }}
              sections={props.fieldTranslations}
              disabled={editLocked}
              onSelect={focusField}
            />
          </div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-2 max-md:gap-y-2 max-md:py-3">
          <div className="min-w-0 max-w-full overflow-x-auto overflow-y-hidden max-md:w-full">
            <TabsList
              activateOnFocus={false}
              aria-label={t("Document views")}
              className="gap-0.5 max-md:w-full max-md:[&_[role=tab]]:flex-auto max-md:[&_[role=tab]]:px-1 max-md:[&_[role=tab]]:text-xs max-md:[&_[role=tab]>svg]:hidden"
            >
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
              {!item && (
                <TabsTrigger value="preview" className="flex-none px-2 sm:px-3">
                  <EyeIcon aria-hidden="true" />
                  {t("Preview")}
                </TabsTrigger>
              )}
              <TabsTrigger value="history" className="flex-none px-2 sm:px-3">
                <HistoryIcon aria-hidden="true" />
                {t("History")}
              </TabsTrigger>
            </TabsList>
          </div>
          <div className="flex flex-wrap items-center gap-2 max-md:w-full max-md:[&>[role=status]]:mr-auto max-md:[&>[role=status]]:basis-full">
            {(view === "preview" || view === "history") && saveStatus}
            <div className="contents md:flex md:flex-wrap md:items-center md:gap-2">
              {documentActions.map(({ label, icon: Icon, run }) => (
                <Button
                  key={label}
                  aria-label={label}
                  title={label}
                  className="max-md:size-11 max-md:p-0"
                  variant="destructive"
                  disabled={props.busy || blocked}
                  onClick={run}
                >
                  <Icon aria-hidden="true" />
                  <span className="max-md:sr-only">{label}</span>
                </Button>
              ))}
              <Button
                className="max-md:h-auto max-md:min-h-11 max-md:flex-1 max-md:whitespace-normal max-md:wrap-anywhere max-[370px]:[&_svg]:hidden"
                variant="secondary"
                disabled={props.busy || blocked || !dirty}
                onClick={save}
              >
                {pending === "save" ? <Spinner /> : <SaveIcon />}
                {t("Save")}
              </Button>
              <Button
                className="max-md:h-auto max-md:min-h-11 max-md:flex-1 max-md:whitespace-normal max-md:wrap-anywhere max-[370px]:[&_svg]:hidden"
                disabled={props.busy || blocked || !canPublish}
                onClick={() => validate("local") && setPublishScope("local")}
              >
                {pending === "publish" ? <Spinner /> : <SendIcon />}
                {t("Publish")}
              </Button>
            </div>
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4 xl:min-h-0 xl:flex-1">
        {props.recoveryEnabled && (
          <RecoveryControl
            recovery={recovery}
            disabled={loading || props.busy}
            dirty={dirty}
            conflicts={differences.length > 0}
          />
        )}
        {conflict && (
          <WarningAlert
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
          </WarningAlert>
        )}
        {differences.map((d) => (
          <WarningAlert
            key={JSON.stringify([d.scope, d.field])}
            title={t("Resolve {{scope}} {{field}}", {
              scope: d.scope === "shared" ? t("Shared fields") : language,
              field: d.field
                ? (fieldIndex(fields, { ...local.content, ...drafts?.shared?.content }, t).get(
                    d.field,
                  )?.title ?? t(fieldLabel(d.field.split(".")[0]!)))
                : t("Path"),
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
                  <div className="min-w-0 flex-1 basis-40 whitespace-pre-wrap wrap-anywhere">
                    <HistoryValue
                      value={value}
                      field={d.field ? fields[d.field] : undefined}
                      linkTargets={props.linkTargets}
                    />
                  </div>
                </div>
              ))}
            </div>
          </WarningAlert>
        ))}
        <TabsContent value="content" className="mt-0 xl:min-h-0">
          <div className="grid items-stretch lg:grid-cols-[minmax(0,1fr)_17rem] xl:h-full xl:grid-rows-[minmax(0,1fr)]">
            <div className="flex min-h-0 min-w-0 flex-col px-4 py-6 max-md:pt-4 md:px-8 xl:p-0">
              <FieldSections
                disabled={editLocked}
                loading={loading}
                footer={sharedFields}
                empty={
                  <EmptyState
                    compact
                    icon={LanguagesIcon}
                    title={t("No translated content fields")}
                    description={t("All fields here are shared across languages.")}
                  />
                }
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
              <div className="flex items-center justify-between gap-2 border-b px-4 py-2 lg:px-3">
                <h2 className="font-semibold">{t("Publication details")}</h2>
              </div>
              <dl className="mb-3 divide-y border-b text-sm">
                <div className="flex items-baseline justify-between gap-3 px-4 py-2 lg:px-3">
                  <dt className="text-xs text-muted-foreground">{t("Type")}</dt>
                  <dd className="min-w-0 text-right wrap-anywhere">{model}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 px-4 py-2 lg:px-3">
                  <dt className="text-xs text-muted-foreground">{t("Version")}</dt>
                  <dd className="tabular-nums">{local.revision}</dd>
                </div>
              </dl>
              {livePath && (
                <a
                  href={origin + livePath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mx-4 mb-3 inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium underline underline-offset-4 lg:mx-3 lg:min-h-8"
                >
                  {t("View live page")}
                  <ExternalLinkIcon aria-hidden="true" className="size-4" />
                </a>
              )}
              {!hostPage && (
                <div className="px-4 lg:px-3">{renderPath(local.path ?? "", editPath)}</div>
              )}
              {!loading && localizedNames.length > 0 && (
                <TranslationPanel
                  linkTargets={props.linkTargets}
                  key={props.session}
                  saved={saved}
                  entryId={row.id}
                  locale={locale}
                  sources={site.locales.filter((code) => code !== locale && rowFor(code)?.revision)}
                  fields={fields}
                  target={local.content}
                  disabled={editLocked || props.busy}
                  onExpired={props.report}
                  onCopy={(values) => {
                    for (const [name, value] of Object.entries(values)) edit("local", name, value);
                    setRemovals(
                      (current) =>
                        new Map(
                          [...current].filter(
                            ([path]) =>
                              !Object.keys(values).some(
                                (key) => key === path || path.startsWith(key + "."),
                              ),
                          ),
                        ),
                    );
                    setNotice("Copied to draft. Review before saving.");
                  }}
                />
              )}
              {!loading && readiness.length > 0 && (
                <section className="mt-4 grid min-w-0 gap-1 border-t px-4 py-3 lg:px-3 [dl+&]:-mt-3 [dl+&]:border-t-0">
                  <h3 className="mb-1 text-sm font-medium">{t("Before publishing")}</h3>
                  {readiness.map(({ key, name, reason }) => (
                    <Button
                      key={key + name}
                      variant="link"
                      disabled={editLocked}
                      className="h-auto min-w-0 justify-start px-0 py-1 text-left text-xs wrap-anywhere whitespace-normal text-muted-foreground"
                      onClick={() => focusField(name)}
                    >
                      {key === "shared" && t("Shared fields") + " / "}
                      {checks[key].labels.get(name)} · {t(reason)}
                    </Button>
                  ))}
                </section>
              )}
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
              path={checkedPath(local.path)}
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
            editing={
              view === "preview" && !editLocked
                ? {
                    fields,
                    content: { ...local.content, ...drafts?.shared?.content },
                    onEdit: focusField,
                  }
                : undefined
            }
            loading={loading}
            failure={previewPath ? null : tabFailure}
            language={language}
            publicUrl={
              hostPage ? model : publicUrl(site, locale, checkedPath(baseline.local?.path), origin)
            }
            source={previewPath ? previewSource(previewPath, row.id, locale) : null}
            snapshot={snapshot}
            fields={fields}
            linkTargets={props.linkTargets}
            version={saved}
            hasDraft={Boolean(baseline.local?.revision)}
            unpublished={localState !== "Published"}
            dirty={localDirty}
            pendingShared={pendingShared}
            busy={props.busy}
            saving={pending === "save"}
            onSave={save}
          />
        </TabsContent>
        <TabsContent value="history" className="min-w-0 xl:min-h-0 xl:overflow-hidden">
          <PublicationHistory
            linkTargets={props.linkTargets}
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
                      {key === "local" ? languageLabel(locale, uiLanguage) : t("Shared fields")}
                    </Button>
                  ))}
                </div>
              )
            }
            onRestore={restore}
          />
        </TabsContent>
      </div>
      <AlertDialog
        key={recovery.status === "retry" ? "retry" : "restore"}
        open={props.recoveryEnabled && recovery.pending && !!drafts && !masked}
      >
        <AlertDialogContent initialFocus={() => document.getElementById("cms-restore-edits")}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {recovery.status === "retry"
                ? t("Could not check the recovery copy")
                : t("Restore unsaved changes?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {recovery.status === "retry"
                ? t(
                    "Your encrypted copy is still in this tab. Retry before it expires or discard it to continue with the saved draft.",
                  )
                : t(
                    "This tab has unsaved edits from before the refresh. Restore them to review alongside the latest draft. Nothing will be saved or published automatically.",
                  )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {recovery.pending && restoreError && (
            <p role="alert" className="text-sm text-destructive">
              {t(restoreError)}
            </p>
          )}
          <AlertDialogFooter className="max-md:[&_button]:min-h-11!">
            <AlertDialogAction variant="secondary" disabled={props.busy} onClick={recovery.discard}>
              {t("Discard")}
            </AlertDialogAction>
            <AlertDialogAction
              id="cms-restore-edits"
              disabled={props.busy}
              onClick={recovery.status === "retry" ? recovery.retry : () => reconcile(true, true)}
            >
              {recovery.status === "retry" ? t("Retry") : t("Restore")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
      {publishScope && drafts?.[publishScope] && (
        <PublicationDialog
          query={queryFor(publishScope)}
          site={site}
          current={checks[publishScope]}
          draft={drafts[publishScope]}
          fields={fields}
          title={title}
          locale={publishScope === "shared" ? null : locale}
          pendingShared={pendingShared}
          disabled={props.busy || blocked}
          onClose={() => setPublishScope(null)}
          onExpired={(error) => {
            setPublishScope(null);
            props.report(error);
          }}
          onEdit={(name) => {
            setPublishScope(null);
            focusField(name);
          }}
          onConfirm={(review) => {
            setPublishScope(null);
            if (publishScope === "shared") publishShared(review);
            else publish(review);
          }}
        />
      )}
      <ConfirmDialog
        open={unpublishing}
        title={t("Unpublish “{{title}}”?", { title })}
        description={t(
          "Unpublish the {{language}} translation? Its draft and history will be kept.",
          { language },
        )}
        confirmLabel={t("Unpublish")}
        destructive
        onCancel={() => setUnpublishing(false)}
        onConfirm={() => {
          setUnpublishing(false);
          unpublish();
        }}
      />
    </Tabs>
  );
}
