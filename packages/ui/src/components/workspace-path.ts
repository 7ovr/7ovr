export type WorkspaceBase = `/${string}`;
export type WorkspaceSection = "pages" | "posts" | "inbox" | "contacts" | "analytics";

export function panelPath(base: WorkspaceBase, section: string) {
  return `/${base.replace(/^\/+|\/+$/g, "")}/${section}`.replace(/^\/\//, "/");
}

export function workspacePath(base: WorkspaceBase, section: WorkspaceSection) {
  return panelPath(base, section);
}
