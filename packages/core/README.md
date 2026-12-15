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

## License

[MIT](https://unpkg.com/@7ovr/core/LICENSE). Made by [7Ovr](https://7ovr.com/).
