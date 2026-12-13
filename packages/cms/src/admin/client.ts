import type { SiteConfig } from "@/schema";
import type { openStore } from "@/postgres/index";

export type Row = Awaited<ReturnType<ReturnType<typeof openStore>["listEntries"]>>[number];
export type Catalog = {
  site: SiteConfig;
  entries: Row[];
  pendingRefreshes: Awaited<ReturnType<ReturnType<typeof openStore>["listPendingRefreshes"]>>;
};
export type Kind = "pages" | "posts";
export type PublicationState = "Not started" | "Draft" | "Published" | "Changed";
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
function requestMessage(status: number, url: string, detail: unknown) {
  if (status === 503 && detail === "editor_not_configured")
    return "Run npx cms-credentials and set CMS_ADMIN_PASSWORD_HASH and BETTER_AUTH_SECRET.";
  if (status >= 500) return "The CMS is temporarily unavailable. Try again in a moment.";
  if (status === 429) return "Too many requests. Wait a moment before trying again.";
  if (status === 403) return "You do not have permission to complete this action.";
  if (status === 401)
    return url === "/api/cms/auth/password" ? "Incorrect password." : "Sign in to continue.";
  if (typeof detail === "string" && detail.trim()) return detail;
  return "The CMS could not complete this action. Check your input and try again.";
}

export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...options, cache: "no-store" });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new RequestError("The CMS is unreachable. Check your connection and try again.", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new RequestError(requestMessage(response.status, url, body?.error), response.status);
  return body;
}
export function post<T>(body: unknown, url = endpoint) {
  return api<T>(url, {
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
export function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The CMS couldn’t complete this action. Try again.";
}
