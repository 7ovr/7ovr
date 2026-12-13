export function previewPathname(previewPath: string | undefined) {
  if (!previewPath || !previewPath.startsWith("/") || previewPath.startsWith("//")) return null;
  if (/[\\\s?#]/.test(previewPath)) return null;
  const resolved = new URL(previewPath, "https://cms.invalid");
  if (resolved.origin !== "https://cms.invalid") return null;
  return resolved.pathname;
}

export function previewSource(pathname: string, entryId: string, locale: string) {
  return pathname + "?" + new URLSearchParams({ entryId, locale }).toString();
}
