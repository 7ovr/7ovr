import type { Draft } from "@/postgres/index";
import type { Fields } from "@/schema";

export interface Difference {
  field: string | null;
  mine: unknown;
  latest: unknown;
}

function child(value: unknown, key: string): unknown {
  if (Array.isArray(value)) return value.find((row) => row?.id === key);
  return value && typeof value === "object" && Object.hasOwn(value, key)
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

export function fieldValue(content: Draft["content"], path: string): unknown {
  if (Object.hasOwn(content, path)) return content[path];
  return path.split(".").reduce<unknown>(child, content);
}

function update(value: unknown, parts: string[], next: unknown): unknown {
  const [key, ...rest] = parts;
  if (key === undefined) return next;
  if (Array.isArray(value))
    return value.map((row) => (row.id === key ? update(row, rest, next) : row));
  const updated = update(child(value, key), rest, next);
  const result = { ...(value as Record<string, unknown>), [key]: updated };
  if (updated === undefined) delete result[key];
  return result;
}

export function setValue(
  draft: Draft,
  field: string | null,
  value: unknown,
  fields?: Fields,
): Draft {
  if (field === null) return { ...draft, path: value as Draft["path"] };
  const parts =
    Object.hasOwn(draft.content, field) || (fields && Object.hasOwn(fields, field))
      ? [field]
      : field.split(".");
  return { ...draft, content: update(draft.content, parts, value) as Draft["content"] };
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(
      ([k, v]) => Object.hasOwn(b, k) && equal(v, (b as Record<string, unknown>)[k]),
    )
  );
}

export function changedContentFields(draft: Draft, saved: Draft, fields?: Fields) {
  const changed: string[] = [];
  function visit(path: string, a: unknown, b: unknown, field?: Fields[string]) {
    if (equal(a, b)) return;
    if (field?.type === "group") {
      const previous = changed.length;
      for (const [k, f] of Object.entries(field.fields))
        visit(path + "." + k, child(a, k), child(b, k), f);
      if (previous === changed.length) changed.push(path);
    } else if (
      field?.type === "array" &&
      Array.isArray(a) &&
      Array.isArray(b) &&
      equal(
        a.map((row) => row.id),
        b.map((row) => row.id),
      )
    ) {
      a.forEach((row, i) => {
        for (const [k, f] of Object.entries(field.fields))
          visit(path + "." + row.id + "." + k, row[k], b[i][k], f);
      });
    } else changed.push(path);
  }
  for (const name of new Set([...Object.keys(saved.content), ...Object.keys(draft.content)]))
    visit(name, draft.content[name], saved.content[name], fields?.[name]);
  return changed;
}

export function changedFields(draft: Draft | null | undefined, saved: Draft | null) {
  if (!draft || !saved || draft === saved) return [];
  const changed = changedContentFields(draft, saved);
  return draft.path === saved.path ? changed : [...changed, "path"];
}

export function mergeDraft(base: Draft, mine: Draft, latest: Draft, fields?: Fields) {
  let merged = latest;
  const differences: Difference[] = [];
  const remoteChanges = changedContentFields(latest, base, fields);
  const paths = new Set<string | null>([null]);
  for (const changed of changedContentFields(mine, base, fields)) {
    // A structural edit of an array overlaps edits to its rows.
    paths.add(remoteChanges.find((path) => changed.startsWith(path + ".")) ?? changed);
  }
  for (const field of paths) {
    const get = (draft: Draft) => (field === null ? draft.path : fieldValue(draft.content, field));
    if (equal(get(base), get(mine)) || equal(get(mine), get(latest))) continue;
    if (!equal(get(base), get(latest)))
      differences.push({ field, mine: get(mine), latest: get(latest) });
    merged = setValue(merged, field, get(mine), fields);
  }
  return { merged, differences };
}
