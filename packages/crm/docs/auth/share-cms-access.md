# Share CMS Access

Use this setup when the editor, inbox and public forms share one origin. Your CMS version must expose `cms.authorizeAdmin`. If you set `CMS_ORIGIN`, it must match `SITE_URL` for this example. The single administrator gains access to both products.

Keep the existing `CMS_ADMIN_PASSWORD_HASH`, `BETTER_AUTH_SECRET` and CMS auth routes. Run `npx crm-migrate --shared-auth` to create the inbox and rate-limit tables. Continue running CMS migrations separately. Sharing the database alone keeps sign-ins independent.

Use this version of `src/lib/crm.ts` with the forms and routes from [Define the Forms](../routing/next-integration.md#define-the-forms). Omit `/api/crm/auth/[...path]`.

```ts
import { createCrm } from "@7ovr/crm";
import { cms } from "@/lib/cms";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms, { authorizeAdmin: cms.authorizeAdmin });
```

- In the CMS admin page, import `{ InboxLink }` from `@7ovr/crm/admin` and add `navigation={<InboxLink />}` to the existing `<Admin />`. Pass `href` for a custom inbox path. The badge fetches only the unread count on mount, on return to the tab and once a minute while visible. Use a plain link if you prefer no count.
- In the CRM inbox page, add `navigation={<a href="/admin">Content</a>}` to `<Admin />`.
- If Next.js owns `/contact`, exclude that path from the CMS proxy. For the standard CMS matcher, insert `contact(?:/|$)|` immediately after `(?!`. A contact form on an existing CMS page needs no matcher change.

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
