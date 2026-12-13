# 7Ovr CRM

A visitor sends a message at `/contact`. Your client opens `/admin/inbox` to read it, mark it unread, archive it or delete it. Messages stay in your PostgreSQL database. No email delivery service is required.

[Quick Start](#quick-start) / [Share CMS Access](#share-cms-access) / [Newsletter Consent](#newsletter-consent) / [Submission Reference](#submission-reference)

## Quick Start

Use a Next.js App Router site with React 19, a Node.js server and PostgreSQL. These examples use `@/*` for `./src/*` and assume your app has a root layout. The form and inbox live on the same origin.

```sh
npm install @7ovr/crm
```

Set `DATABASE_URL` to your PostgreSQL connection string and `SITE_URL` to the exact site origin in your untracked `.env.local` and deployment environment. Use `http://localhost:3000` for local development or an HTTPS origin such as `https://example.com` in production. Omit the trailing slash. Keep all credentials on the server.

### Choose Who Signs In

| Setup              | Credentials                              | Run on deployment                                           | Sign-in routes                 |
| ------------------ | ---------------------------------------- | ----------------------------------------------------------- | ------------------------------ |
| Standalone inbox   | Generate once with `npx crm-credentials` | `npx crm-migrate`                                           | Mount the CRM auth route below |
| Existing CMS admin | Keep the CMS credentials and secret      | `npx crm-migrate --shared-auth` alongside `npx cms-migrate` | Keep only the CMS auth route   |

**Standalone.** Save the generated admin password in a password manager. Copy `CRM_ADMIN_PASSWORD_HASH` and `BETTER_AUTH_SECRET` from the command output into the server environment. Run the migration before starting the site.

**With CMS.** Use [Share CMS Access](#share-cms-access) when creating the server module. Skip credential generation and the CRM auth route. The migration flag controls which tables are created. The `authorizeAdmin` option controls which session the inbox accepts.

### Define the Forms

Create `src/lib/forms.ts`. Importing from `@7ovr/crm/forms` lets client components reuse labels, length limits and types without importing server code.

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

### Accept Contact Messages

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

The basic form displays JSON on errors. For inline feedback, use the same endpoint with a typed submitter.

### Show Errors Beside the Fields

Use `createSubmitter` in a client component. It accepts a form definition and a local endpoint. The helper requests JSON, so the same route can redirect a standard HTML form and return a typed result to JavaScript.

```ts
import { createSubmitter } from "@7ovr/crm/forms";
import { forms, type Contact } from "@/lib/forms";

const submitContact = createSubmitter(forms.contact, "/api/contact");

export async function sendContact(values: Contact) {
  const result = await submitContact(values);
  if (result.ok) return { message: "Thanks for your message" };
  if (result.error === "invalid_submission") {
    return {
      message: "Check your answers",
      email: result.fieldErrors.email ? "Enter a valid email address" : undefined,
      messageBody:
        result.fieldErrors.message === "too_long"
          ? "Shorten your message"
          : result.fieldErrors.message
            ? "Enter a message"
            : undefined,
    };
  }
  if (result.error === "rate_limited") {
    return { message: `Try again in ${result.retryAfter} seconds` };
  }
  return { message: "Could not send your message. Please try again." };
}
```

Show the message in a status region. Connect each input to its error with `aria-describedby` and set `aria-invalid` while the error is visible. Error codes are `required`, `invalid`, `invalid_email`, `too_long` and `consent_required`. A form-level validation error can have no field errors. The helper sends no cookies, refuses redirects and reports network or unexpected response failures as `unavailable`. Pass an optional `AbortSignal` as the second argument to the returned function to cancel the request. Cancellation rejects the promise.

### Mount the Inbox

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

### Verify the Setup

1. Start the site and open `/contact` on the exact origin in `SITE_URL`. Send a message and check that the thank-you heading appears.
2. Open `/admin/inbox` and sign in. The new message should be unread. Open it to mark it read, then archive it and restore it from **Archived**.
3. Sign out. Opening `/api/crm/inbox` should return HTTP 401. On a shared site, signing out also ends the CMS session.

## Share CMS Access

Use this setup when the editor, inbox and public forms share one origin. Your CMS version must expose `cms.authorizeAdmin`. If you set `CMS_ORIGIN`, it must match `SITE_URL` for this example. The single administrator gains access to both products.

Keep the existing `CMS_ADMIN_PASSWORD_HASH`, `BETTER_AUTH_SECRET` and CMS auth routes. Run `npx crm-migrate --shared-auth` to create the inbox and rate-limit tables. Continue running CMS migrations separately. Sharing the database alone keeps sign-ins independent.

Use this version of `src/lib/crm.ts` with the forms and routes from [Quick Start](#quick-start). Omit `/api/crm/auth/[...path]`.

```ts
import { createCrm } from "@7ovr/crm";
import { cms } from "@/lib/cms";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms, { authorizeAdmin: cms.authorizeAdmin });
```

- In the CMS admin page, import `{ InboxLink }` from `@7ovr/crm/admin` and add `navigation={<InboxLink />}` to the existing `<Admin />`. Pass `href` for a custom inbox path. The badge fetches only the unread count on mount, on return to the tab and once a minute while visible. Use a plain link if you prefer no count.
- In the CRM inbox page, add `navigation={<a href="/admin">Content</a>}` to `<Admin />`.
- If Next.js owns `/contact`, exclude that path from the CMS proxy. For the standard CMS matcher, insert `contact(?:/|$)|` immediately after `(?!`. A contact form on an existing CMS page needs no matcher change.

### Reuse a Connection Pool

The setup above opens a pool per product. To share connections too, install `@7ovr/core` and pass the same pool to both factories. In your existing server module, keep the site's content configuration as `site` and import `forms` from the example above.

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

## Newsletter Consent

Create `src/app/api/newsletter/route.ts` to enable the second form.

```ts
import { crm } from "@/lib/crm";

export const POST = crm.submit("newsletter");
```

Render an initially unchecked checkbox with `forms.newsletter.fields.consent.label`. Send the checked state only after the visitor opts in. A URL-encoded checkbox sends `on` by default. A JSON request requires the boolean `true`.

```ts
import { createSubmitter } from "@7ovr/crm/forms";
import { forms } from "@/lib/forms";

export const subscribe = createSubmitter(forms.newsletter, "/api/newsletter");
```

The inbox stores the configured consent label and submission time. Changing a label leaves earlier entries intact. Deleting a submission also removes its consent record. The CRM does not verify address ownership or send campaigns.

## Submission Reference

Use a same-origin POST with `application/json` or `application/x-www-form-urlencoded`. The body limit is 32 KiB. File uploads and multipart bodies are unsupported.

Text, email, telephone (`tel`) and textarea fields accept strings. The server trims surrounding whitespace and rejects undeclared fields. Default lengths are 250 characters for text and telephone, 254 for email and 5,000 for textarea. Set `maxLength` to customize the limit up to 10,000. Email stays capped at 254. The inbox displays values as plain text.

### Response Codes

| HTTP status | Meaning                                              | Client action                                                                    |
| ----------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| 202         | `{"accepted":true}`                                  | Show a confirmation                                                              |
| 303         | Local redirect unless `Accept` is `application/json` | Let the browser follow the redirect                                              |
| 400 / 415   | Malformed body or unsupported content type           | Check the encoding and content type                                              |
| 403 / 405   | Origin mismatch or wrong method                      | Check the site origin, proxy and POST route                                      |
| 413         | Body exceeds 32 KiB                                  | Ask for a shorter submission                                                     |
| 422         | Invalid answers                                      | Read `fieldErrors` for codes keyed by field name or `fields` for the names alone |
| 429         | Rate limit reached                                   | Wait for the number of seconds in `Retry-After`                                  |
| 503         | Service unavailable                                  | Check the server environment, migrations and database connection                 |

### Spam Controls and Retention

- A filled `_website` field gets a success response without creating an entry. Identical normalized submissions to one form are collapsed for one minute across visitors.
- By default PostgreSQL limits all forms together to 60 attempts per minute. A trusted client address enables an additional limit of five attempts per minute. On Vercel the package uses the platform address header. Elsewhere, pass `clientAddress(request)` only when your infrastructure supplies a verified address. The default ignores generic forwarding headers. Rate limits return HTTP 429 with `Retry-After`.
- The limiter stores keyed hashes for client addresses and duplicates. Expired counters are cleaned up on later traffic. Stored submissions remain until deleted. Set an appropriate retention process for the data your site collects.

### Customize Submission Limits

Set either limit in the existing server configuration. Both values are positive whole numbers. Keep `authorizeAdmin` and `pool` in the same options object when sharing CMS access.

```ts
import { createCrm } from "@7ovr/crm";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms, {
  rateLimit: { sitePerMinute: 120, clientPerMinute: 8 },
});
```

The limits apply across forms and server instances using the same tables. Invalid answers, duplicates and spam traps consume attempts. Requests blocked by the client limit do not use up the site allowance. These settings leave admin login limits unchanged. If you have no trusted address source, only the site limit applies.
