import {
  validateContent,
  type ContentObject,
  type ContentValue,
  type Field,
  type Fields,
} from "@/schema";

export function filled(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return !!value.trim();
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.values(value).some(filled);
  return true;
}

export function translationFields(fields: Fields, source: ContentObject, target: ContentObject) {
  return Object.entries(fields)
    .filter(([key, field]) => field.localized && Object.hasOwn(source, key) && filled(source[key]))
    .map(([key, field]) => ({
      key,
      field,
      ...candidate(key, field, source[key]!),
      present: Object.hasOwn(target, key) && filled(target[key]),
    }));
}

function candidate(key: string, field: Field, source: ContentValue) {
  try {
    const value = translatedValue(field, source, false);
    validateContent({ [key]: field }, "localized", { [key]: value }, "draft");
    return { value, compatible: filled(value) };
  } catch {
    return { value: source, compatible: false };
  }
}

export function translatedValue(field: Field, value: ContentValue, renewIds = true): ContentValue {
  if (field.type === "array" && Array.isArray(value))
    return value.map((row) => ({
      ...(translatedValue({ type: "group", fields: field.fields }, row, renewIds) as ContentObject),
      id: renewIds ? crypto.randomUUID() : row.id!,
    }));
  if (field.type === "group" && value && typeof value === "object" && !Array.isArray(value)) {
    return Object.fromEntries(
      Object.entries(field.fields).flatMap(([key, child]) =>
        Object.hasOwn(value, key)
          ? [[key, translatedValue(child, (value as ContentObject)[key]!, renewIds)]]
          : [],
      ),
    );
  }
  return value;
}
