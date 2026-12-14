export type WorkspaceBase = `/${string}`;

export function workspacePath(
  base: WorkspaceBase,
  section: "pages" | "posts" | "inbox" | "contacts",
) {
  return `/${base.replace(/^\/+|\/+$/g, "")}/${section}`.replace(/^\/\//, "/");
}
