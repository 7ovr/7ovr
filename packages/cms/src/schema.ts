import { linkedEntryId, urlHref } from "@/url";

interface FieldOptions {
  readonly label?: string;
  readonly help?: string;
  readonly multiline?: boolean;
  readonly section?: string;
  readonly localized?: boolean;
  readonly required?: boolean;
}

export type Field = FieldOptions &
  (
    | {
        readonly type: "text";
        readonly format?: "markdown";
        readonly maxLength?: number;
        readonly recommendedLength?: number;
      }
    | { readonly type: "number"; readonly min?: number }
    | { readonly type: "date" }
    | { readonly type: "url" }
    | { readonly type: "link" }
    | { readonly type: "select"; readonly options: readonly { label: string; value: string }[] }
    | { readonly type: "checkbox" }
    | { readonly type: "image"; readonly recommendedWidth?: number; readonly aspectRatio?: number }
    | { readonly type: "group"; readonly fields: Fields; readonly rowLabel?: string }
    | {
        readonly type: "array";
        readonly fields: Fields;
        readonly rowLabel?: string;
        readonly minRows?: number;
        readonly maxRows?: number;
      }
    | {
        readonly type: "computed";
        readonly operation: "sum" | "difference" | "product";
        readonly operands: readonly string[];
      }
    | {
        readonly type: "computed";
        readonly operation: "concat";
        readonly operands: readonly string[];
        readonly separator?: string;
      }
  );

export type Fields = Readonly<Record<string, Field>>;

export interface CollectionDefinition {
  readonly label?: { readonly singular: string; readonly plural: string };
  readonly fields: Fields;
  readonly rowLabel?: string;
  readonly columns?: readonly string[];
}

export type ContentKind = "pages" | "posts" | "collections";

export interface SiteConfig {
  readonly locales: readonly string[];
  readonly defaultLocale: string;
  readonly prefixDefaultLocale?: boolean;
  readonly reservedPaths?: readonly string[];
  readonly pages?: Readonly<Record<string, Fields>>;
  readonly hostPages?: readonly string[];
  readonly posts?: Readonly<Record<string, Fields>>;
  readonly collections?: Readonly<Record<string, CollectionDefinition>>;
}

export interface ImageValue {
  id: string;
  alt: string;
  decorative?: boolean;
}

export interface ContentObject {
  [key: string]: ContentValue;
}
export type ContentValue = string | number | boolean | ImageValue | ContentObject | ContentObject[];

type FieldValue<F extends Field> = F extends {
  type: "group";
  fields: infer Children extends Fields;
}
  ? ContentValues<Children>
  : F extends { type: "array"; fields: infer Children extends Fields }
    ? ({ id: string } & ContentValues<Children>)[]
    : F extends { type: "image" }
      ? ImageValue
      : F extends { type: "number" }
        ? number
        : F extends { type: "checkbox" }
          ? boolean
          : F extends { type: "select"; options: readonly { value: infer Value extends string }[] }
            ? Value
            : F extends { type: "computed"; operation: "sum" | "difference" | "product" }
              ? number
              : string;
type AlwaysPresent<F extends Field> = F extends { required: true }
  ? true
  : F extends { type: "computed"; operation: "sum" | "difference" }
    ? true
    : false;
export type ContentValues<F extends Fields> = {
  [K in keyof F as AlwaysPresent<F[K]> extends true ? K : never]: FieldValue<F[K]>;
} & {
  [K in keyof F as AlwaysPresent<F[K]> extends true ? never : K]?: FieldValue<F[K]>;
};

type CollectionFields<C extends SiteConfig, N extends CollectionName<C>> = NonNullable<
  C["collections"]
>[N] extends { fields: infer F extends Fields }
  ? F
  : never;
export type CollectionName<C extends SiteConfig> = keyof NonNullable<C["collections"]> & string;
export type CollectionItem<C extends SiteConfig, N extends CollectionName<C>> = {
  id: string;
} & ContentValues<CollectionFields<C, N>>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}

export function defineFields<const F extends Fields>(fields: F): F {
  validateDefinitions(fields, "", new Set(), true);
  return fields;
}

export function defineConfig<const C extends SiteConfig>(config: C): C {
  if (!Array.isArray(config.locales) || !config.locales.length)
    throw new Error("Configure at least one locale");
  const seen = new Set<string>();
  for (const locale of config.locales) {
    if (
      typeof locale !== "string" ||
      Intl.getCanonicalLocales(locale)[0] !== locale ||
      seen.has(locale)
    )
      throw new Error("Expected a unique canonical locale: " + locale);
    seen.add(locale);
  }
  if (!seen.has(config.defaultLocale)) throw new Error("Default locale must be configured");
  if (config.prefixDefaultLocale !== undefined && typeof config.prefixDefaultLocale !== "boolean")
    throw new TypeError("prefixDefaultLocale must be boolean");
  if (
    config.hostPages &&
    (!Array.isArray(config.hostPages) ||
      config.hostPages.some((name) => !Object.hasOwn(config.pages ?? {}, name)))
  )
    throw new Error("Unknown host page");
  for (const group of [config.pages, config.posts]) {
    if (group === undefined) continue;
    if (!isRecord(group)) throw new TypeError("Expected content definitions");
    for (const [key, fields] of Object.entries(group)) {
      if (!key || !isRecord(fields)) throw new TypeError("Invalid content definition: " + key);
      validateDefinitions(fields, "", new Set(), false);
    }
  }
  if (config.collections !== undefined) {
    if (!isRecord(config.collections)) throw new TypeError("Expected collection definitions");
    for (const [name, definition] of Object.entries(config.collections))
      validateCollection(name, definition);
  }
  return config;
}

const listable = ["text", "number", "date", "url", "select", "checkbox", "computed"];

function validateCollection(name: string, definition: unknown) {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name) || name === "pages" || name === "posts")
    throw new TypeError("Invalid collection name: " + name);
  if (
    !isRecord(definition) ||
    !isRecord(definition.fields) ||
    !Object.keys(definition.fields).length
  )
    throw new TypeError("Expected collection fields: " + name);
  const fields = definition.fields;
  if (Object.hasOwn(fields, "id"))
    throw new TypeError("Reserved collection field: " + name + ".id");
  validateDefinitions(fields, "", new Set(), true);
  if (definition.label !== undefined) {
    const label = definition.label;
    if (
      !isRecord(label) ||
      [label.singular, label.plural].some((text) => typeof text !== "string" || !text.trim())
    )
      throw new TypeError("Invalid label on collection " + name);
  }
  if (definition.rowLabel !== undefined) {
    const field =
      typeof definition.rowLabel === "string" && Object.hasOwn(fields, definition.rowLabel)
        ? fields[definition.rowLabel]
        : undefined;
    if (!isRecord(field) || field.type !== "text")
      throw new TypeError("Invalid rowLabel on collection " + name);
  }
  if (definition.columns !== undefined) {
    const columns = definition.columns;
    if (!Array.isArray(columns) || new Set(columns).size !== columns.length)
      throw new TypeError("Invalid columns on collection " + name);
    for (const column of columns) {
      const field =
        typeof column === "string" && Object.hasOwn(fields, column) ? fields[column] : undefined;
      if (!isRecord(field) || !listable.includes(field.type as string))
        throw new TypeError("Invalid column on collection " + name + ": " + String(column));
    }
  }
}

export function collectionRowLabel(definition: CollectionDefinition): string | undefined {
  if (definition.rowLabel) return definition.rowLabel;
  const text = (key: string) => definition.fields[key]?.type === "text";
  if (Object.hasOwn(definition.fields, "title") && text("title")) return "title";
  return Object.keys(definition.fields).find(text);
}

export function kindFields(
  config: SiteConfig,
  kind: ContentKind,
  model: string,
): Fields | undefined {
  const group = config[kind];
  const definition = group && Object.hasOwn(group, model) ? group[model] : undefined;
  if (!definition) return undefined;
  return kind === "collections"
    ? (definition as CollectionDefinition).fields
    : (definition as Fields);
}

function validateComputed(
  fields: Record<string, unknown>,
  key: string,
  field: Record<string, unknown>,
) {
  const numeric = ["sum", "difference", "product"].includes(field.operation as string);
  if (!numeric && field.operation !== "concat") throw new TypeError("Invalid operation on " + key);
  for (const option of ["required", "multiline"])
    if (field[option] !== undefined) throw new TypeError("Invalid " + option + " on " + key);
  if (
    field.separator !== undefined &&
    (field.operation !== "concat" || typeof field.separator !== "string")
  )
    throw new TypeError("Invalid separator on " + key);
  const operands = field.operands;
  if (
    !Array.isArray(operands) ||
    operands.length < (field.operation === "difference" ? 2 : 1) ||
    operands.some((operand) => typeof operand !== "string")
  )
    throw new TypeError("Expected operands: " + key);
  const allowed = numeric ? ["number"] : ["text", "number", "date", "select", "url"];
  const visiting = new Set<string>();
  function visit(name: string, definition: Record<string, unknown>) {
    if (visiting.has(name)) throw new TypeError("Invalid circular operand on " + key);
    visiting.add(name);
    for (const operand of definition.operands as string[]) {
      const target = Object.hasOwn(fields, operand) ? fields[operand] : undefined;
      if (!isRecord(target)) throw new TypeError("Unknown operand on " + key + ": " + operand);
      if (target.type === "computed") {
        const targetNumeric = target.operation !== "concat";
        if (numeric && !targetNumeric)
          throw new TypeError("Invalid operand on " + key + ": " + operand);
        if (Array.isArray(target.operands)) visit(operand, target);
      } else if (!allowed.includes(target.type as string))
        throw new TypeError("Invalid operand on " + key + ": " + operand);
    }
    visiting.delete(name);
  }
  visit(key, field);
}

export function computedLocalized(fields: Fields, name: string, seen = new Set<string>()): boolean {
  const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
  if (!field || seen.has(name)) return false;
  if (field.type !== "computed") return Boolean(field.localized);
  seen.add(name);
  return (
    Boolean(field.localized) || field.operands.some((key) => computedLocalized(fields, key, seen))
  );
}

export function storedFields<V extends Record<string, unknown>>(fields: Fields, values: V): V {
  const stale = Object.keys(values).filter(
    (key) => Object.hasOwn(fields, key) && fields[key]!.type === "computed",
  );
  if (!stale.length) return values;
  const result: Record<string, unknown> = { ...values };
  for (const key of stale) delete result[key];
  return result as V;
}

function bounded(value: number) {
  return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, value));
}

function computedNumber(value: number) {
  return Number(value.toFixed(10));
}

export function computeFields(
  fields: Fields,
  values: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...values };
  const names = Object.keys(fields).filter((key) => fields[key]!.type === "computed");
  if (!names.length) return result;
  for (const name of names) delete result[name];
  const active = new Set<string>();
  const broken = new Set<string>();
  function operand(name: string): unknown {
    const field = Object.hasOwn(fields, name) ? fields[name] : undefined;
    if (!field) return undefined;
    if (field.type !== "computed") return Object.hasOwn(values, name) ? values[name] : undefined;
    if (Object.hasOwn(result, name)) return result[name];
    if (active.has(name)) return undefined;
    active.add(name);
    const inputs = field.operands.map(operand);
    active.delete(name);
    let value: string | number | undefined;
    if (field.operation === "concat") {
      const parts = inputs
        .map((input) =>
          typeof input === "number" && Number.isFinite(input)
            ? String(input)
            : typeof input === "string"
              ? input.trim()
              : "",
        )
        .filter(Boolean);
      value = parts.length ? parts.join(field.separator ?? " ") : undefined;
    } else if (
      field.operands.some(
        (key, index) =>
          broken.has(key) || (inputs[index] != null && typeof inputs[index] !== "number"),
      )
    ) {
      broken.add(name);
    } else {
      const numbers = inputs.map((input) =>
        typeof input === "number" && Number.isFinite(input) ? input : undefined,
      );
      if (field.operation === "product")
        value = numbers.every((number) => number !== undefined)
          ? computedNumber(numbers.reduce<number>((total, number) => bounded(total * number!), 1))
          : undefined;
      else if (field.operation === "sum")
        value = computedNumber(
          numbers.reduce<number>((total, number) => bounded(total + (number ?? 0)), 0),
        );
      else
        value = computedNumber(
          numbers
            .slice(1)
            .reduce<number>((total, number) => bounded(total - (number ?? 0)), numbers[0] ?? 0),
        );
    }
    if (value !== undefined) result[name] = value;
    return value;
  }
  for (const name of names) operand(name);
  return result;
}

function validateDefinitions(
  fields: Record<string, unknown>,
  prefix: string,
  ancestors: Set<object>,
  computed: boolean,
) {
  if (ancestors.has(fields)) throw new TypeError("Invalid circular field: " + prefix);
  ancestors.add(fields);
  for (const [key, field] of Object.entries(fields)) {
    const name = prefix + key;
    if (
      !key ||
      !isRecord(field) ||
      ![
        "text",
        "number",
        "date",
        "url",
        "link",
        "select",
        "checkbox",
        "image",
        "group",
        "array",
        "computed",
      ].includes(field.type as string)
    )
      throw new TypeError("Invalid field: " + name);
    if (field.type === "computed") {
      if (prefix || !computed)
        throw new TypeError("Computed fields belong to the top level of a collection: " + name);
      validateComputed(fields, key, field);
    } else if (
      field.operation !== undefined ||
      field.operands !== undefined ||
      field.separator !== undefined
    )
      throw new TypeError("Unexpected formula on " + name);
    if (field.type === "select") {
      if (!Array.isArray(field.options) || !field.options.length)
        throw new TypeError("Expected select options: " + name);
      const values = new Set<string>();
      for (const option of field.options) {
        if (
          !isRecord(option) ||
          typeof option.label !== "string" ||
          !option.label.trim() ||
          typeof option.value !== "string" ||
          !option.value.trim() ||
          values.has(option.value)
        )
          throw new TypeError("Invalid select option: " + name);
        values.add(option.value);
      }
    } else if (field.options !== undefined) throw new TypeError("Unexpected options: " + name);
    if (
      field.section !== undefined &&
      (typeof field.section !== "string" ||
        !field.section.trim() ||
        field.section.trim() !== field.section)
    )
      throw new TypeError("Invalid section on " + name);
    for (const option of ["label", "help"]) {
      if (
        field[option] !== undefined &&
        (typeof field[option] !== "string" || !field[option].trim())
      )
        throw new TypeError("Invalid " + option + " on " + name);
    }
    for (const bound of ["recommendedWidth", "aspectRatio"]) {
      const size = field[bound];
      if (
        size !== undefined &&
        (field.type !== "image" ||
          typeof size !== "number" ||
          !Number.isFinite(size) ||
          size <= 0 ||
          (bound === "recommendedWidth" && !Number.isSafeInteger(size)))
      )
        throw new TypeError("Invalid " + bound + " on " + name);
    }
    for (const bound of ["maxLength", "recommendedLength"]) {
      const value = field[bound];
      if (
        value !== undefined &&
        (field.type !== "text" ||
          typeof value !== "number" ||
          !Number.isSafeInteger(value) ||
          value < 1)
      )
        throw new TypeError("Invalid " + bound + " on " + name);
    }
    if (field.min !== undefined && (field.type !== "number" || !Number.isFinite(field.min)))
      throw new TypeError("Invalid min on " + name);
    if (
      typeof field.maxLength === "number" &&
      typeof field.recommendedLength === "number" &&
      field.recommendedLength > field.maxLength
    )
      throw new TypeError("Invalid recommendedLength on " + name);
    if (field.multiline && field.type !== "text")
      throw new TypeError("Invalid multiline on " + name);
    if (
      field.format !== undefined &&
      (field.type !== "text" || field.format !== "markdown" || field.multiline === false)
    )
      throw new TypeError("Invalid text format on " + name);
    for (const option of ["localized", "required", "multiline"]) {
      if (field[option] !== undefined && typeof field[option] !== "boolean")
        throw new TypeError("Invalid " + option + " on " + name);
    }
    if (prefix && (field.localized !== undefined || field.section !== undefined))
      throw new TypeError("Nested fields inherit localization and section: " + name);
    const container = field.type === "group" || field.type === "array";
    if (key.includes(".")) {
      const root = fields[key.slice(0, key.indexOf("."))];
      if (
        prefix ||
        container ||
        (isRecord(root) && (root.type === "group" || root.type === "array"))
      )
        throw new TypeError("Invalid nested field key: " + name);
    }
    if (!container && (field.fields !== undefined || field.rowLabel !== undefined))
      throw new TypeError("Invalid nested fields on " + name);
    for (const bound of ["minRows", "maxRows"]) {
      const value = field[bound];
      if (
        value !== undefined &&
        (field.type !== "array" ||
          typeof value !== "number" ||
          !Number.isSafeInteger(value) ||
          value < 0)
      )
        throw new TypeError("Invalid " + bound + " on " + name);
    }
    if (!container) continue;
    if (!isRecord(field.fields) || !Object.keys(field.fields).length)
      throw new TypeError("Expected nested fields: " + name);
    if (field.type === "array" && Object.hasOwn(field.fields, "id"))
      throw new TypeError("Reserved array row field: " + name + ".id");
    if (
      typeof field.maxRows === "number" &&
      field.maxRows <
        Math.max(
          typeof field.minRows === "number" ? field.minRows : 0,
          field.required === true ? 1 : 0,
        )
    )
      throw new TypeError("Invalid row bounds on " + name);
    if (field.rowLabel !== undefined) {
      const child =
        typeof field.rowLabel === "string" &&
        Object.hasOwn(field.fields, field.rowLabel) &&
        field.fields[field.rowLabel];
      if (!isRecord(child) || child.type !== "text")
        throw new TypeError("Invalid rowLabel on " + name);
    }
    validateDefinitions(field.fields, name + ".", ancestors, false);
  }
  ancestors.delete(fields);
}

export function modelFields(models: SiteConfig["pages"], name: string, model = name): Fields {
  const fields = models && Object.hasOwn(models, name) ? models[name] : undefined;
  if (!fields) throw new Error("Unknown model: " + model);
  return fields;
}

export function characterCount(text: string) {
  let count = 0;
  for (const _point of text) count++;
  return count;
}

export function validateContent(
  fields: Fields,
  scope: "shared" | "localized",
  values: unknown,
  mode: "draft" | "publish",
  onImage?: (id: string) => void,
): void {
  validateFields(fields, scope, values, mode, "", onImage);
}

export function validatePublishedFields(fields: Fields, values: unknown): void {
  validateFields(fields, "combined", values, "publish", "");
}

export function validateLiveShared(fields: Fields, values: unknown) {
  validateFields(fields, "shared", values, "live", "");
}

function validateFields(
  fields: Fields,
  scope: "shared" | "localized" | "combined",
  values: unknown,
  mode: "draft" | "publish" | "live",
  prefix: string,
  onImage?: (id: string) => void,
): void {
  if (!isRecord(values))
    throw new TypeError("Expected content object" + (prefix ? ": " + prefix.slice(0, -1) : ""));
  for (const [key, value] of Object.entries(values)) {
    const path = prefix + key;
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (!field) {
      if (scope === "combined") continue;
      throw new Error("Unknown field: " + path);
    }
    if (field.type === "computed") {
      if (scope === "combined") continue;
      throw new TypeError("Invalid value for computed field: " + path);
    }
    if (!prefix && scope !== "combined" && Boolean(field.localized) !== (scope === "localized"))
      throw new Error("Wrong scope: " + key);
    if (field.type === "group") {
      validateFields(field.fields, scope, value, mode, path + ".", onImage);
    } else if (field.type === "array") {
      if (!Array.isArray(value)) throw new TypeError("Invalid array: " + path);
      if (field.maxRows !== undefined && value.length > field.maxRows)
        throw new Error("Invalid array length: " + path);
      if (mode !== "draft" && value.length < Math.max(field.minRows ?? 0, field.required ? 1 : 0))
        throw new Error("Invalid array length: " + path);
      const ids = new Set<string>();
      for (const row of value) {
        if (
          !isRecord(row) ||
          typeof row.id !== "string" ||
          !uuid.test(row.id) ||
          ids.has(row.id.toLowerCase())
        )
          throw new TypeError("Invalid array row ID: " + path);
        const { id, ...children } = row;
        ids.add(id.toLowerCase());
        validateFields(field.fields, scope, children, mode, path + "." + id + ".", onImage);
      }
    } else if (field.type === "image") {
      if (
        !isRecord(value) ||
        typeof value.id !== "string" ||
        !uuid.test(value.id) ||
        typeof value.alt !== "string" ||
        (value.decorative !== undefined && typeof value.decorative !== "boolean")
      )
        throw new TypeError("Invalid image: " + path);
      if (mode !== "draft" && !value.alt.trim() && !value.decorative)
        throw new Error("Missing image alt text: " + path);
      onImage?.(value.id);
    } else if (field.type === "url" || field.type === "link") {
      if (
        typeof value !== "string" ||
        (value !== "" && !urlHref(value) && !(field.type === "link" && linkedEntryId(value)))
      )
        throw new TypeError("Invalid URL: " + path);
    } else if (
      field.type === "text" &&
      typeof value === "string" &&
      mode === "publish" &&
      scope !== "combined" &&
      field.maxLength &&
      characterCount(value) > field.maxLength
    ) {
      throw new Error("Invalid text length: " + path);
    } else if (field.type === "date") {
      if (
        typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        value.startsWith("0000")
      )
        throw new TypeError("Invalid date: " + path);
      const time = Date.parse(value + "T00:00:00Z");
      if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value)
        throw new TypeError("Invalid date: " + path);
    } else if (field.type === "select") {
      if (!field.options.some((option) => option.value === value))
        throw new TypeError("Invalid select value: " + path);
    } else if (field.type === "checkbox") {
      if (typeof value !== "boolean") throw new TypeError("Invalid value: " + path);
    } else if (field.type === "number" ? !Number.isFinite(value) : typeof value !== "string")
      throw new TypeError("Invalid value: " + path);
    else if (
      field.type === "number" &&
      mode === "publish" &&
      scope !== "combined" &&
      field.min !== undefined &&
      Number(value) < field.min
    )
      throw new Error("Invalid number: " + path);
  }
  if (mode !== "draft") {
    for (const [key, field] of Object.entries(fields)) {
      if (
        !field.required ||
        (!prefix && scope !== "combined" && Boolean(field.localized) !== (scope === "localized"))
      )
        continue;
      const value = values[key];
      if (!Object.hasOwn(values, key) || (typeof value === "string" && !value.trim()))
        throw new Error("Missing required field: " + prefix + key);
    }
  }
}
const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
