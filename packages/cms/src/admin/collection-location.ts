import type { Kind } from "@/admin/client";

export const pageSizes = [10, 25, 50, 100];
export const defaultList = { page: 1, pageSize: 10, q: "", sort: "" };
export type ListLocation = typeof defaultList;

export function readList(params: URLSearchParams, kind: Kind): ListLocation {
  const page = Number(params.get("page"));
  const size = Number(params.get("pageSize"));
  const sort = params.get("sort") ?? "";
  const sortable = ["title", "languages", kind === "pages" ? "path" : "publication"];
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: pageSizes.includes(size) ? size : defaultList.pageSize,
    q: params.get("q") ?? "",
    sort: sortable.includes(sort.replace(/^-/, "")) ? sort : "",
  };
}

export function writeList(params: URLSearchParams, list: ListLocation) {
  for (const key of ["page", "pageSize", "q", "sort"] as const) {
    if (list[key] === defaultList[key]) params.delete(key);
    else params.set(key, String(list[key]));
  }
}
