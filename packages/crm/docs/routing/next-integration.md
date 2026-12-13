# Next.js Integration

Build a contact page at `/contact` and give the client a private inbox at `/admin/inbox`. The same setup works with standalone credentials or an existing CMS login.

Use the Next.js App Router with React 19, a Node.js server and PostgreSQL. The examples assume a root layout and `@/*` mapped to `./src/*`. The forms, API and inbox share one origin. For other React apps, see [React Without Next.js](react-integration.md).

## Install the CRM

```sh
npm i @7ovr/crm
```

Set `DATABASE_URL` to your PostgreSQL connection string and `SITE_URL` to the exact site origin in your untracked `.env.local` and deployment environment. Use `http://localhost:3000` for local development or an HTTPS origin such as `https://example.com` in production. Omit the trailing slash. Keep all credentials on the server.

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

export const POST = crm.submit("contact", { successPath: "/contact?sent=1" });
```

Create `src/app/contact/page.tsx`. This form works without client JavaScript. The handler redirects back to the page after a successful POST. The hidden spam trap should stay empty.

```tsx
import { forms } from "@/lib/forms";

type Props = { searchParams: Promise<{ sent?: string }> };

export default async function ContactPage({ searchParams }: Props) {
  if ((await searchParams).sent === "1") return <h1>Thanks for your message</h1>;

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

The basic form displays JSON on errors. For inline feedback, [Show Errors Beside the Fields](../forms/submissions.md#show-errors-beside-the-fields). To enable the second form, follow [Newsletter Consent](../forms/newsletter-consent.md).

## Mount the Inbox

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

Search submitted answers by entering text and pressing Enter. Search ignores case and treats punctuation literally. Combine it with a form filter or the unread and archived folders. Clear the query to return to the full folder. The unread badge counts all unarchived, unread submissions, independent of filters.

The inbox supports English and Polish, the shared theme and a custom `brand`. Use `defaultLanguage="pl"` to start in Polish.

## Verify the Setup

1. Start the site and open `/contact` on the exact origin in `SITE_URL`. Send a message and check that the thank-you heading appears.
2. Open `/admin/inbox` and sign in. The new message should be unread. Open it to mark it read, then archive it and restore it from **Archived**.
3. Sign out. Opening `/api/crm/inbox` should return HTTP 401. On a shared site, signing out also ends the CMS session.
