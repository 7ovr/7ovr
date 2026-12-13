# Request Guards

## Protect a Private Route

Use the `authorize` function from [Admin Access](../auth/admin-access.md) before reading private data or applying a change. It checks the origin, method and session. A successful call resolves without a value.

```ts
import type { createAdminAuth } from "@7ovr/core/auth";
import { AccessError } from "@7ovr/core/security";

export function createStatusHandler(auth: ReturnType<typeof createAdminAuth>) {
  return async function GET(request: Request) {
    try {
      await auth.authorize(request, "GET");
      return Response.json({ signedIn: true }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      if (!(error instanceof AccessError)) throw error;
      return new Response(null, { status: error.status, headers: { "cache-control": "no-store" } });
    }
  };
}
```

Handle 401 by asking the user to sign in. For 403, check the configured origin, request URL and host. For 405, check the route method.

## Check a Public Request

Create a guard with `createOriginGuard(origin)` from `@7ovr/core/security` and call it with the request. The URL must match the configured origin and the `Host` header must match when present. Methods other than GET also require a matching `Origin` header. The guard checks the request origin only. Private routes still need authorization.

## Limit the Request Body

Call `await readBody(request, 32 * 1024)` for a 32 KiB limit. It returns a Node.js buffer and consumes the stream once. Map `BodyTooLargeError` to HTTP 413. Check the content type and validate the decoded input against your route's schema before storing it.

## Group Requests by Client

Pass an address supplied by a trusted proxy to `normalizeClientAddress(value)` from `@7ovr/core/security`. Equivalent IPv6 spellings share one key, and IPv4-mapped addresses use the same key as their IPv4 address. A missing or invalid address returns `undefined`. Keep a site-wide limit in place for those requests. Normalizing a value does not verify its source.
