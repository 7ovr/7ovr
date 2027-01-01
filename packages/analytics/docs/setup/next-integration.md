# Next.js Integration

Count consenting visits to the public pages of a Next.js site and give the client a dashboard at `/admin/analytics`. The examples use the App Router, React 19, a Node.js server, PostgreSQL and `@/*` mapped to `./src/*`. The public pages, API routes and dashboard share one origin. Next.js is optional: the handlers take a Web `Request` and return a `Response`.

## Install

```sh
npm i @7ovr/analytics
```

Set these values in your untracked `.env.local` and in the deployment environment. Keep them on the server.

| Variable                        | Required   | Purpose                                                                                                                                                            |
| ------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`                  | Yes        | [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access). Omit it when you pass a `pool`. |
| `SITE_URL`                      | Yes        | Exact site origin, such as `http://localhost:3000` or `https://example.com`.                                                                                       |
| `BETTER_AUTH_SECRET`            | Yes        | Signs page descriptors and visitor cookies. At least 32 characters.                                                                                                |
| `ANALYTICS_PREVIOUS_SECRET`     | No         | The secret before a planned rotation. See [Rotate the Secret](#rotate-the-secret).                                                                                 |
| `ANALYTICS_ADMIN_PASSWORD_HASH` | Standalone | Dashboard password hash from `npx analytics-credentials`.                                                                                                          |
| `ANALYTICS_ENABLED`             | No         | Set to `false` to stop collection without a code change.                                                                                                           |
| `ANALYTICS_TIME_ZONE`           | No         | IANA zone for calendar days, such as `Europe/Warsaw`. Defaults to `UTC`. `analytics-prune --apply` requires it or `--time-zone`.                                   |
| `ANALYTICS_RETENTION_DAYS`      | No         | Days of history kept by cleanup. Defaults to 365. `analytics-prune --apply` requires it or `--retention-days`.                                                     |
| `ANALYTICS_CONSENT_DAYS`        | No         | Lifetime of a consent and its cookie, up to 400. Defaults to 365.                                                                                                  |
| `ANALYTICS_STORAGE_BUDGET_MB`   | No         | Soft storage budget. Defaults to 250.                                                                                                                              |

Options passed to `createAnalytics` take precedence over the variables. The `analytics-prune` command reads only the variables and its own flags, so keep retention and time zone in the environment or prune through the site's instance as described in [Delete Old History](../operations/retention-and-costs.md#delete-old-history).

### Rotate the Secret

New page descriptors and visitor cookies are always signed with the current `BETTER_AUTH_SECRET`. The previous secret is only ever used to verify.

- **Planned rotation.** Set `ANALYTICS_PREVIOUS_SECRET`, or `previousSecret`, to the old value together with the new secret. Cached pages signed with the old secret keep counting, and visitors whose cookie was issued with it keep their identifier, so they are not asked again. Remove it once cached pages have been rebuilt and you accept that visitors with older cookies are asked again.
- **Compromised secret.** Replace the secret and leave `ANALYTICS_PREVIOUS_SECRET` unset. Anyone holding the old value could forge page descriptors and visitor cookies. Every visitor is asked again, and pages cached with the old secret stop counting until they are rebuilt.

In shared installs the same secret also signs CMS or CRM sessions, so a rotation signs editors out there too.

## Choose Who Signs In

| Setup                | Credentials                                    | Run on deployment                     | Sign-in route                         |
| -------------------- | ---------------------------------------------- | ------------------------------------- | ------------------------------------- |
| Standalone dashboard | Generate once with `npx analytics-credentials` | `npx analytics-migrate`               | `/api/analytics/auth/[...path]` below |
| Existing CMS or CRM  | Keep that product's credentials and secret     | `npx analytics-migrate --shared-auth` | Keep only the existing auth route     |

For a shared login, follow [Share Sign-In and Connections](shared-access.md) and skip the standalone module below.

Create `src/lib/analytics.ts`.

```ts
import { createAnalytics } from "@7ovr/analytics";

export const analytics = createAnalytics({ timeZone: "Europe/Warsaw" });
```

## Mount the Routes

| Route                                           | Methods          | Export                                   |
| ----------------------------------------------- | ---------------- | ---------------------------------------- |
| `src/app/api/analytics/view/route.ts`           | `POST`           | `analytics.viewHandler`                  |
| `src/app/api/analytics/consent/route.ts`        | `POST`, `DELETE` | `analytics.consentHandler`               |
| `src/app/api/analytics/stats/route.ts`          | `GET`            | `analytics.adminHandler`                 |
| `src/app/api/analytics/auth/[...path]/route.ts` | `GET`, `POST`    | `analytics.authHandler`, standalone only |

```ts
import { analytics } from "@/lib/analytics";

export const POST = analytics.consentHandler;
export const DELETE = analytics.consentHandler;
```

The view handler checks the method, origin, `Sec-Fetch-Site`, content type, consent cookie, 1 KB body limit, request schema and signed page before querying PostgreSQL. Rejected, prefetched, bot and disabled views skip the database. Granting and declining without an identifier skip PostgreSQL. Withdrawing with a valid identifier erases linked views in a bounded transaction. Decline can send `DELETE` to clear a cookie even if the stored preference is missing.

Successful collection returns `204`, overload can return `429`, and database failures can return `503`. The client never retries a view. When collection is off, the storage budget is full or the database fails, the response tells the browser to pause. Each server instance admits four concurrent database operations by default, including at most two reports. Keep the signing secret and origin configured for withdrawal, even when counting is disabled. Timeouts and storage checks are described in [Retention and Costs](../operations/retention-and-costs.md#database-failures-and-incomplete-days).

If a proxy or middleware matcher runs on every path, exclude `api/` as the CMS matcher already does.

## Mark Approved Pages

`analytics.page(pathname)` returns a small signed descriptor for one canonical pathname. Render it with `PageView`. Without a descriptor nothing is counted, so a forged request for an unknown path is rejected without a lookup.

For CMS pages, call it after `cms.resolve` so only published routes are counted. Use this in the CMS catch-all and remove the starter `src/app/page.tsx` if it also handles `/`. Keep the CMS metadata function on the same published reader. The example uses Next.js 16.5 with Cache Components. Without Cache Components, omit the `instant` export, `"use cache"`, and the `cacheLife` import and call.

```tsx
import { PageView } from "@7ovr/analytics/react";
import { analytics } from "@/lib/analytics";
import { cacheLife } from "next/cache";
import { cms } from "@/lib/cms";

type Props = PageProps<"/[[...cmsPath]]">;

export const instant = false;
export const generateStaticParams = cms.optionalCatchAllParams;

async function published(params: Awaited<Props["params"]>) {
  "use cache";
  cacheLife("max");
  return cms.resolve(params);
}

export default async function Page({ params }: Props) {
  const page = await published(await params);
  return (
    <>
      <h1>{String(page.content.title ?? "")}</h1>
      <PageView page={analytics.page(page.pathname)} />
    </>
  );
}
```

For fixed routes, pass the literal path, such as `analytics.page("/contact")`. The descriptor rejects input containing a query string or fragment, removes a trailing slash and limits paths to 512 bytes. Percent-encoded letters, digits and dots are decoded first, so `/%61dmin` is treated as `/admin`. Encoded slashes, backslashes and control characters are rejected. It returns `null` for `/admin`, `/api`, `/cms-preview` and `/_next`, for invalid paths, when `ANALYTICS_ENABLED=false` or when the secret is missing. A `null` descriptor renders nothing and never blocks the page. Never call it for draft previews. Pass `excludedPaths`, such as `["/private"]`, to exclude more prefixes. The defaults always stay excluded.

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

`PageView` counts the first displayed page and each navigation to a different visible page, including `next/link` transitions and back and forward. A background tab waits until it becomes visible, then checks consent again and counts only the page still displayed. If the visitor accepts in another tab, a background tab counts its current page once when it is shown, and a decline or expiry in the meantime cancels that view. Switching tabs alone does not count another view. If the tab first becomes visible after midnight, the view belongs to the new day in the site's time zone. An open page also notices an expired decision when the tab is shown or the visitor navigates, and shows the panel again.

Leaving a page and returning to it counts again, also through a page without `PageView`. Re-renders, Strict Mode effects, query or fragment changes, prefetches and prerendered pages that are never shown do not add views. A page restored from the back-forward cache counts again. When `PageView` unmounts or receives `null`, the page is forgotten, so accepting the panel later on another page never counts it. Keep `AnalyticsProvider` in a layout that stays mounted across navigations. See [Consent Panel](../consent/consent-panel.md) for the options.

## Mount the Dashboard

Create `src/app/admin/analytics/page.tsx`.

```tsx
"use client";

import { Admin } from "@7ovr/analytics/admin";
import "@7ovr/analytics/admin.css";

export default function AnalyticsPage() {
  return <Admin basePath="/admin" />;
}
```

For standalone sign-in, add the auth route.

```ts
import { analytics } from "@/lib/analytics";

export const GET = analytics.authHandler;
export const POST = analytics.authHandler;
```

The dashboard opens on the last 30 days, including today, in the configured time zone. Choose today, yesterday, 7, 90 or 365 days, or a custom inclusive range. Ranges never reach past today or before the oldest kept day, and a longer preset starts at that day with a note. The badges below the title show the actual range and time zone.

Traffic shows unique visitors and page views for the whole range. Select **Table** to see five days at a time, newest first. Sort by date, unique visitors or page views without reloading the report. Each visitor counts once per selected range, even if they visited on several days. A dashed line marks each day with a known collection gap. Hover over the chart or focus it and use the arrow keys to read the date, recorded counts and cause. The daily table includes the same warning. A zero on a marked day can mean visits went unrecorded. [How gaps are recorded](../operations/retention-and-costs.md#database-failures-and-incomplete-days)

For a range with no views or known gaps, the dashboard shows a short message. When collection is turned off, the dashboard still shows earlier traffic. A failed request offers a retry or refresh.

Pages lists 25 paths at a time, sorted by page views. Select a path badge to open the page in a new tab. Up to 500 pages are sorted and paged in the browser. Larger lists are sorted and paged by PostgreSQL in the same order. The dashboard loads data on open, on filter changes and on Refresh. It never polls. Back and forward restore earlier filters and cancel a report that is still loading. Every report request is authorized and answered with `Cache-Control: private, no-store`.

Pass `brand` for your logo, `defaultLanguage="pl"` for Polish and `navigation` for links to other products. Standalone dashboards save language and theme under `7ovr-analytics-language` and `7ovr-analytics-theme`. For a combined workspace, [Share Admin Preferences](shared-access.md#share-admin-preferences).

If the dashboard returns `503` during setup, check the server warnings for missing settings or invalid credentials. Analytics sends these warnings through `onWarning` when configured. The browser receives a generic error. Also verify the database connection and migration history.

### Compare Traffic

The dashboard compares consecutive periods of the same length using calendar days in the site time zone. For 8–14 March, the previous period is 1–7 March. Each browser counts once in each period it visited. The comparison covers total unique visitors and page views. The daily chart, table and page ranking still describe the selected range.

- For completed periods, the dashboard shows the absolute change and the percentage change. If the previous count was zero, only the absolute change is shown for that metric.
- A **Today in progress** label marks a range that includes today. To compare full days, open its info button and choose **Show up to yesterday**. This moves the selected dates back one day when the full range fits in retained history. Analytics stores daily counts, so it cannot compare part of today with the same hours yesterday.
- A known gap in either period hides both changes. The dashboard lists affected dates by cause and keeps the recorded totals visible. Gap markers are best effort. For example, turning collection off does not create historical gap markers.
- Both ranges must fit in retention. With the default 365 days, a 365-day report has no previous year to compare. Analytics also requires at least one retained visit on or before the first day of the previous period. This conservative check can hide comparisons on quiet sites. The first visit cannot establish when collection began.

The stats response adds an optional `comparison` field. Older servers may omit it. Status `available` includes the previous `from`, `to`, `totals` and `gaps`. Status `insufficient_history` includes the previous dates only. Status `retention` means a full comparison would reach beyond the retention window. Custom dashboards should check both gap lists and whether the range ends today before presenting changes.

## Verify the Setup

1. Open a public page in a private window. The panel appears and the network panel shows no request to `/api/analytics/view`.
2. Choose Allow. One `view` request returns `204`, and the browser has an HttpOnly cookie named `__Host-7ovr-analytics` on HTTPS or `7ovr-analytics` on localhost.
3. Reload twice, visit another approved page and go back. Each load or navigation sends one request.
4. Open `/admin/analytics` and sign in. Today shows one unique visitor and the page views you made.
5. Reopen the panel from your settings link and choose Decline. A successful `DELETE` clears the cookie and erases linked visits. Refresh the dashboard and verify that the counts dropped. Later navigations send nothing.

[Share Sign-In and Connections](shared-access.md) / [Vercel Firewall](../operations/vercel-firewall.md) / [Retention and Costs](../operations/retention-and-costs.md)

## Page Reports

Choose **Compare pages** to include the previous period's page counts, including pages that only had visits in the earlier range. The table identifies incomplete periods. Path search is a case-insensitive substring filter on page rows only. Site totals and daily figures always cover the whole site. The search term is part of the report URL. Enter public path fragments only.

Use **Export CSV** for site totals, daily counts and up to 5,000 matching pages. The CSV includes date bounds, time zone, coverage flags and previous counts when history permits. Column names and flags follow the panel language. If retention shortens the requested period, the site and page rows say so under **Incomplete data** and show the actual retained dates. Daily rows flag only issues on that day. **Previous incomplete data** describes the preceding period separately. Requests without `language` keep the machine names, such as `incomplete` and `retention`. Narrow the path filter if there are too many pages. Download requires a valid admin session. No additional visitor information is collected.

In the admin client component, supply labels and links for routes you own. Omit links for routes that are outside the CMS. The CMS resolves the current public path after authentication. For pages whose routes are owned by the host, link directly to the entry using `/admin/pages?entry=<id>&locale=en`. If the public path changed or was unpublished, the CMS shows a notice.

```tsx
<Admin
  pageLabels={{ "/pricing": "Pricing" }}
  editPageHref={(path) =>
    path === "/pricing" ? "/admin/pages?editPath=" + encodeURIComponent(path) : undefined
  }
/>
```
