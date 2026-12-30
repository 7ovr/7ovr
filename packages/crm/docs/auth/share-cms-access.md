# Share CMS Access

Use this setup when the editor, inbox and public forms share one origin. Your CMS version must expose `cms.authorizeAdmin`. Set `SITE_URL` to the canonical origin. When it is absent, shared forms follow the CMS fallback to `https://` plus `VERCEL_PROJECT_PRODUCTION_URL`, then `CMS_ORIGIN`. If you set `CMS_ORIGIN`, it must match the chosen site origin for this example. Standalone CRM installations still require `SITE_URL` or an explicit `origin`. The single administrator gains access to both products.

**Save edits in all CMS tabs before signing out.** Signing out of any panel sharing the CMS login clears open panels, unsaved edits and recovery copies, even when recovery is disabled. A separate CRM or Analytics login is independent.

Keep the existing `CMS_ADMIN_PASSWORD_HASH`, `BETTER_AUTH_SECRET` and CMS auth routes. Run `npx crm-migrate --shared-auth` to create the inbox and rate-limit tables. Continue running CMS migrations separately. Sharing the database alone keeps sign-ins independent.

Use this version of `src/lib/crm.ts` with the forms and routes from [Define the Forms](../routing/next-integration.md#define-the-forms). Omit `/api/crm/auth/[...path]`.

```ts
import { createCrm } from "@7ovr/crm";
import { cms } from "@/lib/cms";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms, { authorizeAdmin: cms.authorizeAdmin });
```

For a shared sidebar, mount the CMS at `/admin`, `/admin/pages` and `/admin/posts`, and the CRM at `/admin/inbox` and [`/admin/contacts`](../routing/next-integration.md#give-contacts-its-own-url). Each pair of child routes can reuse its product’s admin page.

- On the CMS page, import `FolderLinks` from `@7ovr/crm/admin` and render `<Admin basePath="/admin" navigation={<FolderLinks />} />`. The Inbox badge fetches the unread count on mount, on return to the tab and once a minute while visible. Pass `unread={false}` for plain links without requests.
- On the CRM page, import `CollectionLinks` from `@7ovr/cms/admin` and render `<Admin basePath="/admin" navigation={<CollectionLinks />} />`. If the site only has pages, pass `collections={["pages"]}` to `CollectionLinks`. For your own collections, see [Link From Other Panels](https://unpkg.com/@7ovr/cms/dist/docs/publishing/collections.html#link-from-other-panels).
- With Analytics installed, pass `afterFolders={<AnalyticsLink />}` to the CRM admin. Import `AnalyticsLink` from `@7ovr/analytics/admin`. This keeps Collections, Folders and Reports in the same order on every screen.
- For a custom mount, pass the same `basePath` to the admin and the links.
- To move between the products without a page reload, see [Switch Panels Without a Reload](https://unpkg.com/@7ovr/ui/dist/docs/preferences/language-and-theme.html#switch-panels-without-a-reload).

For single-page installs, keep the existing routes.

- In the CMS admin page, import `{ InboxLink }` from `@7ovr/crm/admin` and add `navigation={<InboxLink />}` to the existing `<Admin />`. Pass `href` for a custom inbox path. The badge fetches only the unread count on mount, on return to the tab and once a minute while visible. Use a plain link if you prefer no count.
- In the CRM inbox page, add `navigation={<a href="/admin">Content</a>}` to `<Admin />`.
- If Next.js owns `/contact`, exclude that path from the CMS proxy. For the standard CMS matcher, insert `contact(?:/|$)|` immediately after `(?!`. A contact form on an existing CMS page needs no matcher change.

To add visit statistics to the same sidebar, see [Share Sign-In and Connections](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html). A CRM-only site can pass `crm.authorizeAdmin` to other products. It checks the CMS session in shared installs and the CRM session otherwise.

## Reuse a Connection Pool

The setup above opens a pool per product. To share connections too, install `@7ovr/core` and pass the same pool to both factories. In your existing server module, keep the site's content configuration as `site` and import `forms` from your form definitions.

```ts
import { connect } from "@7ovr/core/postgres";
import { createCms } from "@7ovr/cms/next";
import { createCrm } from "@7ovr/crm";
import { forms } from "@/lib/forms";
import { site } from "@/lib/site";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Missing DATABASE_URL");
const pool = connect(url);
export const cms = createCms(site, { pool });
export const crm = createCrm(forms, { pool, authorizeAdmin: cms.authorizeAdmin });
```

Point the route imports at this module. The pool owner calls `pool.end()` on shutdown. Each product keeps its own tables and migration history.

Continue with [Accept Contact Messages](../routing/next-integration.md#accept-contact-messages) and [Mount the Inbox](../routing/next-integration.md#mount-the-inbox). Verify that you can open the inbox from the CMS without entering the password again.

## Add Analytics

When the CMS owns the session, give Analytics the same `cms.authorizeAdmin` callback and `authNamespace: "cms"`. If the CRM owns the session, use `crm.authorizeAdmin` and `authNamespace: "crm"`. Run `npx analytics-migrate --shared-auth` and follow [Share Sign-In and Connections](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html) to mount the dashboard. Use `<FolderLinks unread={false} />` on the dashboard to link to the inbox without polling for unread counts.
