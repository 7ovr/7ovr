# Submission Reference

Use a same-origin POST with `application/json` or `application/x-www-form-urlencoded`. The body limit is 32 KiB. File uploads and multipart bodies are unsupported.

Text, email, telephone (`tel`), web address (`url`) and textarea fields accept strings. The server trims surrounding whitespace and rejects undeclared fields. Default lengths are 250 characters for text and telephone, 254 for email, 2,048 for web addresses and 5,000 for textarea. Set `maxLength` to customize the limit up to 10,000. Email stays capped at 254. The inbox displays values as plain text, except for web addresses.

A `url` field accepts one `http` or `https` address, such as a link to a shared file. A missing protocol becomes `https`. Other protocols, embedded credentials and hosts without a dot return `invalid`. The inbox shows the full address as a link that opens in a new tab. Visitors choose the destination, so treat it like a link in an email from a stranger. Changing an existing text field to `url` also makes its valid saved addresses clickable.

## Show Errors Beside the Fields

With the [Contact Form](../routing/next-integration.md#define-the-forms) configured, use `createSubmitter` in a client component. It accepts a form definition and a local endpoint. The helper requests JSON, so the same route can redirect a standard HTML form and return a typed result to JavaScript.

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

## Response Codes

Use a successful response to show the visitor a confirmation. Spam traps and suppressed duplicates can return the same response without saving a message. For [Owner Email Alerts](owner-alerts.md), let the CRM queue the alert when it saves the enquiry. Sending an email from the response handler can create false or duplicate alerts.

| HTTP status | Meaning                                                         | Client action                                                                    |
| ----------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 202         | `{"accepted":true}`                                             | Show a confirmation                                                              |
| 303         | Redirect to `successPath` unless `Accept` is `application/json` | Let the browser follow the redirect                                              |
| 400 / 415   | Malformed body or unsupported content type                      | Check the encoding and content type                                              |
| 403 / 405   | Origin mismatch or wrong method                                 | Check the site origin, proxy and POST route                                      |
| 413         | Body exceeds 32 KiB                                             | Ask for a shorter submission                                                     |
| 422         | Invalid answers                                                 | Read `fieldErrors` for codes keyed by field name or `fields` for the names alone |
| 429         | Rate limit reached                                              | Wait for the number of seconds in `Retry-After`                                  |
| 503         | Service unavailable                                             | Check the server environment, migrations and database connection                 |

## Spam Controls and Retention

- A filled `_website` field gets a success response without creating an entry. Identical normalized submissions to one form are collapsed for one minute across visitors.
- By default PostgreSQL limits all forms together to 60 attempts per minute. A trusted client address enables an additional limit of five attempts per minute. On Vercel the package uses the platform address header. Elsewhere, pass `clientAddress(request)` only when your infrastructure supplies a verified address. Return `undefined` for an unknown address. A malformed value or thrown exception from a custom resolver stops the request with HTTP 503. The default ignores generic forwarding headers. Rate limits return HTTP 429 with `Retry-After`.
- The limiter stores keyed hashes for client addresses and duplicates. Each counter resets on its own expiry. The first accepted attempt of a new site window clears expired counters. IPv6 addresses within one /64 share a limit. IPv4-mapped addresses share the corresponding IPv4 limit. The configured address resolver also applies to standalone CRM sign-in, which allows 10 checks per client per minute and 60 per site. For shared sign-in, configure the resolver on the CMS as well. Stored submissions remain until deleted. Set an appropriate retention process for the data your site collects.

## Customize Submission Limits

Set either limit in the existing server configuration. Both values are positive whole numbers. Keep `authorizeAdmin` and `pool` in the same options object when sharing CMS access.

```ts
import { createCrm } from "@7ovr/crm";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms, {
  rateLimit: { sitePerMinute: 120, clientPerMinute: 8 },
});
```

The limits apply across forms and server instances using the same tables. Invalid answers and duplicates consume attempts. The origin, traffic and concurrency checks run before the bounded body read. Malformed bodies and filled spam traps skip PostgreSQL entirely. Requests blocked by the client limit do not use up the site allowance. These settings leave admin login limits unchanged. If you have no trusted address source, only the site limit applies.

## Protect public endpoints

Keep a single CRM instance for the site so its forms share a concurrency limit. Configure a trusted proxy and rate-limit each public form path before it reaches the app. You can also pass a `traffic.allow` callback to consult a shared limiter before consuming a request body. [Protect Public Routes](https://unpkg.com/@7ovr/core/dist/docs/security/request-guards.html#protect-public-routes-before-database-access)

## Retain enquiries by last contact

After backing up and running `crm-migrate` with the existing authentication mode, enable only the forms you want to clean up. Existing and new submissions are in scope. Review older records and protect project correspondence **before** the first applied run.

```ts
const crm = createCrm(forms, {
  pool,
  authorizeAdmin: cms.authorizeAdmin,
  retentionMonths: { contact: 12 },
});

const preview = await crm.purgeExpired("contact");
// In an authenticated maintenance job after reviewing the preview
const batch = await crm.purgeExpired("contact", { apply: true, limit: 100 });
```

- The default is preview. The result gives `matched`, `deleted` and `more`. Limits range from 1 to 1,000. Run a bounded number of batches and alert if work remains. Locked rows are skipped during deletion and can be picked up on the next run. Schedule this alongside existing daily maintenance to share a database wake-up. No timer runs inside CRM.
- The configured number of calendar months runs from the latest submission or recorded external contact in UTC. The first configured sender address groups submissions within a form using the same normalized email as Contacts. A row without an address is assessed independently. Another person using the same address can extend the period. Review changes to form email fields before applying cleanup.
- Inbox, unread and archived messages all qualify. In the submission panel turn on **Replied** after corresponding outside CRM, or choose **Record another reply** from the menu for a later one. Both use the current server time. Turning **Replied** off clears the recorded date. CRM cannot read your mailbox. Delete mailbox copies separately and document backup expiry. Turn off **Delete automatically** for each record you need to keep. Those submissions survive both automatic cleanup methods. Turning it back on restores eligibility using the original contact history. Manual deletion still works.
- Set reminders before a promised deadline and allow for job delays. This is permanent deletion. Keep a separate retention policy for project records and other legal obligations. Do not mix this schedule with an earlier archive-age rule for the same records.

## Expire archived submissions

Run `npx crm-migrate` before serving the upgraded CRM. Keep the existing `--shared-auth` flag if you use the CMS session. Back up first. Use a direct PostgreSQL connection or a session pool. The migration role needs the database’s `TEMPORARY` privilege to verify existing indexes. The migration adds columns under a short lock, then fills 500 submissions per batch while new submissions continue. Indexes build concurrently. Rerun the same command after an interruption. Wait for the success message before deploying the updated app. Older binaries cannot run migrations against the new ledger. [Online upgrade and recovery](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#online-upgrades)

Nothing expires automatically. In a trusted server job, preview one batch using an age in whole days since archiving. Older archives start their clock when their batch is processed. Restoring a submission clears its archive date.

```ts
const policy = { olderThanDays: 180, limit: 100 };
const preview = await crm.purgeArchived(policy);
```

Choose the retention period for your client, including any need to retain consent evidence. Valid ages range from 1 to 36,500 days and batches from 1 to 1,000 records. After reviewing the preview, call `crm.purgeArchived({ ...policy, apply: true })` to permanently remove one eligible batch and its consent data. The operation rechecks current records, skips locked rows and returns matched and deleted counts. Schedule repeated small batches outside peak traffic. Never expose this method directly to visitors.

## Follow Up in the Inbox

Run `crm-migrate` with the site's usual authentication mode before deploying. A separate `crm_followup` ledger adds a flag to each enquiry. Leave it in place when rolling back.

Open a submission to read the message beside its **Details** and its **Status** switches: **Read**, **Replied** and **Flagged**. Details lists the received date, short answers and the form. Links and longer answers stay under the message. The list menu has the same actions. A flag appears next to the sender’s name, and the **Flagged** filter lists active flagged submissions. Archived submissions retain their flags when restored. **Unanswered** shows active submissions without a recorded reply, including forms that may need no response. Both filters apply to the current search and exports. **Reply** opens the local mail app without sending or recording a reply. Turn on **Replied** only after contacting the sender. That date also affects inactivity retention when configured.

Use Alt+Down and Alt+Up in a message to open the next or previous enquiry in the filtered list. **Undo archive** restores the last archived message in this panel. Archiving and flagging are independent.
