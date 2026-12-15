export type WorkspaceBase = `/${string}`;
export type WorkspaceSection = "pages" | "posts" | "inbox" | "contacts" | "analytics";

export function workspacePath(base: WorkspaceBase, section: WorkspaceSection) {
  return `/${base.replace(/^\/+|\/+$/g, "")}/${section}`.replace(/^\/\//, "/");
}
