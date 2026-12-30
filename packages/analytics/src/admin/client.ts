import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import {
  direction,
  pageSizes,
  preset,
  report,
  reportQuery,
  sortColumns,
  type Direction,
  type PageSize,
  type Report,
  type SortColumn,
} from "@/contract";
import { addDays, daySpan, isDay, maxRangeDays, presetRange, type RangePreset } from "@/day";

export interface View {
  filter?: string | undefined;
  comparePages?: boolean | undefined;
  range: RangePreset | "custom";
  from: string;
  to: string;
  sort: SortColumn;
  direction: Direction;
  page: number;
  pageSize: PageSize;
}

export const initial: View = {
  range: "30d",
  from: "",
  to: "",
  sort: "views",
  direction: "desc",
  page: 1,
  pageSize: 25,
};

export function validCustomRange(from: string, to: string, bounds?: { min: string; max: string }) {
  if (!isDay(from) || !isDay(to)) return false;
  const span = daySpan(from, to);
  return span >= 1 && span <= maxRangeDays && (!bounds || (from >= bounds.min && to <= bounds.max));
}

export function endingYesterday(
  view: View,
  data: Pick<Report, "range" | "today" | "retainedFrom">,
): View | null {
  const { range, today, retainedFrom } = data;
  if (range.to !== today || range.from <= retainedFrom) return null;
  if (range.from === today) return { ...view, range: "yesterday", from: "", to: "", page: 1 };
  return {
    ...view,
    range: "custom",
    from: addDays(range.from, -1),
    to: addDays(today, -1),
    page: 1,
  };
}

export function readLocation(url: URL): View {
  const params = url.searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const custom = validCustomRange(from, to);
  const page = Number(params.get("page"));
  const filter = reportQuery.shape.filter.safeParse(params.get("filter")).data?.trim();
  return {
    ...(params.get("comparePages") === "1" && { comparePages: true }),
    ...(filter && { filter }),
    range: custom ? "custom" : (preset.safeParse(params.get("range")).data ?? initial.range),
    from: custom ? from : "",
    to: custom ? to : "",
    sort: sortColumns.safeParse(params.get("sort")).data ?? initial.sort,
    direction: direction.safeParse(params.get("direction")).data ?? initial.direction,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 100000 ? page : 1,
    pageSize: pageSizes.find((size) => size === Number(params.get("pageSize"))) ?? initial.pageSize,
  };
}

export function viewUrl(current: URL, view: View, basePath?: WorkspaceBase) {
  const url = new URL(current);
  if (basePath) url.pathname = workspacePath(basePath, "analytics");
  const custom = view.range === "custom";
  const fields = {
    filter: view.filter ?? "",
    comparePages: view.comparePages ? "1" : "",
    range: custom || view.range === initial.range ? "" : view.range,
    from: custom ? view.from : "",
    to: custom ? view.to : "",
    sort: view.sort === initial.sort ? "" : view.sort,
    direction: view.direction === initial.direction ? "" : view.direction,
    pageSize: view.pageSize === initial.pageSize ? "" : String(view.pageSize),
    page: view.page === 1 ? "" : String(view.page),
  };
  for (const [key, value] of Object.entries(fields)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return url;
}

export function reportParams(view: View) {
  const params = new URLSearchParams({
    sort: view.sort,
    direction: view.direction,
    page: String(view.page),
    pageSize: String(view.pageSize),
  });
  if (view.filter) params.set("filter", view.filter);
  if (view.comparePages) params.set("comparePages", "1");
  if (view.range === "custom") {
    params.set("from", view.from);
    params.set("to", view.to);
  } else params.set("preset", view.range);
  return params;
}

export function sameData(a: View, b: View) {
  return (
    (a.filter ?? "") === (b.filter ?? "") &&
    Boolean(a.comparePages) === Boolean(b.comparePages) &&
    a.range === b.range &&
    a.from === b.from &&
    a.to === b.to
  );
}

export function sortPaths(items: Report["paths"]["items"], sort: SortColumn, order: Direction) {
  const sign = order === "asc" ? 1 : -1;
  const byPath = (a: { path: string }, b: { path: string }) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  return [...items].sort((a, b) => {
    if (sort === "path") return sign * byPath(a, b);
    const other = sort === "visitors" ? "views" : "visitors";
    return sign * (a[sort] - b[sort]) || sign * (a[other] - b[other]) || byPath(a, b);
  });
}

export function visiblePaths(data: Report, view: View) {
  if (!data.paths.complete) return data.paths.items;
  const start = (view.page - 1) * view.pageSize;
  return sortPaths(data.paths.items, view.sort, view.direction).slice(start, start + view.pageSize);
}

export function pageCount(data: Pick<Report, "paths">, view: Pick<View, "pageSize">) {
  return Math.max(1, Math.ceil(data.paths.total / view.pageSize));
}

const endpoint = "/api/analytics/stats";
export type AuthMode = Report["auth"];

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly auth: AuthMode,
  ) {
    super("Analytics request failed");
  }
}

async function request(
  url: string,
  body?: { password: string } | Record<string, never>,
  signal?: AbortSignal,
) {
  const response = await fetch(url, {
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
    ...(signal && { signal }),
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
    const auth =
      typeof result === "object" && result !== null && "auth" in result ? result.auth : "analytics";
    throw new RequestError(response.status, auth === "cms" || auth === "crm" ? auth : "analytics");
  }
  return result;
}

export function exportParams(view: View, today: string) {
  const requested = view.range === "custom" ? view : presetRange(view.range, today);
  const params = reportParams({
    ...view,
    range: "custom",
    from: requested.from,
    to: requested.to,
    page: 1,
  });
  params.set("format", "csv");
  return params;
}

export async function downloadReport(view: View, signal: AbortSignal, data: Report, lang: string) {
  const params = exportParams(view, data.today);
  const language = lang === "pl" ? "pl" : "en";
  params.set("language", language);
  params.set("delimiter", language === "pl" ? ";" : ",");
  const response = await fetch(endpoint + "?" + params, {
    signal,
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("text/csv"))
    throw new RequestError(response.status, data.auth);
  const blob = await response.blob();
  signal.throwIfAborted();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download =
    (language === "pl" ? "statystyki-" : "analytics-") +
    data.range.from +
    "-" +
    data.range.to +
    ".csv";
  try {
    link.click();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

export async function loadReport(view: View, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    await new Promise<void>((resolve, reject) => {
      function stop() {
        document.removeEventListener("visibilitychange", show);
        signal?.removeEventListener("abort", cancel);
      }
      function show() {
        if (document.visibilityState === "hidden") return;
        stop();
        resolve();
      }
      function cancel() {
        stop();
        reject(signal?.reason);
      }
      document.addEventListener("visibilitychange", show);
      signal?.addEventListener("abort", cancel);
    });
    signal?.throwIfAborted();
  }
  return report.parse(await request(endpoint + "?" + reportParams(view), undefined, signal));
}

export function defaultRange(view: View): View | undefined {
  if (view.range === initial.range) return undefined;
  return { ...view, range: initial.range, from: "", to: "", page: 1 };
}

export async function loadReportOrDefault(view: View, signal?: AbortSignal) {
  try {
    return { view, data: await loadReport(view, signal) };
  } catch (error) {
    const fallback =
      error instanceof RequestError && error.status === 400 ? defaultRange(view) : undefined;
    if (!fallback) throw error;
    return { view: fallback, data: await loadReport(fallback, signal) };
  }
}

export function signIn(auth: AuthMode, password: string) {
  return request("/api/" + auth + "/auth/password", { password });
}

export function signOut(auth: AuthMode) {
  return request("/api/" + auth + "/auth/sign-out", {});
}
