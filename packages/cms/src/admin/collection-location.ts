import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import type { Kind } from "@/admin/client";

export const pageSizes = [10, 25, 50, 100];
export const translationFilters = ["all", "missing", "draft", "published", "changed"] as const;
export type TranslationFilter = (typeof translationFilters)[number];
export const defaultList = {
  page: 1,
  pageSize: 10,
  q: "",
  sort: "",
  translation: "all" as TranslationFilter,
};
export type ListLocation = typeof defaultList;

export function columnId(key: string) {
  return "field:" + key;
}

export function readList(
  params: URLSearchParams,
  kind: Kind,
  columns: readonly string[] = [],
): ListLocation {
  const page = Number(params.get("page"));
  const size = Number(params.get("pageSize"));
  const sort = params.get("sort") ?? "";
  const sortable = [
    "title",
    "languages",
    kind === "pages" ? "path" : "publication",
    ...columns.map(columnId),
  ];
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    pageSize: pageSizes.includes(size) ? size : defaultList.pageSize,
    q: params.get("q") ?? "",
    translation: translationFilters.find((value) => value === params.get("translation")) ?? "all",
    sort: sortable.includes(sort.replace(/^-/, "")) ? sort : "",
  };
}

export function writeList(params: URLSearchParams, list: ListLocation) {
  for (const key of ["page", "pageSize", "q", "sort", "translation"] as const) {
    if (list[key] === defaultList[key]) params.delete(key);
    else params.set(key, String(list[key]));
  }
}

export function readCollection(url: URL, basePath?: WorkspaceBase) {
  if (basePath) {
    const path = url.pathname.replace(/\/$/, "");
    if (path === workspacePath(basePath, "posts")) return "posts";
    if (path === workspacePath(basePath, "pages")) return "pages";
  }
  return url.searchParams.get("collection");
}

export function collectionsPath(basePath: WorkspaceBase) {
  return workspacePath(basePath, "pages").replace(/pages$/, "collections");
}

export function writeCollection(url: URL, section: string, basePath?: WorkspaceBase) {
  const builtIn = section === "pages" || section === "posts";
  if (basePath)
    url.pathname = builtIn ? workspacePath(basePath, section) : collectionsPath(basePath);
  if (builtIn && (basePath || section === "pages")) url.searchParams.delete("collection");
  else url.searchParams.set("collection", section);
}
