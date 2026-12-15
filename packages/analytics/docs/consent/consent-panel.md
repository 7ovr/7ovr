# Consent Panel

The panel asks for permission before any visit is counted. It renders nothing on the server and appears after hydration only when the visitor has not decided, the decision has expired or the visitor reopens it. Public pages never wait for it.

## Show the Panel

Render `ConsentPanel` inside `AnalyticsProvider` and import `@7ovr/analytics/consent.css` once.

```tsx
<ConsentPanel
  position="bottom-left"
  theme="auto"
  language="pl"
  policyUrl="/polityka-prywatnosci"
  copy={{ title: "Statystyki strony" }}
/>
```

| Prop        | Values                                                                        | Default        |
| ----------- | ----------------------------------------------------------------------------- | -------------- |
| `position`  | `bottom-right`, `bottom-left`, `top-right`, `top-left`, `bottom-center`       | `bottom-right` |
| `theme`     | `auto` follows the visitor's color scheme, `light`, `dark`                    | `auto`         |
| `language`  | `en`, `pl`                                                                    | `en`           |
| `copy`      | Any of `title`, `description`, `accept`, `reject`, `policy`, `close`, `error` | Built-in copy  |
| `policyUrl` | Link appended to the description                                              | None           |
| `className` | Extra class on the panel                                                      | None           |

Allow and Decline have the same size, style and position weight. The panel is a labelled region that does not trap focus. It keeps 44px touch targets, follows safe-area insets, spans the width on narrow screens, supports forced colors and is hidden when printing.

Before launch, leave the panel open and try the footer links and theme or language controls on desktop and a phone. Choose the opposite corner if a control is covered. On narrow screens, leave enough room to scroll the last controls above the panel. Check that visitors can reopen settings after both choices.

Restyle it with CSS variables on `.ovr-consent`, such as `--ovr-consent-background`, `--ovr-consent-foreground`, `--ovr-consent-border`, `--ovr-consent-button`, `--ovr-consent-focus`, `--ovr-consent-radius` and `--ovr-consent-font`. You can also skip the stylesheet and style the `ovr-consent-*` classes yourself.

## Let Visitors Change Their Choice

Add a persistent link, usually in the footer. Reopening moves focus to the panel and marks the current choice with `aria-pressed`. Escape or Close keeps the current choice.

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

| Action      | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allow       | `POST /api/analytics/consent` issues a new random identifier with a fixed lifetime. The page currently shown is counted once. Pages left before the choice are not. If consent is already valid, Allow only closes the panel. If an earlier withdrawal has not reached the server yet, Allow sends it first and fails with the error message if it still cannot. While collection is off, Allow stores the choice and the server deletes any earlier cookie without issuing a new one. |
| Decline     | The browser remembers the rejection. If the previous choice is unknown or was Allow, a single `DELETE` clears any remaining HttpOnly identifier. This request never touches PostgreSQL.                                                                                                                                                                                                                                                                                                |
| Withdraw    | Counting stops immediately. The client saves pending cookie cleanup before sending `DELETE /api/analytics/consent`. If offline, it retries when connectivity returns or the next page loads.                                                                                                                                                                                                                                                                                           |
| Allow again | A fresh identifier is issued, so the new consent cannot be linked to the old one.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Expiry      | The server rejects the cookie after `consentDays`. The panel asks again when the stored decision expires or the server reports a missing cookie.                                                                                                                                                                                                                                                                                                                                       |

The browser stores the decision, its expiry, a local change timestamp and a pending cleanup flag in `localStorage` under `7ovr-analytics-consent`. Declines are remembered for 365 days. Pass `rejectionDays` to the provider to change that. Changes sync to other tabs through the `storage` event.

The client fails closed:

- If `localStorage` is blocked, nothing is counted and Allow shows the error message without a request. If consent cannot be saved, the cookie issued for it is deleted again. If saving a decline fails, the client tries to remove the old grant, keeps the denial in memory and uses `sessionStorage` as a backup for reloads in the same tab. If both stores are blocked, it can only remember the denial on the open page. It still attempts cookie deletion.
- Consent requests run one at a time across tabs with the Web Locks API where the browser supports it. Otherwise tabs coordinate through a temporary storage entry that expires after 30 seconds. A busy grant may ask the visitor to try again. This fallback is best effort when storage is unavailable or tabs are suspended. An Allow answer that arrives after a newer decline, in the same or another tab, is discarded and its cookie deleted. That deletion is saved as a pending cleanup first, so a failed request is retried when the browser is online or the next page loads. A pending withdrawal finishes before a later Allow is sent, and a cleanup that finds a newer Allow stored does nothing, so it cannot delete the new cookie.
- All analytics requests omit the referrer and refuse redirects.
- When the server signals a pause, the browser stops sending views for the time it names, up to an hour, using `sessionStorage`. The pause is read again before every view, so it also applies to a page tracked before `start()` runs. React runs the `PageView` effect before the provider's.

## Use the Headless Client

`@7ovr/analytics/client` has no React or server dependency. Use it with another framework or your own consent manager.

```ts
import { createAnalyticsClient } from "@7ovr/analytics/client";

const analytics = createAnalyticsClient({ endpoint: "/api/analytics" });
const stop = analytics.start();
analytics.subscribe(() => renderBanner(analytics.getSnapshot()));
const leave = analytics.track(pageDescriptorFromServer);
```

Call `leave()` when the page is replaced. Call `stop()` when the app unmounts.

`grant()` and `deny()` change the decision. `reopen()` and `close()` control the `open` flag in the snapshot. `track(page)` counts a signed descriptor once per navigation and returns a function to call when the page is no longer shown. Call `start()` once to restore the decision, sync tabs, recheck consent when the tab is shown, finish pending withdrawals and count pages restored from the back-forward cache. The client and React entry points together stay under 5 KB gzip, excluding React.

In React, `AnalyticsProvider` accepts the same `endpoint`, `storageKey` and `rejectionDays` options or a ready `client`. `useAnalyticsConsent()` returns the snapshot with `grant`, `deny`, `reopen` and `close`.

[Next.js Integration](../setup/next-integration.md) / [What Is Counted](../privacy/what-is-counted.md)
