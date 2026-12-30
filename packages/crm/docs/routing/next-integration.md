# Next.js Integration

Build a contact page at `/contact` and give the client a private inbox at `/admin/inbox`. The same setup works with standalone credentials or an existing CMS login.

Use the Next.js App Router with React 19, a Node.js server and PostgreSQL. The examples assume a root layout and `@/*` mapped to `./src/*`. The forms, API and inbox share one origin. For other React apps, see [React Without Next.js](react-integration.md).

## Install the CRM

```sh
npm i @7ovr/crm
```

Set `DATABASE_URL` to a [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access) and `SITE_URL` to the exact site origin in your untracked `.env.local` and deployment environment. Use `http://localhost:3000` for local development or an HTTPS origin such as `https://example.com` in production. Omit the trailing slash. Keep all credentials on the server.

## Choose Who Signs In

| Setup              | Credentials                              | Run on deployment                                           | Sign-in routes                 |
| ------------------ | ---------------------------------------- | ----------------------------------------------------------- | ------------------------------ |
| Standalone inbox   | Generate once with `npx crm-credentials` | `npx crm-migrate`                                           | Mount the CRM auth route below |
| Existing CMS admin | Keep the CMS credentials and secret      | `npx crm-migrate --shared-auth` alongside `npx cms-migrate` | Keep only the CMS auth route   |

**Standalone.** Save the generated admin password in a password manager. Copy `CRM_ADMIN_PASSWORD_HASH` and `BETTER_AUTH_SECRET` from the command output into the server environment. Run the migration before starting the site.

**With CMS.** Use [Share CMS Access](../auth/share-cms-access.md) when creating the server module. Skip credential generation and the CRM auth route. The migration flag controls which tables are created. The `authorizeAdmin` option controls which session the inbox accepts.

## Define the Forms

Create `src/lib/forms.ts`. If you started with the [Quick Start](../../README.md#quick-start), move the contact fields out of `src/lib/crm.ts` into this module. Importing from `@7ovr/crm/forms` lets client components reuse labels, length limits and types without importing server code.

```ts
import { defineForms, type FormValues } from "@7ovr/crm/forms";

export const forms = defineForms({
  contact: {
    label: "Contact",
    fields: {
      email: { type: "email", label: "Email", required: true },
      message: { type: "textarea", label: "Message", required: true, maxLength: 3000 },
    },
  },
  newsletter: {
    label: "Newsletter",
    fields: {
      email: { type: "email", label: "Email", required: true },
      consent: { type: "consent", label: "Email me the monthly newsletter", required: true },
    },
  },
});

export type Contact = FormValues<typeof forms.contact>;
```

A form becomes public only when you mount a route for it. TypeScript checks the form name passed to `submit`. `FormValues` infers the required fields and their value types. The server validates every request against the definitions.

For standalone access, create `src/lib/crm.ts`.

```ts
import { createCrm } from "@7ovr/crm";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms);
```

For CMS sign-in, replace the standalone module with the [Shared Server Module](../auth/share-cms-access.md). Both setups use the same contact route.

## Accept Contact Messages

Create `src/app/api/contact/route.ts`.

```ts
import { crm } from "@/lib/crm";

export const POST = crm.submit("contact", { successPath: "/contact/sent" });
```

Create `src/app/contact/page.tsx`. This form works without client JavaScript. The handler redirects to `/contact/sent` after a successful POST. The hidden spam trap should stay empty.

```tsx
import { forms } from "@/lib/forms";

export default function ContactPage() {
  const { email, message } = forms.contact.fields;
  return (
    <form action="/api/contact" method="post">
      <label>
        {email.label}
        <input type="email" name="email" required={email.required} />
      </label>
      <label>
        {message.label}
        <textarea name="message" maxLength={message.maxLength} required={message.required} />
      </label>
      <input type="text" name="_website" hidden autoComplete="off" tabIndex={-1} />
      <button type="submit">Send message</button>
    </form>
  );
}
```

Create `src/app/contact/sent/page.tsx` for the confirmation. Both pages work with Cache Components and partial prefetching without reading `searchParams`.

```tsx
export default function Sent() {
  return <h1>Thanks for your message</h1>;
}
```

The basic form displays JSON on errors. For inline feedback, [Show Errors Beside the Fields](../forms/submissions.md#show-errors-beside-the-fields). To enable the second form, follow [Newsletter Consent](../forms/newsletter-consent.md).

## Mount the Inbox

If the inbox returns `503` during setup, check server warnings for missing settings, the canonical origin and sign-in configuration. Also verify the database connection and migrations. The browser receives a generic error.

The built-in inbox calls these exact API paths. Exclude `/api/` and `/admin` from public rewrites and caching.

`src/app/api/crm/inbox/route.ts` for both setups

```ts
import { crm } from "@/lib/crm";

export const GET = crm.adminHandler;
export const POST = crm.adminHandler;
```

`src/app/api/crm/auth/[...path]/route.ts` for standalone access only

```ts
import { crm } from "@/lib/crm";

export const GET = crm.authHandler;
export const POST = crm.authHandler;
```

`src/app/admin/inbox/page.tsx`

```tsx
import { Admin } from "@7ovr/crm/admin";
import "@7ovr/crm/admin.css";

export const metadata = { robots: { index: false, follow: false } };

export default function InboxPage() {
  return <Admin />;
}
```

### Give Contacts its own URL

The page above handles both Inbox and Contacts. To use `/admin/contacts`, set `<Admin basePath="/admin" />` on the inbox page and add this file.

`src/app/admin/contacts/page.tsx`

```tsx
export { default, metadata } from "../inbox/page";
```

Old links with `?folder=contacts` still work. The admin switches to the new path after sign-in and keeps the filters. Leave `basePath` unset for a single-page install. If you use another mount point, pass that path to `basePath` and serve both child routes there.

### Search and filter

Type a sender’s name or email to search. Results update automatically. Message bodies and other form answers are excluded. Use the clear button or Escape to reset the search. Search ignores case and treats punctuation literally. Use **Type** to filter by form. **Status** defaults to **Active**, which includes read and unread submissions and hides archived ones. Choose **Unread**, **Read**, **Archived** or **All** to change the view. Use the **Actions** menu on a row to mark it read or unread, archive it, restore it, or confirm deletion. The unread badge counts all unarchived, unread submissions, independent of filters.

Select a column heading to sort the full filtered list. Select it again to reverse the order. The inbox and contact history start with the newest submissions first. Contacts and contact history include archived messages by default. In Contacts, **Status** and **Type** select people with at least one matching submission. The submission count still includes every submission for that email.

Contacts group submissions by the supplied email address. Names, addresses and phone numbers are self-reported. Verify ownership independently before relying on them for account changes or sharing personal information. Deleting a contact removes all its submissions and associated consent records, including archived submissions.

The URL restores the folder, filters, sort order, page, page size and open record. Searches stay in memory by default. The admin removes old `q` values on mount. A direct visit with a query can still reach the host before the admin loads. Redact admin query strings at the proxy and in telemetry.

For shareable searches, explicitly set `<Admin searchInUrl />`. Then `/admin/contacts?q=maya&type=enquiry&status=read` opens matching contacts with path routing. Query values can appear in browser history, request logs and analytics. Set the HTTP header `Referrer-Policy: no-referrer` on all admin pages and exclude them from analytics.

The inbox supports English and Polish, the shared theme and a custom `brand`. Use `defaultLanguage="pl"` to start in Polish. For a combined admin, wrap the pages in `<AdminPreferences namespace="cms" defaultLanguage="pl" documentLanguage fallback="Studio">{children}</AdminPreferences>` from `@7ovr/ui/provider`. Import `@7ovr/cms/admin.css` in the shared layout, or a dark panel can flash white on reload. Use the same UI release across products. This applies the CMS language and theme while the inbox is still loading. Without the wrapper, the inbox starts with CRM preferences and switches to CMS preferences when the server confirms shared access.

## Browse Contacts

Open **Contacts** to see the sender directory. Select an email address to see its submissions, including archived messages. Opening a contact leaves unread counts unchanged. Opening an individual submission from a row or a direct link marks it as read. Choose **View contact** from the menu of a submission with a recognized email address to see that sender’s full history. The **Message** column previews the text or textarea field named `message`, falling back to the first textarea. Forms without a message show **No message**. Select the preview to open the full submission. The contact panel shows the most recent available name, company and phone number, plus the email, submission count and last submission time across all forms. Filters only change the table.

CRM groups messages by the first submitted field configured as `email` on each form, ignoring case. Messages without a matching field stay in the inbox. The directory uses the current field definitions, so renaming an email field can hide older messages from Contacts. The directory uses the latest submitted name (`name`, `fullName`, or separate `firstName` and `lastName` fields), falling back to the email address in the detail header.

Use **Delete contact** in the row below the breadcrumbs or in the directory’s **Actions** menu. Confirming permanently deletes the submissions grouped under that contact and their consent records, including archived submissions and forms hidden by filters. Check the email and total in the confirmation dialog. If the count changes, refresh the list and review it again. To delete just one message, use the action on the submission itself.

For a full erasure request, review submissions from retired forms, renamed fields, secondary addresses and free text separately. Those matches can belong to other people. Check any external exports, logs and backups against your retention policy.

A contact record does not establish newsletter consent. Check the [Consent Field](../forms/newsletter-consent.md) on the original submission.

## Verify the Setup

1. Start the site and open `/contact` on the exact origin in `SITE_URL`. Send a message and check that the thank-you heading appears.
2. Open `/admin/inbox` and sign in. The new message should be unread. Open it to mark it read, then archive it. Choose **Archived** in the status filter and restore the message.
3. Sign out. Opening `/api/crm/inbox` should return HTTP 401. On a shared site, signing out also ends the CMS session.

Once the inbox works, you can [Set Up Owner Email Alerts](../forms/owner-alerts.md) without changing the contact form or its confirmation.
