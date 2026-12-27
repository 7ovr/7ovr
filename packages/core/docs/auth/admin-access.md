# Admin Access

Use this setup for a custom tool. If the site already uses the CMS and needs a form inbox, follow [Share CMS Access](https://unpkg.com/@7ovr/crm/dist/docs/auth/share-cms-access.html).

## Choose a Namespace

Choose a fixed namespace in application code. Start with a lowercase letter and use up to 32 lowercase letters, digits or underscores in total. It selects the product's authentication routes, cookie prefix, session secret derivation, database tables and login counters. Each product can run its own migration history on the same PostgreSQL pool.

```ts
import { adminMigration, createAdminAuth, type AdminCredentials } from "@7ovr/core/auth";
import { runMigrations, type Pool } from "@7ovr/core/postgres";

const namespace = "inbox";

export function migrate(pool: Pool) {
  return runMigrations(pool, namespace, [adminMigration(namespace)]);
}

export function openAdmin(pool: Pool, credentials: AdminCredentials) {
  return createAdminAuth(pool, { ...credentials, namespace });
}
```

For a new product, run the migration on deployment. Keep the full ordered list of migrations as you append new ones. The first migration above creates one admin account and its authentication tables. Changes to previously applied SQL cause migration to fail. The CMS already owns its admin tables through its original migrations. Continue to run `cms-migrate` for those tables.

## Configure Credentials

Call `openAdmin(pool, credentials)` once in your server module. Supply these values in `credentials`.

| Property       | Value                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `origin`       | The exact HTTPS origin without a trailing slash. Loopback development also accepts HTTP.            |
| `passwordHash` | The result of calling `await hashAdminPassword(password)` from `@7ovr/core/auth` once during setup. |
| `secret`       | An independent random secret of at least 32 characters.                                             |

Keep both the hash and the secret on the server. Rotating either invalidates existing session cookies.

## Mount the Routes

For the `inbox` namespace, pass each request to the returned `handler` and forward the full response, including cookies.

| Method | Path                          | Purpose                                        |
| ------ | ----------------------------- | ---------------------------------------------- |
| POST   | `/api/inbox/auth/password`    | Sign in with a JSON body containing `password` |
| GET    | `/api/inbox/auth/get-session` | Read the current session                       |
| POST   | `/api/inbox/auth/sign-out`    | End the session                                |

Call `await auth.authorize(request, "GET")` before reading private data and `await auth.authorize(request, "POST")` before applying a change. The product decides which operations the administrator can perform. See [Request Guards](../security/request-guards.md) for error handling.

## Sign-Out Across Tabs

Keep the GET and POST handlers available for the product that owns the sign-in. Update the shared UI and all mounted admin panels together. An explicit sign-out resets panels sharing the same authentication namespace. The browser sends a random sign-out marker across tabs and retains the most recent marker per namespace in local storage. It contains no content or credentials. The panel checks the owner's session when the workspace opens and when the tab regains focus or becomes visible. It hides the workspace and dialogs until the check finishes. An offline check offers Retry. A different session resets the workspace. If a normal CMS tab has unsaved edits and no explicit sign-out was detected, an expired or replaced session instead requires the password in that tab. The editor keeps the edits in memory behind sign-in and clears the old recovery copy. If storage is blocked and a return check finds a missing or different session, the panel discards pending edits because it cannot distinguish expiry from explicit sign-out. Save before explicit sign-out.

Server authorization is required for every private read and mutation, even when browser notifications work. On shared equipment, close the admin tabs before handing over the device.

The password endpoint allows 60 checks per namespace per minute. A trusted address adds a limit of 10 per IPv4 address or IPv6 /64 per minute. Core uses the Vercel address by default on Vercel. For another trusted proxy, pass `clientAddress(request)` to `createAdminAuth`. Return a verified address or `undefined`. A custom resolver takes precedence over platform detection. Returning `undefined` applies only the site budget. A malformed address or thrown exception from your resolver returns HTTP 503. Set `traffic.loginsPerMinute` and `traffic.clientLoginsPerMinute` to customize the budgets. Authentication bodies are limited to 16 KiB.

## Sharing authorization

Use the `AuthorizeAdmin` type from `@7ovr/core/auth` for the callback used by the CMS, CRM and Analytics. The callback receives the original request and the required method (`GET` or `POST`). It resolves with no value after verifying the origin, method and session. It must throw on denial. Pass `cms.authorizeAdmin` directly when sharing the CMS login. For [Analytics](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html), set `authNamespace` to `"cms"` or `"crm"` to match the product that owns the session.
