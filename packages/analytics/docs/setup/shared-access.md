# Share Sign-In and Connections

Use this setup when the site already has a CMS or CRM admin on the same origin. The client signs in once and finds Analytics beside Pages, Posts, Inbox and Contacts. Each product keeps its own tables and migration history in the same database.

**Save edits in all CMS tabs before signing out.** Signing out of any panel sharing the CMS login clears open panels, unsaved edits and recovery copies, even when recovery is disabled. A separate CRM or Analytics login is independent.

## Reuse the Existing Sign-In

Keep the existing `BETTER_AUTH_SECRET` and the CMS or CRM auth route. Run `npx analytics-migrate --shared-auth` on deployment. It creates only the analytics tables. Do not mount `/api/analytics/auth/[...path]`.

Pass the product's `authorizeAdmin` and name the product that owns the session. The dashboard uses that product's sign-in routes when the session expires.

```ts
import { connect } from "@7ovr/core/postgres";
import { createAnalytics } from "@7ovr/analytics";
import { createCms } from "@7ovr/cms/next";
import { createCrm } from "@7ovr/crm";
import { forms } from "@/lib/forms";
import { site } from "@/lib/site";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Missing DATABASE_URL");
const pool = connect(url);
export const cms = createCms(site, { pool });
export const crm = createCrm(forms, { pool, authorizeAdmin: cms.authorizeAdmin });
export const analytics = createAnalytics({
  pool,
  authorizeAdmin: cms.authorizeAdmin,
  authNamespace: "cms",
});
```

For a site with only the CRM, use `authorizeAdmin: crm.authorizeAdmin` and `authNamespace: "crm"`. Install matching releases of the products you use. Check `npm ls @7ovr/ui @7ovr/core` for one copy of each shared package so the sidebar shares the language and theme context and the server shares the pool. In shared installs without `SITE_URL`, the origin follows the CMS fallback to `https://` plus `VERCEL_PROJECT_PRODUCTION_URL`, then `CMS_ORIGIN`.

## Reuse a Connection Pool

Pass the same verified pool from `connect()` in `@7ovr/core/postgres` to every factory, as above. The pool owner calls `pool.end()` on shutdown. `analytics.close()` only ends a pool that analytics opened from `databaseUrl`. Use `pool` or `databaseUrl`, never both.

## Share Admin Preferences

Wrap the admin routes in `<AdminPreferences namespace="cms" defaultLanguage="pl" documentLanguage fallback="Studio">{children}</AdminPreferences>` from `@7ovr/ui/provider`. Import `@7ovr/cms/admin.css` in the same layout, or a dark panel can flash white on reload. Use a UI release that exports `AdminPreferences` across all three products. Choose `namespace="crm"` when the inbox owns the preferences. Signing in through another product alone leaves Analytics on its own language and theme keys. To move between products without a page reload, see [Switch Panels Without a Reload](https://unpkg.com/@7ovr/ui/dist/docs/preferences/language-and-theme.html#switch-panels-without-a-reload).

## Share the Sidebar

Mount the dashboard at `/admin/analytics` with the same `basePath` as the other products.

- On the analytics page, render `<Admin basePath="/admin" navigation={<><CollectionLinks /><FolderLinks unread={false} /></>} />` with `CollectionLinks` from `@7ovr/cms/admin` and `FolderLinks` from `@7ovr/crm/admin`. `unread={false}` keeps plain links, so an open dashboard never polls the inbox count. Collections of your own need an entry in `CollectionLinks`, as in [Link From Other Panels](https://unpkg.com/@7ovr/cms/dist/docs/publishing/collections.html#link-from-other-panels). Requires `@7ovr/crm` 0.0.2 or later.
- On the CMS page, put `<AnalyticsLink />` after `<FolderLinks />` in `navigation`. Import `AnalyticsLink` from `@7ovr/analytics/admin`. Pass `basePath` for a custom mount.
- On the CRM page, use `<Admin basePath="/admin" navigation={<CollectionLinks />} afterFolders={<AnalyticsLink />} />` to keep Reports below Folders. On CRM 0.0.2, include both links in `navigation` until you upgrade.

Each admin page keeps its own stylesheet import.

[Next.js Integration](next-integration.md) / [Verify the Setup](next-integration.md#verify-the-setup)
