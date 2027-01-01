import type { ZodType } from "zod";
import type { ContentKind, SiteConfig } from "@/schema";
import type { openStore } from "@/postgres/index";

export type Row = Awaited<ReturnType<ReturnType<typeof openStore>["listEntries"]>>[number];
export type Catalog = {
  publicOrigin?: string | undefined;
  draftRecovery?: boolean | undefined;
  site: SiteConfig;
  entries: Row[];
  pendingRefreshes: Awaited<ReturnType<ReturnType<typeof openStore>["listPendingRefreshes"]>>;
};
export type Kind = ContentKind;
export function sectionOf(row: Pick<Row, "kind" | "model">) {
  return row.kind === "collections" ? row.model : row.kind;
}
export function sectionKind(section: string): Kind {
  return section === "pages" || section === "posts" ? section : "collections";
}
export type PublicationState = "Not started" | "Draft" | "Published" | "Changed";
export const recoveryKeyTimeout = 8000;
export const draftReadTimeout = 30000;
export const endpoint = "/api/cms/edit";
export const sharedScope = "";
export class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
const failed = "The CMS could not complete this action. Check your input and try again.";
function requestMessage(status: number, url: string, detail: unknown) {
  if (status === 422 && detail === "Unknown or incomplete image upload")
    return "An image is unavailable. Replace or remove it before saving.";
  if (status === 503 && detail === "editor_not_configured")
    return "Run npx cms-credentials and set CMS_ADMIN_PASSWORD_HASH and BETTER_AUTH_SECRET.";
  if (status >= 500) return "The CMS is temporarily unavailable. Try again in a moment.";
  if (status === 429) return "Too many requests. Wait a moment before trying again.";
  if (status === 403) return "You do not have permission to complete this action.";
  if (status === 401)
    return url === "/api/cms/auth/password" ? "Incorrect password." : "Sign in to continue.";
  if (typeof detail === "string" && detail.trim()) return detail;
  return failed;
}

export async function api<T>(schema: ZodType<T>, url: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
  } catch (error) {
    if (!(error instanceof TypeError) && !options?.signal?.aborted) throw error;
    throw new RequestError("The CMS is unreachable. Check your connection and try again.", 0);
  }
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const detail = body && typeof body === "object" && "error" in body ? body.error : undefined;
    throw new RequestError(requestMessage(response.status, url, detail), response.status);
  }
  if (options?.signal?.aborted)
    throw new RequestError("The CMS is unreachable. Check your connection and try again.", 0);
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new RequestError("The CMS returned an invalid response. Try again.", 502);
  return parsed.data;
}
export function post<T>(schema: ZodType<T>, body: unknown, url = endpoint) {
  return api(schema, url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
const fieldLabels: Record<string, string> = {
  seoTitle: "SEO title",
  seoDescription: "SEO description",
  seoImage: "SEO image",
};
export function label(key: string) {
  const custom = Object.hasOwn(fieldLabels, key) ? fieldLabels[key] : undefined;
  if (custom !== undefined) return custom;
  const words = key
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([a-zA-Z])(\d+)/g, "$1 $2")
    .replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
}
export function translated(text: string, translations?: Readonly<Record<string, string>>) {
  return translations && Object.hasOwn(translations, text) ? (translations[text] ?? text) : text;
}
export function modelLabel(model: string, translations?: Readonly<Record<string, string>>) {
  return translated(label(model), translations);
}
export function collectionLabels(
  site: SiteConfig,
  name: string,
  translations?: Readonly<Record<string, string>>,
  t: (key: string) => string = (key) => key,
) {
  const definition = Object.hasOwn(site.collections ?? {}, name)
    ? site.collections![name]
    : undefined;
  return {
    plural: translated(definition?.label?.plural ?? label(name), translations),
    singular: definition?.label ? translated(definition.label.singular, translations) : t("Item"),
  };
}
export function fieldLabel(key: string) {
  return label(key).replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}
export function pathLabel(path: string) {
  return path
    .split("/")
    .filter(Boolean)
    .map((part) => label(part).replace(/\b(ai|seo)\b/gi, (word) => word.toUpperCase()))
    .join(" / ");
}
export function languageName(locale: string, uiLanguage = "en") {
  try {
    return new Intl.DisplayNames([uiLanguage], { type: "language" }).of(locale) ?? locale;
  } catch {
    return locale.toUpperCase();
  }
}
export function state(row?: Row): PublicationState {
  return !row?.revision
    ? "Not started"
    : !row.liveRevision
      ? "Draft"
      : row.revision === row.liveRevision
        ? "Published"
        : "Changed";
}
const plainMessages: [RegExp, string][] = [
  [
    /^This URL is already published/,
    "Another published page already uses this address. Choose a different one.",
  ],
  [
    /^(Reserved|Path collides|Public path collision)/,
    "This address is taken or reserved by the site. Choose a different one.",
  ],
  [/^Image exceeds 3 MiB/, "This image is over 3 MB. Save a smaller copy and upload that."],
  [
    /^Image exceeds 16 megapixels/,
    "This image is over 16 megapixels. Save a smaller copy and upload that.",
  ],
  [
    /^Invalid image file$/,
    "This image can’t be opened. It may be damaged. Upload another PNG, WebP, or JPEG image.",
  ],
  [
    /^(Invalid image file|Expected a still)/,
    "This file can’t be used. Upload a still PNG, WebP, or JPEG image.",
  ],
  [
    /^Image storage is unavailable/,
    "Image storage is unavailable. Ask your site developer to check it.",
  ],
  [/^Request timed out/, "The CMS is unreachable. Check your connection and try again."],
  [
    /^(Missing|Unknown|Invalid|Wrong scope|Choose a translation|Published paths|Expected|Duplicate|Editor request|Shared fields cannot)/,
    failed,
  ],
];
export function plainMessage(text: string) {
  return plainMessages.find(([pattern]) => pattern.test(text))?.[1] ?? text;
}
export function message(error: unknown) {
  return error instanceof Error ? plainMessage(error.message) : failed;
}
