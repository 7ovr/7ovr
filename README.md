<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr</h1>
<p align="center"><strong>A content editor, form inbox and consent-based visit counts for the websites you hand over to clients.</strong></p>
<p align="center"><a href="packages/cms/docs/README.md">CMS Guides</a> / <a href="packages/crm/docs/README.md">CRM Guides</a> / <a href="packages/analytics/docs/README.md">Analytics Guides</a> / <a href="packages/crm/docs/auth/share-cms-access.md">Shared Login</a> / <a href="fixtures/next-site">Example Site</a></p>

You build the routes, layouts and forms. Your client signs in at `/admin` to publish a page, translate a post, read a new enquiry or see which pages consenting browsers viewed. Use each package on its own or give the client one login for all of them.

## Choose a Starting Point

| Your client wants to                                                          | Package           | Start here                                                        |
| ----------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------- |
| Edit pages, preview drafts and publish each language independently            | `@7ovr/cms`       | [CMS Quick Start](packages/cms/README.md#quick-start)             |
| Read contact messages and record newsletter consent without an email provider | `@7ovr/crm`       | [CRM Quick Start](packages/crm/README.md#quick-start)             |
| See unique visitors and page views after visitors consent                     | `@7ovr/analytics` | [Analytics Quick Start](packages/analytics/README.md#quick-start) |
| Switch between editing and the inbox in one admin                             | CMS + CRM         | [Share CMS Access](packages/crm/docs/auth/share-cms-access.md)    |

## Install From npm

Choose the products your site needs. The CMS, CRM and Analytics install Core and UI automatically. Add Core directly when you import its pool helpers, or UI when you build a custom admin page.

| Package                                                            | Compatible version | Documentation                                                                                         |
| ------------------------------------------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------- |
| [`@7ovr/cms`](https://www.npmjs.com/package/@7ovr/cms)             | 0.0.3              | [Quick Start](packages/cms/README.md#quick-start) / [Guides](packages/cms/docs/README.md)             |
| [`@7ovr/crm`](https://www.npmjs.com/package/@7ovr/crm)             | 0.0.2              | [Quick Start](packages/crm/README.md#quick-start) / [Guides](packages/crm/docs/README.md)             |
| [`@7ovr/analytics`](https://www.npmjs.com/package/@7ovr/analytics) | 0.0.1              | [Quick Start](packages/analytics/README.md#quick-start) / [Guides](packages/analytics/docs/README.md) |
| [`@7ovr/core`](https://www.npmjs.com/package/@7ovr/core)           | 0.0.2              | [Quick Start](packages/core/README.md#quick-start) / [Guides](packages/core/docs/README.md)           |
| [`@7ovr/ui`](https://www.npmjs.com/package/@7ovr/ui)               | 0.0.2              | [Quick Start](packages/ui/README.md#quick-start) / [Guides](packages/ui/docs/README.md)               |

For one admin with all three products, install the matching versions together.

```sh
npm install @7ovr/cms@0.0.3 @7ovr/crm@0.0.2 @7ovr/analytics@0.0.1 @7ovr/core@0.0.2
npm ls @7ovr/core @7ovr/ui
```

Use one copy of each shared package so the sidebar keeps its language and theme across pages. For a CMS login, keep the CMS credentials, pass `cms.authorizeAdmin` to the other products and set `authNamespace: "cms"` on Analytics. Run the migrations against the same database.

```sh
npx cms-migrate
npx crm-migrate --shared-auth
npx analytics-migrate --shared-auth
```

[Share the CMS Login](packages/crm/docs/auth/share-cms-access.md) / [Connect the Dashboard](packages/analytics/docs/setup/shared-access.md) / [Mark Public Pages](packages/analytics/docs/setup/next-integration.md#mark-approved-pages)

## From Contact Form to Inbox

With the CMS and CRM installed, [Set Up Shared Access](packages/crm/docs/auth/share-cms-access.md) and define the contact form in `src/lib/crm.ts`. Passing `cms.authorizeAdmin` lets the inbox use the client's existing CMS login.

```ts
import { createCrm } from "@7ovr/crm";
import { cms } from "@/lib/cms";

export const crm = createCrm(
  {
    contact: {
      label: "Contact",
      fields: {
        email: { type: "email", label: "Email", required: true },
        message: { type: "textarea", label: "Message", required: true },
      },
    },
  },
  { authorizeAdmin: cms.authorizeAdmin },
);
```

In `src/app/api/contact/route.ts`, connect the form to a route on your site.

```ts
import { crm } from "@/lib/crm";

export const POST = crm.submit("contact");
```

When a visitor posts `email` and `message` to `/api/contact`, the CRM validates the fields and saves the message in PostgreSQL. Your client can read, search and archive it in `/admin/inbox`.

[Mount the Inbox](packages/crm/docs/routing/next-integration.md#mount-the-inbox) / [Share CMS Access](packages/crm/docs/auth/share-cms-access.md) / [React Without Next.js](packages/crm/docs/routing/react-integration.md)

## How the Packages Fit Together

The CMS runs in a Next.js app. The CRM and Analytics use standard Web requests and responses with a React admin. They can share a PostgreSQL connection pool and a session. Each owns its tables and migrations.

Use one [PostgreSQL database per site](packages/core/docs/postgres/pools-and-migrations.md#private-database-access) and [private image storage](packages/cms/docs/media/local-development.md). Upgrading an existing site? Review [online database upgrades](packages/core/docs/postgres/pools-and-migrations.md#online-upgrades) and [moving public uploads to private storage](packages/cms/docs/media/migrate-to-private.md) before deploying.

- [Core](packages/core/docs/README.md) provides admin authentication, request guards, connection pooling and migrations.
- [UI](packages/ui/docs/README.md) provides the React components, layout, language and theme used by every product.
- [Analytics](packages/analytics/docs/README.md) counts unique visitors and page views of approved pages after consent. [Share Sign-In and Connections](packages/analytics/docs/setup/shared-access.md) adds it to an existing admin.

## Contributing

[Set Up the Workspace](maintainers/README.md) / [Run the Product Checks](maintainers/README.md#test-a-product) / [Security Review](maintainers/security-review.md) / [MIT License](LICENSE)
