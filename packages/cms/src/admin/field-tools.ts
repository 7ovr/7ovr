import { fieldLabel } from "@/admin/client";
import type { ContentObject, Field, Fields } from "@/schema";

export function duplicateRow(row: ContentObject, fields: Fields): ContentObject {
  function clone(content: ContentObject, definitions: Fields): ContentObject {
    const next = { ...content };
    for (const [key, field] of Object.entries(definitions)) {
      const value = content[key];
      if (field.type === "array" && Array.isArray(value))
        next[key] = value.map((item) => duplicateRow(item, field.fields));
      if (field.type === "group" && value && typeof value === "object" && !Array.isArray(value))
        next[key] = clone(value as ContentObject, field.fields);
    }
    return next;
  }
  return { ...clone(row, fields), id: crypto.randomUUID() };
}

export interface Removal {
  row: ContentObject;
  index: number;
}
export function restoreRow(rows: ContentObject[], removed: Removal, limit?: number) {
  if (
    (limit !== undefined && rows.length >= limit) ||
    rows.some((item) => item.id === removed.row.id)
  )
    return null;
  const next = rows.slice();
  next.splice(removed.index, 0, removed.row);
  return next;
}

export function fieldIndex(fields: Fields, content: ContentObject, t: (key: string) => string) {
  const result = new Map<string, { title: string; field: Field; section: string }>();
  function visit(
    definitions: Fields,
    values: ContentObject,
    prefix: string,
    parent: string,
    section?: string,
  ) {
    for (const [key, field] of Object.entries(definitions)) {
      const name = prefix + key;
      const title = parent + (field.label ?? t(fieldLabel(key)));
      const group = section ?? field.section ?? "General";
      result.set(name, { title, field, section: group });
      const value = Object.hasOwn(values, key) ? values[key] : undefined;
      if (field.type === "group")
        visit(field.fields, (value ?? {}) as ContentObject, name + ".", title + " / ", group);
      if (field.type === "array" && Array.isArray(value))
        value.forEach((row, index) => {
          const caption = field.rowLabel && row[field.rowLabel];
          const label =
            typeof caption === "string" && caption.trim()
              ? " · " + caption.trim().slice(0, 60)
              : "";
          visit(
            field.fields,
            row,
            name + "." + row.id + ".",
            title + " " + (index + 1) + label + " / ",
            group,
          );
        });
    }
  }
  visit(fields, content, "", "");
  return result;
}
