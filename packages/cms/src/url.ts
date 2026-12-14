export function linkedEntryId(value: string) {
  return /^entry:([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.exec(value)?.[1]?.toLowerCase();
}

export function urlHref(value: string): string | undefined {
  if (!value || /[\s\p{Cc}\\]/u.test(value) || value.startsWith("//")) return undefined;
  if (value.startsWith("/") || value.startsWith("#")) return value;
  const absolute = /^https?:\/\//i.test(value);
  if (absolute && /^https?:\/{3}/i.test(value)) return undefined;
  const href = absolute ? value : "https://" + value;
  try {
    const url = new URL(href);
    if (url.username || url.password || (!absolute && !/^[^.]+(?:\.[^.]+)+\.?$/.test(url.hostname)))
      return undefined;
    return href;
  } catch {
    return undefined;
  }
}
