import { pathname } from "@/routing";
import type { openStore } from "@/postgres/index";

export interface ProxyOptions {
  onMissing?: (request: Request) => Response | Promise<Response>;
}

export function createPublicationProxy(
  store: Pick<ReturnType<typeof openStore>, "matchPath" | "site">,
) {
  return async function proxy(request: Request, options?: ProxyOptions) {
    const destination = new URL(request.url);
    const path = destination.pathname.toLowerCase();
    if (
      [
        "/api",
        "/admin",
        "/_next",
        "/sitemap.xml",
        "/robots.txt",
        ...(store.site.reservedPaths ?? []),
      ].some((base) => path === base.toLowerCase() || path.startsWith(base.toLowerCase() + "/"))
    )
      return undefined;
    try {
      decodeURIComponent(destination.pathname);
    } catch {
      return new Response(null, { status: 404 });
    }
    try {
      pathname(destination.pathname);
    } catch {
      return undefined;
    }
    const match = await store.matchPath(destination.pathname);
    if (match.status === 404) return options?.onMissing?.(request);
    if (match.status === 307 || match.status === 308) {
      destination.pathname = match.location;
      return Response.redirect(destination, match.status);
    }
    return undefined;
  };
}
