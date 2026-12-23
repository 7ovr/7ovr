# Editor Access

The site password signs an editor into a 24-hour Better Auth session. Protected requests check the signed HTTP-only cookie and database session. Sign-out ends that browser's session.

**Save edits in all CMS tabs before signing out.** When the site enables CMS refresh recovery, signing out of any panel sharing the CMS session clears recovery copies and unsaved edits in other open CMS tabs, even if the editor never selected recovery.

Use a canonical HTTPS origin for secure cookies. HTTP is available on loopback. Mutations require the matching browser `Origin` header.

## Share Admin Access

Another server route on the same site can call `await cms.authorizeAdmin(request, "GET")` before reading private data or `await cms.authorizeAdmin(request, "POST")` before a change. Pass the original request and the method required by the route. The check uses the existing CMS session and credentials. It resolves on success and throws `EditorAccessError` from `@7ovr/cms/editor` for denied requests. Use its `status` for the HTTP response and keep other errors private. A shared sign-in gives the same administrator access to both products.

## Sign-In Limits

The authentication endpoints reject request bodies above 16 KiB with HTTP 413. PostgreSQL enforces 60 password checks per site per minute across instances. On Vercel it also enforces 10 per IPv4 address or IPv6 /64 per minute, using the platform's `x-vercel-forwarded-for` header. [Vercel Request Headers](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for)

## Rotate the Password

Run `npx cms-credentials`, save the new password, update `CMS_ADMIN_PASSWORD_HASH` and redeploy to the canonical editor origin. Session signatures depend on both the hash and the session secret. Keep preview credentials, origin, and database separate, and enforce the production origin on deployment aliases.

To roll back code, redeploy it with current credentials. An old deployment can still carry the old credential settings.

## Self-hosted sites

Pass `clientAddress(request)` in the second argument to `createCms` or `openEditor` to apply the client limit behind a trusted proxy. Use only a header that the proxy overwrites and prevent direct access to the application. Return `undefined` when the address is unknown. An unknown address leaves only the shared site limit. An invalid custom result or resolver error stops sign-in with HTTP 503. Protect sign-in at the hosting layer as well.

Prefer the generated password. The credentials CLI warns on standard error for custom passwords shorter than 15 characters and keeps the existing output format.

See [Protect Public Routes](https://unpkg.com/@7ovr/core/dist/docs/security/request-guards.html#protect-public-routes-before-database-access) for concurrency limits, the optional `traffic.allow` hook and host configuration.
