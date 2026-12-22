# React Without Next.js

The inbox uses React 19 and React DOM 19. You can mount it in an existing React app with a bundler that handles CSS and fonts. A Node.js server handles authentication, validation and PostgreSQL access. Serve the app and API on the same origin.

## Configure the Server

Install `@7ovr/crm` in both the app and server if they use separate manifests. Set `DATABASE_URL` to a [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access) and `SITE_URL` to your public origin. Use HTTPS in production or a loopback address such as `http://localhost:3000` for development.

For standalone access, run `npx crm-credentials` once and save the password in a password manager. Set `CRM_ADMIN_PASSWORD_HASH` and `BETTER_AUTH_SECRET` from its output in the server environment. Run `npx crm-migrate` before starting the server.

Use the [Quick Start](../../README.md#define-a-contact-form) to create the server module. Only the server imports `createCrm` from `@7ovr/crm`. The public form can use plain HTML or the [Browser Helper](../forms/submissions.md#show-errors-beside-the-fields) from `@7ovr/crm/forms`.

## Connect the Routes

Register these handlers with your server. Each accepts a Web `Request` and returns a promise of a Web `Response`. If your framework has a different request format, use its Fetch API adapter. Preserve the public URL, request headers and body, response status, redirects and all `Set-Cookie` headers.

| Method       | Path              | Handler                                    |
| ------------ | ----------------- | ------------------------------------------ |
| POST         | `/api/contact`    | `crm.submit("contact")` for JSON responses |
| GET and POST | `/api/crm/inbox`  | `crm.adminHandler`                         |
| GET and POST | `/api/crm/auth/*` | `crm.authHandler` for standalone sign-in   |

The contact path is yours to choose. The built-in inbox expects the exact inbox and auth paths above. Route API requests before any fallback that serves your React app. Exclude them from caching.

## Render the Inbox

Render this component at `/admin/inbox` in your router. A dedicated admin entry point can also mount it with React DOM's `createRoot`.

```tsx
import { Admin } from "@7ovr/crm/admin";
import "@7ovr/crm/admin.css";

export default function InboxPage() {
  return <Admin />;
}
```

For separate routes, render `<Admin basePath="/admin" />` at both `/admin/inbox` and `/admin/contacts`. Configure your host to serve the app when either URL is loaded directly. The default single-page setup keeps the folder in the query string.

Open the inbox in a signed-out browser. The sign-in screen should appear. Submit a contact message, sign in and open it. After signing out, a GET to `/api/crm/inbox` should return HTTP 401.

For [Owner Email Alerts](../forms/owner-alerts.md), configure the transport on the server and set `inboxPath` to the page that renders the inbox. Schedule `crm.drainAlerts()` in a trusted worker. If your server has no callback for work after the response, omit `schedule`. The worker then handles the first send as well as retries.
