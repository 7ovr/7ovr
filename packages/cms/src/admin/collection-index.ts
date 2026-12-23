import { sharedScope, state, type Kind, type Row } from "@/admin/client";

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

export function indexCollections(rows: readonly Row[]) {
  const collections: Record<Kind, Map<string, DocumentRows>> = {
    pages: new Map(),
    posts: new Map(),
  };
  for (const row of rows) {
    const collection = collections[row.kind];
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
