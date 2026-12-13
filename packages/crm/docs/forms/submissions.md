# Submission Reference

Use a same-origin POST with `application/json` or `application/x-www-form-urlencoded`. The body limit is 32 KiB. File uploads and multipart bodies are unsupported.

Text, email, telephone (`tel`) and textarea fields accept strings. The server trims surrounding whitespace and rejects undeclared fields. Default lengths are 250 characters for text and telephone, 254 for email and 5,000 for textarea. Set `maxLength` to customize the limit up to 10,000. Email stays capped at 254. The inbox displays values as plain text.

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
- By default PostgreSQL limits all forms together to 60 attempts per minute. A trusted client address enables an additional limit of five attempts per minute. On Vercel the package uses the platform address header. Elsewhere, pass `clientAddress(request)` only when your infrastructure supplies a verified address. The default ignores generic forwarding headers. Rate limits return HTTP 429 with `Retry-After`.
- The limiter stores keyed hashes for client addresses and duplicates. Each counter resets on its own expiry. The first accepted attempt of a new site window clears expired counters. Equivalent IPv6 spellings and IPv4-mapped addresses share their respective client limits. Stored submissions remain until deleted. Set an appropriate retention process for the data your site collects.

## Customize Submission Limits

Set either limit in the existing server configuration. Both values are positive whole numbers. Keep `authorizeAdmin` and `pool` in the same options object when sharing CMS access.

```ts
import { createCrm } from "@7ovr/crm";
import { forms } from "@/lib/forms";

export const crm = createCrm(forms, {
  rateLimit: { sitePerMinute: 120, clientPerMinute: 8 },
});
```

The limits apply across forms and server instances using the same tables. Invalid answers, duplicates and spam traps consume attempts. Requests blocked by the client limit do not use up the site allowance. These settings leave admin login limits unchanged. If you have no trusted address source, only the site limit applies.
