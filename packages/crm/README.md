<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr CRM</h1>
<p align="center">A private inbox for contact forms and newsletter signups on your own site.</p>
<p align="center"><a href="https://www.npmjs.com/package/@7ovr/crm">npm</a> / <a href="#how-it-works">How It Works</a> / <a href="#requirements">Requirements</a> / <a href="#quick-start">Quick Start</a> / <a href="https://unpkg.com/@7ovr/crm/dist/docs/routing/next-integration.html">Next.js Guide</a> / <a href="https://unpkg.com/@7ovr/crm/dist/docs/README.html">Documentation</a> / <a href="https://unpkg.com/@7ovr/crm/LICENSE">MIT</a></p>

## How It Works

**The developer owns the form.** Define the fields in TypeScript, build the form in your site's design and choose where it submits. The CRM validates each submission and stores it in PostgreSQL.

**The client manages the inbox.** In `/admin/inbox`, search messages, mark them unread, archive or delete them. You can [export filtered enquiries, contacts and consent records](https://unpkg.com/@7ovr/crm/dist/docs/forms/csv.html) as CSV. The inbox works without an email provider. Newsletter forms record consent without sending campaigns.

**[Owner Email Alerts](#owner-email-alerts) are optional.** Use the built-in Resend integration or connect another provider. The owner receives a private link to the saved enquiry. The email omits the visitor's answers, and the visitor receives no email.

## Requirements

| What you need                 | What it does                                                                                                                                    |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Node.js and PostgreSQL**    | Run the server handlers and store submissions and sessions. Use HTTPS in production.                                                            |
| **React 19 and React DOM 19** | Render the admin inbox. Next.js is optional. See [React Without Next.js](https://unpkg.com/@7ovr/crm/dist/docs/routing/react-integration.html). |

## Quick Start

This example uses the Next.js App Router with `@/*` mapped to `./src/*`.

```sh
npm i @7ovr/crm
```

Set `DATABASE_URL` to a [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access) and `SITE_URL` to your site origin, such as `http://localhost:3000`, in `.env.local`. For a standalone inbox, run `npx crm-credentials`, save the password and copy `CRM_ADMIN_PASSWORD_HASH` and `BETTER_AUTH_SECRET` into `.env.local`. Run `npx crm-migrate`.

For a shared CMS login, follow [Share CMS Access](https://unpkg.com/@7ovr/crm/dist/docs/auth/share-cms-access.html) instead of generating new credentials.

### Define a Contact Form

Create `src/lib/crm.ts` on the server.

```ts
import { createCrm } from "@7ovr/crm";

export const crm = createCrm({
  contact: {
    label: "Contact",
    fields: {
      email: { type: "email", label: "Email", required: true },
      message: { type: "textarea", label: "Message", required: true, maxLength: 3000 },
    },
  },
});
```

### Accept Contact Messages

Create `src/app/api/contact/route.ts`.

```ts
import { crm } from "@/lib/crm";

export const POST = crm.submit("contact", { successPath: "/contact/sent" });
```

Create `src/app/contact/sent/page.tsx` for the confirmation. Both pages work with Cache Components and partial prefetching without reading `searchParams`.

```tsx
export default function Sent() {
  return <h1>Thanks for your message</h1>;
}
```

Post `email` and `message` to `/api/contact`. A successful HTML submission redirects to `/contact/sent`. The [Next.js Guide](https://unpkg.com/@7ovr/crm/dist/docs/routing/next-integration.html) includes the contact page, sign-in routes and inbox.

## Owner Email Alerts

The CRM includes a server-side Resend adapter. You can use it without installing the Resend SDK.

```ts
import { resend } from "@7ovr/crm/resend";
```

Set `ownerAlerts.transport` to `resend(apiKey)` or supply your own [AlertTransport](docs/forms/owner-alerts.md#use-another-provider). The form and its confirmation stay the same either way.

1. Follow [Set Up Owner Email Alerts](docs/forms/owner-alerts.md) to configure the sender, one fixed recipient, eligible forms and a daily cap on the server.
2. [Schedule Recovery](docs/forms/owner-alerts.md#schedule-recovery) with an hourly job that calls `crm.drainAlerts()`.
3. In the inbox, open **Email notifications**, check the recipient and turn on **New enquiries**. Alerts start off and only apply to new submissions.

## License

[MIT](https://unpkg.com/@7ovr/crm/LICENSE). Made by [7Ovr](https://7ovr.com/).
