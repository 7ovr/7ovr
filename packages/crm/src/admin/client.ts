import { detail, listing, unreadCount, type Search, type Folder, type Mutation } from "@/contract";

export interface Page {
  folder: Folder;
  form: string;
  search: string;
  cursors: string[];
}

const endpoint = "/api/crm/inbox";
export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly auth: "crm" | "cms",
  ) {
    super("Inbox request failed");
  }
}

async function request(
  url: string,
  body?: Mutation | Search | { password: string } | Record<string, never>,
): Promise<unknown> {
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    ...(body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const cms =
      typeof result === "object" && result !== null && "auth" in result && result.auth === "cms";
    throw new RequestError(response.status, cms ? "cms" : "crm");
  }
  return result;
}

export async function entries(page: Page) {
  const params = new URLSearchParams({ folder: page.folder });
  if (page.form) params.set("form", page.form);
  const before = page.cursors.at(-1);
  if (before) params.set("before", before);
  return listing.parse(
    await request(
      endpoint + "?" + params,
      page.search ? { action: "search", query: page.search } : undefined,
    ),
  );
}

export async function fetchUnread() {
  return unreadCount.parse(await request(endpoint + "?view=unread")).unread;
}

export function change(command: Mutation) {
  return request(endpoint, command);
}

export async function openSubmission(id: string) {
  const record = detail.parse(await request(endpoint + "?id=" + encodeURIComponent(id)));
  if (!record.read) await change({ id, action: "read" });
  return record;
}

export function signIn(auth: "crm" | "cms", password: string) {
  return request("/api/" + auth + "/auth/password", { password });
}

export function signOut(auth: "crm" | "cms") {
  return request("/api/" + auth + "/auth/sign-out", {});
}
