<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr Analytics</h1>
<p align="center">Consent-based page views and unique visitors for the sites you hand over to clients.</p>
<p align="center"><a href="https://www.npmjs.com/package/@7ovr/analytics">npm</a> / <a href="#how-it-works">How It Works</a> / <a href="#requirements">Requirements</a> / <a href="#quick-start">Quick Start</a> / <a href="https://unpkg.com/@7ovr/analytics/dist/docs/setup/next-integration.html">Next.js Guide</a> / <a href="https://unpkg.com/@7ovr/analytics/dist/docs/README.html">Documentation</a> / <a href="https://unpkg.com/@7ovr/analytics/LICENSE">MIT</a></p>

## How It Works

**Visitors choose first.** Nothing is counted until a visitor accepts the consent panel. Accepting issues a random browser identifier in an HttpOnly cookie. Declining, or withdrawing later, stops counting at once. Withdrawal with a valid cookie also erases that browser’s recorded visits. Run the new migration before upgrading and review the [privacy guide](https://unpkg.com/@7ovr/analytics/dist/docs/privacy/what-is-counted.html).

**The client can compare periods.** `/admin/analytics` shows unique visitors and page views for the selected dates and the preceding period of equal length. The chart and page list cover the selected dates. The dashboard flags known gaps and explains when there is too little history to compare. There are no events, referrers, devices, IP addresses or fingerprints to configure or explain.

**You approve the pages.** Only pages rendered with a signed `analytics.page(pathname)` descriptor are counted. Admin, API and preview routes never are. Everything lives in your own PostgreSQL database.

## Requirements

| What you need                 | What it does                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Node.js and PostgreSQL**    | Run the request handlers and store one row per day, page and consenting browser. Use HTTPS.                                            |
| **React 19 and React DOM 19** | Render the consent panel, page view tracker and dashboard. Next.js is optional.                                                        |
| **A privacy policy**          | Describe the cookie and its lifetime. See [What Is Counted](https://unpkg.com/@7ovr/analytics/dist/docs/privacy/what-is-counted.html). |

## Quick Start

This example uses the Next.js App Router with `@/*` mapped to `./src/*` and a standalone dashboard password. To reuse a CMS or CRM sign-in, follow [Share Sign-In and Connections](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html).

```sh
npm i @7ovr/analytics
```

Set `DATABASE_URL` and `SITE_URL`, such as `http://localhost:3000`, in `.env.local`. Run `npx analytics-credentials`, save the password and copy `ANALYTICS_ADMIN_PASSWORD_HASH` and `BETTER_AUTH_SECRET` into `.env.local`. Run `npx analytics-migrate`.

Create `src/lib/analytics.ts` on the server.

```ts
import { createAnalytics } from "@7ovr/analytics";

export const analytics = createAnalytics();
```

Mount the collection routes.

```ts
// src/app/api/analytics/view/route.ts
import { analytics } from "@/lib/analytics";
export const POST = analytics.viewHandler;

// src/app/api/analytics/consent/route.ts
import { analytics } from "@/lib/analytics";
export const POST = analytics.consentHandler;
export const DELETE = analytics.consentHandler;
```

Create `src/components/analytics-settings.tsx` so visitors can change their choice at any time.

```tsx
"use client";

import { useAnalyticsConsent } from "@7ovr/analytics/react";

export function AnalyticsSettings() {
  const { reopen } = useAnalyticsConsent();
  return (
    <button type="button" onClick={reopen}>
      Analytics settings
    </button>
  );
}
```

Keep the provider, settings button and panel in a persistent public layout such as `src/app/(public)/layout.tsx`. Leave admin pages outside that layout.

```tsx
import type { ReactNode } from "react";
import { AnalyticsProvider, ConsentPanel } from "@7ovr/analytics/react";
import { AnalyticsSettings } from "@/components/analytics-settings";
import "@7ovr/analytics/consent.css";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <AnalyticsProvider>
      {children}
      <AnalyticsSettings />
      <ConsentPanel language="en" policyUrl="/privacy" />
    </AnalyticsProvider>
  );
}
```

Render `PageView` only on approved public pages. For example, in `src/app/(public)/page.tsx` use the canonical pathname.

```tsx
import { PageView } from "@7ovr/analytics/react";
import { analytics } from "@/lib/analytics";

export default function Page() {
  return (
    <>
      <h1>Welcome</h1>
      <PageView page={analytics.page("/")} />
    </>
  );
}
```

The [Next.js Guide](https://unpkg.com/@7ovr/analytics/dist/docs/setup/next-integration.html) adds CMS pages, the dashboard, sign-in routes and verification.

## License

[MIT](https://unpkg.com/@7ovr/analytics/LICENSE). Made by [7Ovr](https://7ovr.com/).
