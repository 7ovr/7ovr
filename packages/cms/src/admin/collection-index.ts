import { kindFields, type SiteConfig } from "@/schema";
import {
  sectionKind,
  sectionOf,
  sharedScope,
  state,
  type Row,
  type PublicationState,
} from "@/admin/client";
import type { Draft } from "@/postgres/index";
import type { TranslationFilter } from "@/admin/collection-location";

export function matchesTranslation(
  filter: TranslationFilter,
  status: PublicationState,
  shared: PublicationState,
) {
  switch (filter) {
    case "all":
      return true;
    case "missing":
      return status === "Not started";
    case "draft":
      return status === "Draft";
    case "published":
      return status === "Published" || status === "Changed";
    case "changed":
      return (
        status === "Changed" ||
        (status === "Published" && (shared === "Changed" || shared === "Draft"))
      );
  }
}

export function publicationSummary(scopes: ReadonlyMap<string, Row>, languages: readonly string[]) {
  const translations = languages
    .map((code) => state(scopes.get(code)))
    .filter((status) => status !== "Not started");
  const live = translations.filter((value) => value === "Published" || value === "Changed").length;
  const total = translations.length;
  const shared = state(scopes.get(sharedScope));
  if (!live)
    return {
      label: total || shared !== "Not started" ? "Draft" : "Not started",
      live,
      total,
    } as const;
  if (live < total) return { label: "{{live}} of {{total}} live", live, total } as const;
  const changed = translations.includes("Changed") || shared === "Changed" || shared === "Draft";
  return { label: changed ? "Unpublished changes" : "Published", live, total } as const;
}

interface DocumentRows {
  row: Row;
  scopes: Map<string, Row>;
  fallbackTitle: string | null;
}

// A post or item someone has opened but not saved yet, so the CMS holds nothing of it.
export function unsavedRow(id: string, kind: Row["kind"], model: string): Row {
  return {
    id,
    kind,
    model,
    scope: null,
    title: null,
    path: null,
    revision: null,
    liveRevision: null,
    publicPath: null,
  };
}

// Where the address names one, so a refresh or Back opens it again.
export function readUnsaved(url: URL, site: SiteConfig, section: string | null | undefined) {
  const id = url.searchParams.get("entry");
  const model = url.searchParams.get("create");
  if (!id || !model || !section) return null;
  const kind = sectionKind(section);
  if (kind === "pages" || !kindFields(site, kind, model)) return null;
  const row = unsavedRow(id, kind, model);
  return sectionOf(row) === section ? row : null;
}

export type SavedDraft = Draft & { publication?: Pick<Row, "liveRevision" | "publicPath"> };
export function recordSavedDraft(
  entries: Row[],
  id: string,
  scope: string,
  draft: SavedDraft,
  titleKey = "title",
) {
  const first = entries.findIndex((row) => row.id === id);
  if (first < 0) return entries;
  const entry = entries[first]!;
  const index = entries.findIndex((row) => row.id === id && row.scope === scope);
  const old = entries[index];
  if (old?.revision && old.revision >= draft.revision) return entries;
  const title = Object.hasOwn(draft.content, titleKey) ? draft.content[titleKey] : undefined;
  const saved: Row = {
    id,
    kind: entry.kind,
    model: entry.model,
    scope,
    revision: draft.revision,
    title:
      (typeof title === "string" ? title : title === undefined ? "" : JSON.stringify(title)) ||
      draft.path,
    path: draft.path,
    publicPath: draft.publication ? draft.publication.publicPath : (old?.publicPath ?? null),
    liveRevision: draft.publication ? draft.publication.liveRevision : (old?.liveRevision ?? null),
  };
  const result = entries.slice();
  if (index >= 0) result[index] = saved;
  else if (entry.scope === null) result[first] = saved;
  else {
    let at = first;
    while (result[at]?.id === id && (result[at]?.scope ?? "") < scope) at++;
    result.splice(at, 0, saved);
  }
  return result;
}

export function indexCollections(rows: readonly Row[]) {
  const collections = new Map<string, Map<string, DocumentRows>>([
    ["pages", new Map()],
    ["posts", new Map()],
  ]);
  for (const row of rows) {
    const section = sectionOf(row);
    let collection = collections.get(section);
    if (!collection) {
      collection = new Map();
      collections.set(section, collection);
    }
    let document = collection.get(row.id);
    if (!document) {
      document = { row, scopes: new Map(), fallbackTitle: null };
      collection.set(row.id, document);
    }
    if (row.scope !== null) document.scopes.set(row.scope, row);
    if (!document.fallbackTitle && row.title) document.fallbackTitle = row.title;
  }
  return collections;
}
