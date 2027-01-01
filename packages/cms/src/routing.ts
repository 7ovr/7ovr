import type { SiteConfig } from "@/schema";

export interface PublishedRoute {
  readonly entryId: string;
  readonly locale: string;
  readonly path: string;
}

type RouteResolution =
  | { readonly status: 404; readonly location?: undefined; readonly route?: undefined }
  | { readonly status: 307; readonly location: string; readonly route?: undefined }
  | { readonly status: 308; readonly location: string; readonly route?: undefined }
  | { readonly status: 200; readonly location?: undefined; readonly route: PublishedRoute };

export function pathname(input: string): string {
  if (input === "/") return "/";
  if (!input.startsWith("/")) throw new Error("Expected absolute pathname");
  const segments = input.slice(1).replace(/\/$/, "").split("/");
  return (
    "/" +
    segments
      .map((segment) => {
        const value = decodeURIComponent(segment).normalize("NFC");
        if (
          !value ||
          value === "." ||
          value === ".." ||
          /[/\\?#\s]/u.test(value) ||
          [...value].some((char) => char.charCodeAt(0) < 32)
        )
          throw new Error("Invalid path segment");
        return encodeURIComponent(value);
      })
      .join("/")
  );
}

export function publicationPath(config: SiteConfig, route: PublishedRoute): string {
  const [path] = createRouteIndex(config, [route]).paths;
  if (!path) throw new Error("Unknown locale: " + route.locale);
  return path;
}

export function createRouteIndex(
  config: SiteConfig,
  published: readonly (PublishedRoute & { readonly previousPaths?: readonly string[] })[],
) {
  const locales = new Set(config.locales);
  const fold = (value: string) => decodeURIComponent(value).toLowerCase().normalize("NFC");
  const reserved = [
    "/admin",
    "/api",
    "/_next",
    "/sitemap.xml",
    "/robots.txt",
    ...(config.reservedPaths ?? []),
  ].map((value) => fold(pathname(value)));
  function isReserved(path: string) {
    path = fold(path);
    return reserved.some((base) => base === "/" || path === base || path.startsWith(base + "/"));
  }
  for (const locale of locales) {
    if (isReserved("/" + locale)) throw new Error("Reserved locale prefix: " + locale);
  }
  const paths = new Map<string, PublishedRoute>();
  const canonicalPaths = new Map<string, string>();
  const redirects = new Map<string, string>();
  const translations = new Map<string, Map<string, string>>();
  for (const route of published) {
    if (!locales.has(route.locale)) continue;
    const suffix = pathname(route.path);
    const prefixed = config.prefixDefaultLocale || route.locale !== config.defaultLocale;
    if (
      !prefixed &&
      config.locales.some((code) => code.toLowerCase() === suffix.split("/")[1]?.toLowerCase())
    )
      throw new Error("Path collides with locale prefix: " + suffix);
    const path = prefixed ? "/" + route.locale + (suffix === "/" ? "" : suffix) : suffix;
    if (isReserved(path) || canonicalPaths.has(fold(path)))
      throw new Error("Public path collision: " + path);
    const languages = translations.get(route.entryId) ?? new Map<string, string>();
    if (languages.has(route.locale))
      throw new Error("Duplicate published translation: " + route.entryId);
    languages.set(route.locale, path);
    translations.set(route.entryId, languages);
    canonicalPaths.set(fold(path), path);
    paths.set(path, { entryId: route.entryId, locale: route.locale, path: route.path });
    for (const previous of route.previousPaths ?? []) {
      const source = pathname(previous);
      if (!isReserved(source)) redirects.set(fold(source), path);
    }
  }
  return {
    paths: Array.from(paths.keys()),
    pathForEntry(entryId: string, locale: string) {
      return translations.get(entryId)?.get(locale);
    },
    seo(origin: string) {
      const site = new URL(origin);
      if (site.origin !== origin || !["http:", "https:"].includes(site.protocol))
        throw new Error("Expected an absolute HTTP site origin");
      function alternates(path: string, route: PublishedRoute) {
        const languages: Record<string, string> = {};
        for (const [locale, translation] of translations.get(route.entryId) ?? []) {
          languages[locale] = origin + translation;
        }
        const defaultUrl = languages[config.defaultLocale];
        if (defaultUrl) languages["x-default"] = defaultUrl;
        return { canonical: origin + path, languages };
      }
      return {
        forPath(path: string) {
          const route = paths.get(path);
          return route ? alternates(path, route) : null;
        },
        sitemap() {
          return Array.from(paths, ([path, route]) => {
            const { canonical, languages } = alternates(path, route);
            return { url: canonical, alternates: { languages } };
          });
        },
      };
    },
    resolve(input: string): RouteResolution {
      let path: string;
      try {
        path = pathname(input);
      } catch {
        return { status: 404 };
      }
      if (path === "/" && !paths.has("/")) {
        const destination = redirects.get("/");
        if (destination) return { status: 308, location: destination };
      }
      if (path === "/" && config.prefixDefaultLocale && paths.has("/" + config.defaultLocale))
        return { status: 307, location: "/" + config.defaultLocale };
      const [, first = "", ...rest] = path.split("/");
      const locale = config.locales.find((code) => code.toLowerCase() === first.toLowerCase());
      if (locale) {
        const suffix = rest.length ? "/" + rest.join("/") : "";
        const canonical =
          locale === config.defaultLocale && !config.prefixDefaultLocale
            ? suffix || "/"
            : "/" + locale + suffix;
        const target = canonicalPaths.get(fold(canonical));
        if (target && target !== path) return { status: 308, location: target };
        const redirect = canonical !== path && redirects.get(fold(canonical));
        if (redirect) return { status: 308, location: redirect };
      }
      const route = paths.get(path);
      if (!route) {
        const destination = canonicalPaths.get(fold(path)) ?? redirects.get(fold(path));
        if (destination) return { status: 308, location: destination };
        return { status: 404 };
      }
      if (input !== path) return { status: 308, location: path };
      return { status: 200, route };
    },
  };
}

export interface StoredRoute extends PublishedRoute {
  kind: "pages" | "posts";
  model: string;
  previous: string | null;
}
export function reconciledRoutes(config: SiteConfig, rows: readonly StoredRoute[]) {
  const published: StoredRoute[] = [];
  for (const row of rows) {
    if (row.kind !== "pages" && row.kind !== "posts") continue;
    const active =
      config.locales.includes(row.locale) &&
      Object.hasOwn(config[row.kind] ?? {}, row.model) &&
      !(row.kind === "pages" && config.hostPages?.includes(row.model));
    const next = active ? publicationPath(config, row) : null;
    if (next !== null) published.push(row);
    if (next !== row.previous)
      throw new Error(
        "Published paths differ from this site configuration. Inspect with cms-routes <config-file> before applying any changes.",
      );
  }

  return published;
}
