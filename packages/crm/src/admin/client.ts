import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import { z } from "zod";
import {
  alertSettings,
  type SetOwnerAlerts,
  contactSort,
  historySort,
  submissionSort,
  inboxStatus,
  direction,
  pageSizes,
  search,
  detail,
  listing,
  unreadCount,
  type Search,
  type ExportOptions,
  type Sort,
  type Folder,
  type PageSize,
  type Detail,
  type Mutation,
  type DeleteContact,
} from "@/contract";

export type Contact = Awaited<ReturnType<typeof resolveContact>>;

export interface Page {
  folder: "inbox" | "contacts";
  sort: Sort;
  status: Exclude<Folder, "contacts">;
  contact?: Contact | undefined;
  pageSize: PageSize;
  form: string;
  search: string;
  number: number;
  before?: string | undefined;
}

export const firstPage = { number: 1, before: undefined };
export const initial: Page = {
  ...firstPage,
  sort: { column: "received", direction: "desc" },
  folder: "inbox",
  status: "inbox",
  pageSize: 10,
  form: "",
  search: "",
};

export function defaultStatus(folder: Page["folder"]) {
  return folder === "contacts" ? "all" : "inbox";
}

export function readLocation(url: URL, basePath?: WorkspaceBase) {
  const params = url.searchParams;
  const contacts =
    basePath && url.pathname.replace(/\/$/, "") === workspacePath(basePath, "contacts");
  const folder = contacts || params.get("folder") === "contacts" ? "contacts" : "inbox";
  const contact =
    folder === "contacts" ? z.uuid().safeParse(params.get("contact")).data : undefined;
  const columns = contact ? historySort : folder === "contacts" ? contactSort : submissionSort;
  const status = params.get("status");
  const page: Page = {
    ...firstPage,
    folder,
    status:
      inboxStatus.safeParse(status === "active" ? "inbox" : status).data ?? defaultStatus(folder),
    search: search.shape.query.safeParse(params.get("q")).data ?? "",
    form:
      z
        .string()
        .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)
        .safeParse(params.get("type")).data ?? "",
    pageSize:
      z.literal(pageSizes).safeParse(Number(params.get("pageSize"))).data ?? initial.pageSize,
    number:
      z
        .int()
        .min(1)
        .max(1000000)
        .safeParse(Number(params.get("page"))).data ?? 1,
    sort: {
      column: columns.safeParse(params.get("sort")).data ?? initial.sort.column,
      direction: direction.safeParse(params.get("direction")).data ?? initial.sort.direction,
    },
  };
  return { page, contact, submission: z.uuid().safeParse(params.get("submission")).data };
}

export function pageUrl(
  current: URL,
  page: Omit<Page, "contact"> & { contact?: Pick<Contact, "id"> | undefined },
  submission?: string,
  basePath?: WorkspaceBase,
) {
  const url = new URL(current);
  if (basePath) url.pathname = workspacePath(basePath, page.folder);
  const fields = {
    folder: !basePath && page.folder === "contacts" ? page.folder : "",
    contact: page.contact?.id,
    submission,
    q: page.search,
    type: page.form,
    status:
      page.status === defaultStatus(page.folder)
        ? ""
        : page.status === "inbox"
          ? "active"
          : page.status,
    sort: page.sort.column === initial.sort.column ? "" : page.sort.column,
    direction: page.sort.direction === initial.sort.direction ? "" : page.sort.direction,
    pageSize: page.pageSize === initial.pageSize ? "" : String(page.pageSize),
    page: page.number === 1 ? "" : String(page.number),
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return url;
}

export async function resolveContact(id: string, signal?: AbortSignal) {
  const profile = z.object({
    email: z.string(),
    name: z.string().nullable(),
    company: z.string().nullable(),
    phone: z.string().nullable(),
    lastSubmission: z.iso.datetime(),
    submissions: z.number().int().positive(),
  });
  return {
    id,
    ...profile.parse(
      await request(endpoint + "?view=contact&id=" + encodeURIComponent(id), undefined, signal),
    ),
  };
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
  body?:
    | SetOwnerAlerts
    | Mutation
    | DeleteContact
    | Search
    | { password: string }
    | Record<string, never>,
  signal?: AbortSignal,
): Promise<unknown> {
  signal?.throwIfAborted();
  const response = await fetch(url, {
    ...(signal && { signal }),
    cache: "no-store",
    referrerPolicy: "no-referrer",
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
  signal?.throwIfAborted();
  if (!response.ok) {
    const cms =
      typeof result === "object" && result !== null && "auth" in result && result.auth === "cms";
    throw new RequestError(response.status, cms ? "cms" : "crm");
  }
  return result;
}

export async function downloadCsv(options: ExportOptions, signal: AbortSignal) {
  const response = await fetch(endpoint, {
    method: "POST",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "export", options }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new RequestError(response.status, body?.auth === "cms" ? "cms" : "crm");
  }
  if (response.headers.get("content-type")?.split(";")[0] !== "text/csv")
    throw new Error("Expected CSV");
  const blob = await response.blob();
  signal.throwIfAborted();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  const names =
    options.language === "pl"
      ? { enquiries: "zgloszenia", contacts: "kontakty", consent: "zgody-newsletter" }
      : { enquiries: "submissions", contacts: "contacts", consent: "newsletter-consent" };
  link.download = names[options.kind] + "-" + new Date().toLocaleDateString("sv-SE") + ".csv";
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

export async function notifications(input?: SetOwnerAlerts, signal?: AbortSignal) {
  return alertSettings.parse(await request(endpoint + "?view=notifications", input, signal));
}

export async function entries(page: Page, signal?: AbortSignal, offset?: number, locate?: string) {
  const params = new URLSearchParams({
    folder: page.folder === "contacts" ? "contacts" : page.status,
    pageSize: String(page.pageSize),
    sort: page.sort.column,
    direction: page.sort.direction,
  });
  if (page.contact) {
    params.set("contact", page.contact.id);
  }
  if (page.folder === "contacts") params.set("status", page.status);
  if (page.form) params.set("form", page.form);
  // A non-date cursor depends on a record that can disappear from the active filter.
  // Match Previous and deep links by using numbered pages for those sorts.
  if (locate) params.set("locate", locate);
  else if (offset !== undefined) params.set("offset", String(offset));
  else if (page.before && page.sort.column === "received") params.set("before", page.before);
  else if (page.number > 1) params.set("page", String(page.number));
  return listing.parse(
    await request(
      endpoint + "?" + params,
      page.search ? { action: "search", query: page.search } : undefined,
      signal,
    ),
  );
}

export async function fetchUnread(signal?: AbortSignal) {
  return unreadCount.parse(await request(endpoint + "?view=unread", undefined, signal)).unread;
}

export function change(command: Mutation | DeleteContact) {
  return request(endpoint, command);
}

export async function readSubmission(id: string, signal?: AbortSignal) {
  return detail.parse(await request(endpoint + "?id=" + encodeURIComponent(id), undefined, signal));
}

export async function markSubmissionRead(record: Detail, signal?: AbortSignal): Promise<Detail> {
  signal?.throwIfAborted();
  if (record.read) return record;
  await request(endpoint, { id: record.id, action: "read" }, signal);
  return { ...record, read: true };
}

export function signIn(auth: "crm" | "cms", password: string) {
  return request("/api/" + auth + "/auth/password", { password });
}

export function signOut(auth: "crm" | "cms") {
  return request("/api/" + auth + "/auth/sign-out", {});
}

export function answersOf(entry: Detail, title: string) {
  const field = entry.answers.find((answer) => answer.name === entry.messageField)?.value;
  const message = typeof field === "string" && field.trim() ? field : undefined;
  const shown = new Set<string>();
  for (const heading of [title, entry.senderEmail]) {
    const match = entry.answers.find(
      ({ name, value }) =>
        name !== entry.messageField &&
        typeof value === "string" &&
        value.trim().toLowerCase() === heading?.trim().toLowerCase(),
    );
    if (match) shown.add(match.name);
  }
  if (message && entry.messageField) shown.add(entry.messageField);
  return {
    message,
    rest: entry.answers.filter((answer) => !shown.has(answer.name)),
  };
}

export function overdue(entry: Detail) {
  if (!entry.retentionMonths) return false;
  const due = new Date(
    Math.max(Date.parse(entry.createdAt), Date.parse(entry.lastContactAt ?? entry.createdAt)),
  );
  const day = due.getUTCDate();
  due.setUTCMonth(due.getUTCMonth() + entry.retentionMonths);
  if (due.getUTCDate() !== day) due.setUTCDate(0);
  return due.getTime() <= Date.now();
}

export function applyAction(entry: Detail, action: Mutation["action"]): Detail | undefined {
  switch (action) {
    case "read":
    case "unread":
      return { ...entry, read: action === "read" };
    case "flag":
    case "unflag":
      return { ...entry, flagged: action === "flag" };
    case "hold":
    case "release":
      return { ...entry, retentionHold: action === "hold" };
    case "contacted":
      return { ...entry, lastContactAt: new Date().toISOString() };
    case "uncontacted":
      return { ...entry, lastContactAt: null };
    default:
      return undefined;
  }
}

export function leftFilter(status: Page["status"], entry: Detail) {
  switch (status) {
    case "all":
      return false;
    case "archived":
      return !entry.archived;
    case "read":
      return entry.archived || !entry.read;
    case "unread":
      return entry.archived || entry.read;
    case "flagged":
      return entry.archived || !entry.flagged;
    case "awaiting":
      return entry.archived || !!entry.lastContactAt;
    default:
      return entry.archived;
  }
}

export async function restoreListing(
  page: Page,
  opened?: Detail,
  signal?: AbortSignal,
  locate?: string,
) {
  let next = opened && leftFilter(page.status, opened) ? { ...page, ...firstPage } : page;
  let result = await entries(next, signal, undefined, locate);
  if (
    !locate &&
    opened &&
    !leftFilter(next.status, opened) &&
    !result.items.some((row) => row.id === opened.id)
  ) {
    result = await entries(next, signal, undefined, opened.id);
    locate = opened.id;
  }
  if (locate) next = { ...next, ...firstPage, number: result.locatedPage ?? 1 };
  if (!result.items.length && next.number > 1) {
    next = { ...next, ...firstPage };
    result = await entries(next, signal);
  }
  return { page: next, result };
}

export class EnquirySequence {
  private pages = new Map<
    number,
    { ids: string[]; more: boolean; cursor: string | null; skipped: string[] }
  >();
  private known = new Set<string>();
  private detached: string | undefined;
  private moved = new Set<string>();
  private removed = new Set<string>();
  reset() {
    this.pages.clear();
    this.known.clear();
    this.removed.clear();
    this.moved.clear();
    this.detached = undefined;
  }
  remember(
    number: number,
    items: readonly { id: string }[],
    more: boolean,
    cursor: string | null = null,
    skipped: string[] = [],
  ) {
    const ids = items.map((item) => item.id);
    for (const id of ids) this.known.add(id);
    this.pages.set(number, { ids, more, cursor, skipped });
  }
  has(id: string) {
    return this.known.has(id);
  }
  move(id: string) {
    this.moved.add(id);
  }
  stay(id: string) {
    this.moved.delete(id);
  }
  leave(id: string) {
    this.removed.add(id);
  }
  prepend(id: string) {
    this.detached = id;
    this.leave(id);
  }
  rejoin(id: string) {
    if (this.detached === id) return false;
    this.removed.delete(id);
    return true;
  }
  offset(number: number, size: number) {
    let offset = (number - 1) * size;
    for (const [index, page] of this.pages) {
      if (index < number)
        offset +=
          page.skipped.filter((id) => !this.removed.has(id)).length +
          page.ids.filter((id) => !this.removed.has(id) && !this.moved.has(id)).length -
          size;
    }
    return Math.max(0, offset);
  }
  get(number: number) {
    return this.pages.get(number);
  }
}
