# Editor Access

The site password signs an editor into a 24-hour Better Auth session. Protected requests check the signed HTTP-only cookie and database session. Sign-out ends that browser's session.

Use a canonical HTTPS origin for secure cookies. HTTP is available on loopback. Mutations require the matching browser `Origin` header.

## Sign-In Limits

PostgreSQL enforces 60 password checks per site per minute across instances. On Vercel it also enforces 10 per client address per minute, using the platform's `x-vercel-forwarded-for` header. [Vercel Request Headers](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for)

## Rotate the Password

Run `npx cms-credentials`, save the new password, update `CMS_ADMIN_PASSWORD_HASH` and redeploy to the canonical editor origin. Session signatures depend on both the hash and the session secret. Keep preview credentials, origin, and database separate, and enforce the production origin on deployment aliases.

To roll back code, redeploy it with current credentials. An old deployment can still carry the old credential settings.
