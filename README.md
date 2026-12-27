<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr</h1>
<p align="center"><strong>Give clients one place to publish content, read enquiries and see which pages get visits.</strong></p>
<p align="center"><a href="#cms">CMS</a> · <a href="#crm">CRM</a> · <a href="#analytics">Analytics</a> · <a href="#core">Core</a> · <a href="#ui">UI</a> · <a href="fixtures/next-site">Example site</a></p>

7Ovr is a set of self-hosted TypeScript packages for client websites. You build the public site in Next.js. Your client signs in at `/admin` to edit a translation, read a form submission or check last month's traffic.

Start with one product or [connect all three](#one-login-for-all-three). Each owns its tables and migrations. They can share one PostgreSQL database per site, one connection pool and one admin session.

## Try a local site

Run `pnpm example ../my-site` from the installed workspace. Follow the [example setup](fixtures/next-site/README.md) to start the bilingual Next.js site with a fresh database. For an existing app, [check package versions, settings and migrations](packages/core/README.md#check-an-installation) with `7ovr doctor`.

After a workspace build, `pnpm check:budgets` checks gzip sizes for the shipped Analytics scripts, consent styles and package-level admin modules, plus median time to serialize a 5,000-page report. These measurements exclude host framework code and third-party dependencies.

## CMS

Define the fields in TypeScript. An editor can preview a draft and publish the English homepage while the Polish translation is still in progress.

```ts
import { createCms } from "@7ovr/cms/next";

export const cms = createCms({
  locales: ["en", "pl"],
  defaultLocale: "en",
  pages: {
    home: { title: { type: "text", localized: true, required: true } },
  },
});
```

[Quick start](packages/cms/README.md#quick-start) · [CMS guides](packages/cms/docs/README.md) · [@7ovr/cms on npm](https://www.npmjs.com/package/@7ovr/cms)

## CRM

Save contact form submissions in PostgreSQL and give clients a private inbox where they can search and archive messages. Newsletter forms can also record consent. The inbox works without an email provider.

**[Owner Email Alerts](packages/crm/docs/forms/owner-alerts.md)** are optional. Use the built-in Resend integration (`@7ovr/crm/resend`) or connect another provider with `AlertTransport`.

You set the recipient on the server. The owner can then turn on alerts in the inbox. Each email links to the saved enquiry and leaves out the visitor's answers. Visitors see the usual confirmation and receive no email.

```ts
import { createCrm } from "@7ovr/crm";

const crm = createCrm({
  contact: {
    label: "Contact",
    fields: {
      email: { type: "email", label: "Email", required: true },
      message: { type: "textarea", label: "Message", required: true },
    },
  },
});

export const POST = crm.submit("contact");
```

[Quick start](packages/crm/README.md#quick-start) · [CRM guides](packages/crm/docs/README.md) · [@7ovr/crm on npm](https://www.npmjs.com/package/@7ovr/crm)

## Analytics

Mark the public pages you want to count. The dashboard shows page views and unique consenting browsers by date and path. A browser that visits three pages on two days still counts once for the whole range.

After adding the [consent panel and provider](packages/analytics/README.md#quick-start) to your public layout, mark a page with its canonical path.

```tsx
import { PageView } from "@7ovr/analytics/react";
import { analytics } from "@/lib/analytics";

export default function Pricing() {
  return (
    <>
      <h1>Pricing</h1>
      <PageView page={analytics.page("/pricing")} />
    </>
  );
}
```

[What gets counted](packages/analytics/docs/privacy/what-is-counted.md) · [Analytics guides](packages/analytics/docs/README.md) · [@7ovr/analytics on npm](https://www.npmjs.com/package/@7ovr/analytics)

## Core

Share a PostgreSQL pool across the products. Core also handles admin authentication, request checks and migrations. Create the pool once in a server module.

```ts
import { connect } from "@7ovr/core/postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Missing DATABASE_URL");
export const pool = connect(url);
```

[Quick start](packages/core/README.md#quick-start) · [Core guides](packages/core/docs/README.md) · [@7ovr/core on npm](https://www.npmjs.com/package/@7ovr/core)

## UI

Add a custom React admin screen with the same theme, language settings and controls as the editor and inbox. For example, show an empty state inside an existing admin layout.

```tsx
import { StatePanel } from "@7ovr/ui/state-panel";

export function EmptyInbox() {
  return <StatePanel title="No messages" description="New enquiries will appear here." />;
}
```

[Quick start](packages/ui/README.md#quick-start) · [UI guides](packages/ui/docs/README.md) · [@7ovr/ui on npm](https://www.npmjs.com/package/@7ovr/ui)

## One login for all three

Install the products together. They include Core and UI automatically. Add a direct dependency when you import one yourself, as in the shared pool example above.

```sh
npm install @7ovr/cms @7ovr/crm @7ovr/analytics @7ovr/core
npm ls @7ovr/core @7ovr/ui
```

Use the [CMS credentials](packages/cms/README.md#quick-start) and pass `cms.authorizeAdmin` to CRM and Analytics. Set `authNamespace: "cms"` on Analytics. With `DATABASE_URL` set for the site, run the migrations in order.

```sh
npx cms-migrate
npx crm-migrate --shared-auth
npx analytics-migrate --shared-auth
```

[Share the CMS login](packages/crm/docs/auth/share-cms-access.md) · [Connect the dashboard](packages/analytics/docs/setup/shared-access.md) · [Explore the Next.js example](fixtures/next-site)

The install command uses stable npm releases. Use `npm install @7ovr/analytics@next` to try the [customizable consent controls](packages/analytics/docs/consent/consent-panel.md). The `next` tag can point to a prerelease.

## Deployment and upgrades

Review [database connections and upgrades](packages/core/docs/postgres/pools-and-migrations.md), [private image storage](packages/cms/docs/media/local-development.md), [migrating existing uploads](packages/cms/docs/media/migrate-to-private.md) and [analytics retention and costs](packages/analytics/docs/operations/retention-and-costs.md).

## Contributing

[Set Up the Workspace](maintainers/README.md) / [Run the Product Checks](maintainers/README.md#test-a-product) / [Security Review](maintainers/security-review.md) / [MIT License](LICENSE)
