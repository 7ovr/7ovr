export const maxPathBytes = 512;
export const defaultExcludedPaths = ["/admin", "/api", "/cms-preview", "/_next"] as const;
export const maxExcludedPaths = 32;

export type ExcludedPath = `/${string}`;

const invalid = "Expected an absolute pathname without a query or fragment";

function normalizeEscapes(pathname: string) {
  return pathname.replace(/%(.{0,2})/g, (_, hex: string) => {
    if (!/^[0-9A-Fa-f]{2}$/.test(hex)) throw new TypeError(invalid);
    const code = parseInt(hex, 16);
    const character = String.fromCharCode(code);
    if (/[A-Za-z0-9\-._~]/.test(character)) return character;
    if (code < 0x20 || code === 0x7f || character === "/" || character === "\\")
      throw new TypeError(invalid);
    return "%" + hex.toUpperCase();
  });
}

export function canonicalPath(pathname: string) {
  if (
    typeof pathname !== "string" ||
    !pathname.startsWith("/") ||
    pathname.startsWith("//") ||
    /[?#\\\s\p{Cc}]/u.test(pathname)
  )
    throw new TypeError(invalid);
  const resolved = new URL(normalizeEscapes(pathname), "http://analytics.invalid").pathname;
  const path = resolved.length > 1 ? resolved.replace(/\/+$/, "") || "/" : resolved;
  if (path.includes("//") || new TextEncoder().encode(path).byteLength > maxPathBytes)
    throw new TypeError("Expected a pathname of up to " + maxPathBytes + " bytes");
  return path;
}

export function excludedPathList(extra: readonly string[] = []) {
  if (!Array.isArray(extra) || extra.length > maxExcludedPaths)
    throw new TypeError("Expected up to " + maxExcludedPaths + " excluded paths");
  const paths = extra.map((path) => {
    const canonical = canonicalPath(path);
    if (canonical !== path || path === "/") throw new TypeError("Invalid excluded path " + path);
    return canonical;
  });
  return [...new Set([...defaultExcludedPaths, ...paths])];
}

export function isExcluded(path: string, excluded: readonly string[]) {
  const lower = path.toLowerCase();
  return excluded.some((prefix) => {
    const base = prefix.toLowerCase();
    return lower === base || lower.startsWith(base + "/");
  });
}
