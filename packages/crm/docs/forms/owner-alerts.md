# Owner Email Alerts

One site, one fixed recipient, one shared switch. Only the authenticated administrator can turn alerts on or off. Each installation needs a separate CRM database. With no configuration, the inbox works as before.

## Configure the server

Apply `crm-migrate` first. Use `crm-migrate --shared-auth` when sharing CMS access. Verify the sending domain, turn off email tracking and keep the API key on the server. A domain restriction limits senders, so the server must enforce the destination separately.

```ts
import { after } from "next/server";
import { createCrm } from "@7ovr/crm";
import { resend } from "@7ovr/crm/resend";

const crm = createCrm(forms, {
  ownerAlerts: {
    forms: ["contact"],
    from: "alerts@notify.example.org",
    to: "owner@example.org",
    dailyCap: 20,
    siteName: "Example",
    locale: "en",
    transport: resend(process.env.RESEND_API_KEY!),
    schedule: after,
  },
});
```

Only pass this option when credentials and both addresses are configured for the live deployment. The daily cap is per UTC day. Allocate it across sites sharing an account. Exceeding it saves the enquiry and counts a skipped alert. Never use a visitor's address as the recipient. The link opens the authenticated inbox at `/admin/inbox` under the CRM origin. Override `inboxPath` for custom routing. The provider receives a submission ID in the link, the site name and configured addresses. No form answers go to the provider.

## Delivery and recovery

The host callback runs a task after the response. For other frameworks provide the equivalent scheduler. Without one, delivery waits for recovery. Independently call `await crm.drainAlerts({ limit: 20, budgetMs: 20000 })` hourly from a trusted process or authenticated endpoint. Keep a single drain within the host timeout. Monitor missing runs, exceptions and `ok: false`. A null result means alerts are unavailable. Counts summarize the current settings generation. Acceptance means the provider accepted the message. It cannot confirm inbox delivery.

Delivery uses the submission UUID for idempotency, up to five claims, a 60-second lease and a 23-hour lifetime. An alternative `AlertTransport` must honor the abort signal and deduplicate the same key for at least 24 hours. Terminal history expires after 30 days or on deletion of the enquiry.

Open the bell in the inbox header to enable alerts. Turning them off invalidates pending work. A request already in flight can finish. Before changing owners, disable alerts, retire old deployments and allow in-flight sends to finish. Confirm the new address in the inbox and enable again. Revoke the deployment key to stop sending if the inbox is unavailable. Leave the additive schema in place on rollback.
