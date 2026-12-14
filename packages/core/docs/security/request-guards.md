# Request Guards

## Protect a Private Route

Use the `authorize` function from [Admin Access](../auth/admin-access.md) before reading private data or applying a change. It checks the origin, method and session. A successful call resolves without a value.

```ts
import type { createAdminAuth } from "@7ovr/core/auth";
import { AccessError, privateJson } from "@7ovr/core/security";

export function createStatusHandler(auth: ReturnType<typeof createAdminAuth>) {
  return async function GET(request: Request) {
    try {
      await auth.authorize(request, "GET");
      return privateJson({ signedIn: true });
    } catch (error) {
      if (!(error instanceof AccessError)) throw error;
      return privateJson({ signedIn: false }, error.status);
    }
  };
}
```

`privateJson` sets `Cache-Control` to `private, no-store` and includes `Retry-After` of 60 seconds for 429 responses. Handle 401 by asking the user to sign in. For 403, check the configured origin, request URL and host. For 405, check the route method.

## Check a Public Request

Create a guard with `createOriginGuard(origin)` from `@7ovr/core/security` and call it with the request. The URL must match the configured origin and the `Host` header must match when present. Methods other than GET also require a matching `Origin` header. The guard checks the request origin only. Private routes still need authorization.

## Limit the Request Body

Call `await readBody(request, 32 * 1024)` for a 32 KiB limit. It returns a Node.js buffer and consumes the stream once. Map `BodyTooLargeError` to HTTP 413 and `BodyTimeoutError` to HTTP 408. The default deadline is 15 seconds for the whole body. Pass a third argument in milliseconds to change it. Check the content type and validate the decoded input against your route's schema before storing it.

## Group Requests by Client

Pass an address supplied by a trusted proxy to `normalizeClientAddress(value)` from `@7ovr/core/security`. Equivalent IPv6 spellings share one key, and IPv4-mapped addresses use the same key as their IPv4 address. A missing or invalid address returns `undefined`. Keep a site-wide limit in place for those requests. Normalizing a value does not verify its source.

Use `rateLimitAddress(request, clientAddress)` for counter keys. It groups IPv6 addresses by /64 and keeps one key per IPv4 address. The optional resolver takes precedence over platform detection. Only pass trusted network information. A shared network can include several legitimate visitors. Adjust the CRM submission allowance if needed.

On Vercel, `vercelClientAddress(request.headers)` reads the first address from `x-vercel-forwarded-for` only when `VERCEL=1`. Elsewhere, supply the address from your trusted proxy.

CMS and CRM use `consumeAttempts` from `@7ovr/core/postgres` for one-minute limits. It validates the namespace and uses the existing login or submission table. A rejected request returns `false` and rolls back both the site and client counters. Use the product migrations to create these tables.

## Protect public routes before database access

Create each CMS and CRM instance once per site per process. Password checks allow four concurrent requests and all public forms on one CRM instance share 16 slots. These defaults bound outstanding work in one instance. PostgreSQL still enforces the shared rate limit across instances. A full local queue returns HTTP 429 immediately.

Pass a `traffic` option to `createCms`, `openEditor`, `createCrm` or `createAdminAuth`. The example assumes a server-side `checkAllowance` function backed by your own shared rate limiter. Configure both products when they share sign-in. CMS owns the login gate in that mode.

```ts
import type { TrafficPolicy } from "@7ovr/core/security";

const traffic: TrafficPolicy = {
  concurrentLogins: 4,
  concurrentSubmissions: 16,
  allow(request, operation) {
    return checkAllowance(request, operation);
  },
};
```

The optional callback runs after the origin check and before parsing the body or updating a database counter. It must return or resolve to `true`. Denials return 429. Exceptions and checks exceeding five seconds return 503. Set a shorter deadline on the provider call itself. Do not consume the request body or send credentials to a provider.

### Host checklist

1. Configure your reverse proxy or [Vercel Firewall](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) to rate-limit POST requests to the password endpoints and each public form route. Group routes by purpose. Choose thresholds from real traffic and watch for legitimate users sharing an address.
2. Restrict direct access to the origin and ensure the proxy overwrites client address headers. Set body size and connection deadlines at the edge. Protect media routes against high request volume, too.
3. Test that denied traffic stops before application work and verify legitimate sign-in, submission and image delivery. Monitor 429, 503 and database pool wait times. Do not record bodies, cookies or admin query strings in telemetry.
