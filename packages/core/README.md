<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr Core</h1>
<p align="center">Single-admin authentication, request guards and PostgreSQL helpers for Node.js.</p>
<p align="center"><a href="https://www.npmjs.com/package/@7ovr/core">npm</a> / <a href="#how-it-works">How It Works</a> / <a href="#requirements">Requirements</a> / <a href="#quick-start">Quick Start</a> / <a href="https://unpkg.com/@7ovr/core/dist/docs/auth/admin-access.html">Admin Access</a> / <a href="https://unpkg.com/@7ovr/core/dist/docs/README.html">Documentation</a> / <a href="https://unpkg.com/@7ovr/core/LICENSE">MIT</a></p>

## How It Works

The CMS, CRM and Analytics use Core for database access and admin sign-in. Install it directly when you want to share a connection pool or build a custom admin tool. Each product can keep its own sessions and migration history on the same database.

## Requirements

Use a Node.js server and PostgreSQL. The route handlers use Web `Request` and `Response` objects. Core runs independently of React and Next.js.

## Quick Start

```sh
npm i @7ovr/core
```

Set `DATABASE_URL` to a [PostgreSQL connection string](docs/postgres/pools-and-migrations.md#private-database-access) in the server environment. Create a pool once in a server module and reuse it across requests.

```ts
import { connect } from "@7ovr/core/postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Missing DATABASE_URL");
export const pool = connect(url);
```

Pass `{ pool }` to `createCms` and `createCrm` to share connections. The owner calls `pool.end()` on shutdown. For a shared login, follow [Share CMS Access](https://unpkg.com/@7ovr/crm/dist/docs/auth/share-cms-access.html).

## Check an installation

Install Core directly in the application and run these commands from its root.

```sh
npx --no-install 7ovr example cms crm analytics
npx --no-install 7ovr doctor
npx --no-install 7ovr doctor cms crm analytics --database --site site.json
```

`example` prints installation commands and TypeScript wiring for the selected products. It writes no files. For diagnostics, even if you request a subset, the first product declared by the current application in the order CMS, CRM, Analytics owns sign-in. Use `--independent` for separate passwords and session tables. The products still share one `BETTER_AUTH_SECRET` in this setup.

When a Next.js configuration file is present, `doctor` prints routing tips for the selected CMS and CRM packages. It does not execute the configuration or infer which flags are active.

`doctor` checks selected packages or detects products listed in the application manifest, checks exact Core and UI dependency versions and installed Next.js and React peers, and validates standard server settings. Environment variables take precedence over `.env.local` and `.env`. It reads literal values and skips custom server overrides. The command displays setting names without printing values. Exit codes are 0 for success, 1 for failed checks and 2 for usage or unreadable input.

With `--database` it opens a read-only transaction, checks migration names and completion markers against each installed product’s manifest, then rolls back. It never applies migrations. With a CMS site file it also checks whether the proposed configuration changes persisted public paths. If paths differ, inspect the plan with `cms-routes <config-file>` using the application’s CMS configuration module. Analytics checks include retention, consent duration and version, storage budget and time zone. The migration commands remain authoritative for checksums and indexes. Without this option it makes no database connection.

Pass a JSON copy of the CMS site configuration to `--site` for field and route checks. Include optional proposed routes to check static collisions. With `--database`, live CMS paths are checked alongside the proposed routes. Include only new routes in the array. Host-rendered pages stay under application control.

```json
{
  "locales": ["en"],
  "defaultLocale": "en",
  "reservedPaths": ["/account"],
  "pages": { "home": { "title": { "type": "text", "localized": true } } },
  "routes": [{ "entryId": "home", "locale": "en", "path": "/" }]
}
```

## License

[MIT](https://unpkg.com/@7ovr/core/LICENSE). Made by [7Ovr](https://7ovr.com/).
