# Owner Email Alerts

A signed-in administrator can select the bell next to the account menu in the inbox header. When alerts are off, **Set up notifications** below the **Inbox** heading opens the same settings. Check the locked recipient and turn on **New submissions**. The switch starts off and applies to the whole site. The developer configures the sender, recipient and eligible forms on the server. Visitors get the usual confirmation and no email.

The owner receives a short email in English or Polish with the site name and a link to the private enquiry. The HTML and plain-text versions both leave visitor details and message content in the inbox. The illustration uses no remote images.

The CRM queues one alert in the same transaction as each eligible new enquiry. Spam traps and suppressed duplicates can return a [Success Response](submissions.md#response-codes) without creating an enquiry. Sending mail from the form handler based on that response would alert the owner incorrectly.

## Configure the Site

1. Give each installation its own CRM database. Back up before upgrading. Run `npx crm-migrate` for standalone access or `npx crm-migrate --shared-auth` for [Shared CMS Access](../auth/share-cms-access.md). Keep the existing authentication mode. Wait for success before deploying. Migration 005 adds failure reporting for installations already using 004. Use the same database role as the application, or grant it SELECT and UPDATE on `crm_alert_settings` plus SELECT, INSERT, UPDATE and DELETE on `crm_alerts`. Confirm that a test submission saves with alerts off.
2. Set `SITE_URL` to the exact HTTPS origin serving the form and inbox, without a trailing slash. Use the final host after redirects for both the site and any recovery request. The default private link is `/admin/inbox?submission=<uuid>`. For a custom mount, set `inboxPath` to a path on that origin without a query or fragment.
3. For Resend, [Verify the Sending Domain](https://resend.com/docs/add-a-domain), turn off open and click tracking and create a [Sending Access Key](https://resend.com/docs/dashboard/api-keys/permissions) restricted to that domain. Use one key per site. You can also [Use Another Provider](#use-another-provider).
4. Choose one plain email address for each of `from` and `to`. Confirm the owner address before deployment. Keep credentials and routing on the server. The provider receives the addresses, site name and private link including the submission ID. The email omits all visitor answers and login tokens.

## Review Privacy and Access

Before enabling alerts, check each language of the site's published privacy notice, including any CMS overrides. Name the provider and explain who gets the email, which addresses and identifiers the provider processes, and how the private link works. Check the provider's retention and transfer terms for the account. The CRM's cleanup only removes its own job history. Provider records and copies in the owner's mailbox have separate retention settings.

Test the link while signed out. A protected deployment can require a hosting account before the CRM sign-in. Give the owner access through both checks. Never put a session token or deployment credential in the link.

## Add the Server Option

This example uses the [Contact Form Definition](../routing/next-integration.md#define-the-forms), the built-in Resend adapter and Next.js on Vercel. Use a CRM build that exports `@7ovr/crm/resend`. The 0.0.2 release predates owner alerts.

Set these server variables only in production. For another host, replace the production check with its deployment signal. A local production build should never send real email.

| Variable              | Value                                            |
| --------------------- | ------------------------------------------------ |
| `CRM_ALERT_FROM`      | A sender address on your verified domain         |
| `CRM_ALERT_TO`        | The site owner's address, fixed on the server    |
| `CRM_ALERT_DAILY_CAP` | Maximum new alerts per UTC day, for example `20` |
| `RESEND_API_KEY`      | The site's sending key, stored as a secret       |

```ts
import { after } from "next/server";
import { createCrm, type OwnerAlerts } from "@7ovr/crm";
import { resend } from "@7ovr/crm/resend";
import { forms } from "@/lib/forms";

function ownerAlerts(): OwnerAlerts<"contact"> | undefined {
  if (
    process.env.VERCEL !== "1" ||
    process.env.VERCEL_ENV !== "production" ||
    process.env.NODE_ENV === "development"
  )
    return;
  const { CRM_ALERT_FROM: from, CRM_ALERT_TO: to, RESEND_API_KEY: key } = process.env;
  const dailyCap = Number(process.env.CRM_ALERT_DAILY_CAP);
  if (
    !from ||
    !to ||
    !key?.trim() ||
    !Number.isInteger(dailyCap) ||
    dailyCap < 1 ||
    dailyCap > 1_000_000
  )
    return;

  return {
    forms: ["contact"],
    from,
    to,
    dailyCap,
    siteName: "Example Studio",
    locale: "en",
    transport: resend(key),
    schedule: after,
  };
}

const alerts = ownerAlerts();
export const crm = createCrm(forms, alerts ? { ownerAlerts: alerts } : {});
```

For an existing integration, add `ownerAlerts` alongside your current options. Preserve `authorizeAdmin`, the connection pool and retention settings. Omit the option to keep the inbox free of notification controls. A missing migration can leave the bell visible but settings unavailable. Enquiries saved during that gap get no alert.

- **Forms and language.** List eligible form names. The email uses the configured `siteName` or the form label, and `locale` defaults to `"en"`. Choose `"pl"` for Polish.
- **Daily cap.** Set an integer from 1 to 1,000,000. For example, `20` allows 20 new jobs per UTC day across eligible forms. Additional enquiries are saved and their alerts skipped. Toggling the switch leaves this count intact. Allocate caps across sites sharing a provider account and allow for other email and retries.

## Use Another Provider

Import `AlertTransport` as a type from `@7ovr/crm`. Replace `resend(key)` with your transport and replace the Resend key check with your provider's credential check. Keep the form handler, recipient, daily cap and recovery job unchanged.

The transport receives the rendered message and `{ idempotencyKey, signal }`. Honor cancellation and deduplicate each key for at least 24 hours, matching [Resend Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys). Return `accepted` with a provider ID, `retry` with an optional `retryAfterMs`, or `failed` with category `credentials`, `sender`, `quota`, `rejected` or `uncertain`.

## Schedule Recovery

The `schedule` callback runs work after the response. Outside Next.js supply an equivalent callback, or omit it and let the scheduled worker handle all delivery. In either case, configure a separate hourly job before enabling alerts. A missed callback needs recovery even if nobody else visits.

Run this inside a trusted worker or behind an authenticated server endpoint. The application must schedule the job and monitor missed runs. Calling the method can send real emails.

```ts
const report = await crm.drainAlerts({ limit: 20, budgetMs: 20000 });
if (!report?.ok) throw new Error("Check CRM owner alerts");
```

The example shows the defaults. Leave time for database work within the host timeout. Each job allows up to 26 claims, with a 60-second lease and a five-second transport timeout. After the initial attempt and a possible quick retry, hourly recovery can keep trying throughout the 23-hour window. Backoff grows to about 30 minutes unless the provider requests longer. More frequent recovery may exhaust attempts sooner. Permanent errors stop immediately. Retries reuse the same key. Jobs expire 23 hours after creation. Recovery removes completed history older than 30 days in batches. Deleting the enquiry removes its job.

## Check Delivery

Select the bell and check the address before enabling **New submissions**. With the owner's agreement, save one new test enquiry. Confirm that the link opens the right message after sign-in. Reopen the panel for the latest status.

Before deploying a template change, let pending jobs finish. Retries reuse their original idempotency key and a provider can reject a different message with the same key.

| Result                 | What to check                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `null` or missing bell | Check the deployment guard, server configuration and logs.                                                  |
| `changed`              | Origin or recipient differs from the approved configuration. Confirm the new address before enabling again. |
| `pending`              | Check the scheduler and `oldestPendingSeconds`. Work waiting over two hours is overdue.                     |
| `suppressed`           | The site exceeded its UTC allowance. Review the shared quota. Skipped alerts are never backfilled.          |
| `failed` or `expired`  | Check provider errors, key permissions, quota and scheduler history. The enquiry stays in the inbox.        |
| `accepted`             | The provider accepted the request. Check delivery or bounce events separately.                              |

Job counts cover retained records for the current switch setting since its last change. Suppression counts cover the current UTC day. Monitor the redacted `CRM owner alert skipped` warning for each capped enquiry, including those between the last check and midnight UTC. Each recovery run reports `newFailures` once per failed or expired job. It returns `ok: false` for these losses even when a later alert succeeded. Once reported, a newer acceptance clears the warning. `failureReasons` counts retained outcomes by category without including provider messages or recipient addresses. A final crashed attempt counts as `exhausted`. Monitor exceptions and `ok: false`. Keep secrets, email addresses and private URLs out of logs.

Record failures before changing the switch. Recovery reports cover the current activation, so switching off and on can hide earlier losses. Check the logs for `CRM owner alert failed` and `CRM owner alerts require attention`. A final failure can keep recovery unhealthy until a newer alert succeeds.

Resend rate limits can be retried. Daily and monthly quota errors end the job. A quota reset or a replacement key does not resend a failed alert. Check the inbox for missed enquiries, fix the cause and use a new test enquiry to check delivery.

## Disable or Transfer

If the destination has already changed, choose **Turn off everywhere** to invalidate the old approval before reverting a deployment. Turn off alerts before changing owners or rolling back. This invalidates outstanding jobs. An in-flight send can finish. Retire old deployments before handing over access. Revoke the site key if necessary. Leave the migration in place and avoid running an older migrator against the upgraded database. Enabling again never sends alerts for earlier enquiries. Rotating the key alone leaves the switch unchanged.
