# 7Ovr Core Documentation

Start with the [Quick Start](../README.md#quick-start) to connect your Node.js server to PostgreSQL. Import the module for the task you need.

| Task                                       | Import                | Guide                                                    |
| ------------------------------------------ | --------------------- | -------------------------------------------------------- |
| Add one administrator to a custom tool     | `@7ovr/core/auth`     | [Admin Access](auth/admin-access.md)                     |
| Check a request and bound the body size    | `@7ovr/core/security` | [Request Guards](security/request-guards.md)             |
| Share connections and apply schema changes | `@7ovr/core/postgres` | [Pools and Migrations](postgres/pools-and-migrations.md) |

For a custom sign-in screen, import `maxPasswordLength` from the browser-safe `@7ovr/core/limits` entry point. The current limit is 1,024 characters. On the server, `generateAdminCredentials()` from `@7ovr/core/auth` returns the initial password, its hash and a session secret. Keep the password out of logs.

## Connect the CMS, CRM and Analytics

Use the products' own setup commands for credentials and migrations. You can [Share a Pool](postgres/pools-and-migrations.md#share-a-pool) while keeping independent logins, or [Share CMS Access](https://unpkg.com/@7ovr/crm/dist/docs/auth/share-cms-access.html) for a single administrator. [Connect Analytics](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html) to an existing CMS or CRM session to add the dashboard without a second password.
