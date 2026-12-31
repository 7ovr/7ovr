import type { Draft } from "@/postgres/index";
import { characterCount, type Fields } from "@/schema";
import { pathname } from "@/routing";
import { linkedEntryId, urlHref } from "@/url";
import { changedContentFields } from "@/admin/merge-draft";
import { fieldLabel } from "@/admin/client";

type Translate = (key: string) => string;

export function checkedPath(path: string | null | undefined) {
  if (!path?.trim()) return null;
  try {
    return pathname(path);
  } catch {
    return null;
  }
}

export function clearFieldErrors(errors: Record<string, string>, name: string) {
  return Object.fromEntries(
    Object.entries(errors).filter(
      ([key]) => key !== name && !key.startsWith(name + ".") && !name.startsWith(key + "."),
    ),
  );
}

export function publicationFields(
  fields: Fields,
  draft: Draft,
  shared: boolean,
  t: Translate,
  live = false,
) {
  const labels = new Map<string, string>();
  const errors = new Map<string, string>();
  const links = new Map<string, string>();
  function visit(
    definitions: Fields,
    content: Record<string, unknown>,
    prefix: string,
    parent: string,
  ) {
    for (const [key, field] of Object.entries(definitions)) {
      if (!prefix && Boolean(field.localized) === shared) continue;
      const name = prefix + key;
      const title = parent + (field.label ?? t(fieldLabel(key)));
      labels.set(name, title);
      const value = Object.hasOwn(content, key) ? content[key] : undefined;
      if (value == null || (typeof value === "string" && !value.trim())) {
        if (field.required) errors.set(name, "Required to publish.");
      } else if (field.type === "number") {
        if (typeof value !== "number") errors.set(name, "Enter a number, such as 12.50.");
        else if (!live && field.min !== undefined && value < field.min)
          errors.set(name, "This number is too low.");
      } else if (
        field.type === "text" &&
        !live &&
        field.maxLength &&
        typeof value === "string" &&
        characterCount(value) > field.maxLength
      ) {
        errors.set(name, "Shorten this text before publishing.");
      } else if (field.type === "group" && typeof value === "object") {
        visit(field.fields, value as Record<string, unknown>, name + ".", title + " / ");
      } else if (field.type === "array" && Array.isArray(value)) {
        if (value.length < Math.max(field.minRows ?? 0, field.required ? 1 : 0))
          errors.set(name, "Check the number of items.");
        value.forEach((row, index) => {
          visit(field.fields, row, name + "." + row.id + ".", title + " " + (index + 1) + " / ");
        });
      } else if (field.type === "image" && typeof value === "object" && "alt" in value) {
        if (!("decorative" in value && value.decorative) && !String(value.alt).trim())
          errors.set(name, "Add alt text or mark the image as decorative.");
      } else if ((field.type === "link" || field.type === "url") && typeof value === "string") {
        const id = field.type === "link" && linkedEntryId(value);
        if (id) links.set(name, id);
        else if (!urlHref(value))
          errors.set(name, "Enter a web address, a site path, or a fragment.");
      }
    }
  }
  visit(fields, draft.content, "", "");
  return { labels, errors, links };
}

export function publicationChanges(
  fields: Fields,
  draft: Draft,
  live: Draft | null,
  labels: ReadonlyMap<string, string>,
) {
  const before = live ?? { revision: 0, path: null, content: {} };
  const changes = new Map<string, string>();
  for (const name of changedContentFields(draft, before, fields)) {
    const [root = name] = name.split(".");
    const key = labels.has(name) ? name : root;
    changes.set(key, labels.get(key) ?? fieldLabel(key));
  }
  return Array.from(changes, ([name, title]) => ({ name, title }));
}

export function hasSharedLinks(fields: Fields, nested = false): boolean {
  return Object.values(fields).some(
    (field) =>
      (nested || !field.localized) &&
      (field.type === "link" ||
        ((field.type === "group" || field.type === "array") && hasSharedLinks(field.fields, true))),
  );
}

export function unavailableLinks(
  links: ReadonlyMap<string, string>,
  locales: readonly string[],
  targets: readonly { id: string; locale: string }[],
) {
  const available = new Set(targets.map(({ id, locale }) => id + "/" + locale));
  return Array.from(links, ([name, id]) => ({
    name,
    missing: locales.filter((locale) => !available.has(id + "/" + locale)),
  })).filter(({ missing }) => missing.length);
}

export function livePagePath(row?: { liveRevision: number | null; publicPath: string | null }) {
  const path = row?.publicPath;
  return row?.liveRevision && path?.startsWith("/") && urlHref(path) ? path : null;
}
