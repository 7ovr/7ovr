# Consent Panel

Use a working, localized policy URL on your site. The example uses `/privacy` in Polish and `/privacy/en` in English. Replace its example wording with the site's actual practices. When supplying custom buttons, keep both choices equally prominent, keyboard accessible and at least 44 CSS pixels tall. Test the policy link and consent withdrawal in each language.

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

| Prop          | Values                                                                                                                      | Default                                                              |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `position`    | `bottom-right`, `bottom-left`, `top-right`, `top-left`, `bottom-center`                                                     | `bottom-right`                                                       |
| `components`  | Custom React elements for the panel's parts                                                                                 | Built-in elements                                                    |
| `theme`       | `auto` follows the system, `light`, `dark`, or `inherit` for site-controlled colors                                         | `auto`                                                               |
| `language`    | `en`, `pl`                                                                                                                  | `en`                                                                 |
| `copy`        | Any of `title`, `description`, `accept`, `reject`, `active`, `policy`, `close`, `error`                                     | Built-in copy                                                        |
| `titleIcon`   | Custom heading icon, or `null` to omit the icon                                                                             | Cookie                                                               |
| `policyUrl`   | Link placed at `{policy}` in the description or appended when the marker is absent                                          | None                                                                 |
| `className`   | Extra class on the panel                                                                                                    | None                                                                 |
| `style`       | React styles and `--ovr-consent-*` properties                                                                               | None                                                                 |
| `closeIcon`   | Custom close icon                                                                                                           | Cross                                                                |
| `variants`    | Individual variants for `accept`, `reject`, `close`, and `policy`                                                           | Both choices use `secondary`, Close uses `ghost`, policy uses `link` |
| `classNames`  | Classes for `header`, `title`, `description`, `policy`, `actions`, `button`, `accept`, `reject`, `active`, `close`, `error` | None                                                                 |
| `styles`      | React styles and custom properties for the same parts as `classNames`                                                       | None                                                                 |
| `dismissible` | Allow closing the initial prompt without making a choice.                                                                   | `false`                                                              |

Use `copy={{ description: "With your consent, we use a cookie to count visits. See our {policy}.", policy: "Privacy Policy" }}` to include the link in a sentence. If there is no URL, the policy label appears as plain text. When settings reopen the saved choice shows an Active badge. Set `copy.active` to an empty string to hide the badge.

Allow and Decline have the same default size and style. The panel is a labelled region that does not trap focus. It keeps 44px touch targets, follows safe-area insets, spans the width on narrow screens, supports forced colors and is hidden when printing.

The panel stays fixed to the viewport in the same position on first visit and when reopened. If it covers footer controls, use `dismissible` with `ConsentSettings`. Visitors can then close the prompt without making a choice and use the cookie button to reopen it. Closing the prompt saves no decision and never grants consent. Check the first screen and footer on short phones and desktop. If the panel covers a primary action, try a different `position` or reserve space in the page layout. Check that visitors can reach both choices and see keyboard focus.

Restyle it with CSS variables on `.ovr-consent`, such as `--ovr-consent-background`, `--ovr-consent-foreground`, `--ovr-consent-border`, `--ovr-consent-button`, `--ovr-consent-focus`, `--ovr-consent-radius` and `--ovr-consent-font`. You can also skip the stylesheet and style the `ovr-consent-*` classes yourself.

## Use Your Own Components

Pass React elements to `ConsentSettings.render` and `ConsentPanel.components`. Each replaces its built-in element. For example, a site with shadcn can reuse its own button and badge variants. Analytics has no dependency on shadcn.

```tsx
"use client";
import { ConsentPanel, ConsentSettings } from "@7ovr/analytics/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function AnalyticsSettings() {
  return (
    <>
      <ConsentSettings render={<Button variant="secondary" size="icon" />} />
      <ConsentPanel
        dismissible
        components={{
          accept: <Button />,
          reject: <Button variant="secondary" />,
          close: <Button variant="ghost" size="icon" />,
          policy: <Link href="/privacy" prefetch={false} />,
          badge: <Badge variant="outline" />,
        }}
      />
    </>
  );
}
```

You can replace `card`, `header`, `title`, `description`, `policy`, `error`, `actions`, `accept`, `reject`, `close` and `badge` individually. The fixed, labelled region stays in place around the card. A custom card supplies its own surface and internal layout. Use a heading for the title and a link for the policy. A supplied `policyUrl` takes precedence over the link's own URL.

Each component must pass its props and children through to the underlying element. Buttons must render one native button. Analytics supplies localized content, the saved-choice badge, ARIA state and consent handlers. A custom click handler runs first and can cancel the action with `event.preventDefault()`. A disabled button stays disabled. On the settings button, pass custom children to replace the cookie icon.

Custom elements keep their own variants and styling. Analytics only adds the classes and styles you explicitly request for them. The `variants` prop styles built-in controls. Check the focus indicator, touch target size and color contrast in both themes.

## Let Visitors Change Their Choice

Place `ConsentSettings` anywhere inside the same provider as the panel. It renders a round cookie button with an accessible label in English or Polish. Opening settings moves focus to the panel and marks the current choice with `aria-pressed`. Escape or Close leaves the choice unchanged. Closing before a choice dismisses the prompt for this mount without enabling tracking.

```tsx
import { ConsentPanel, ConsentSettings } from "@7ovr/analytics/react";

export function AnalyticsSettings() {
  return (
    <>
      <ConsentSettings variant="outline" className="cookie" />
      <ConsentPanel
        dismissible
        policyUrl="/privacy"
        variants={{ accept: "secondary", reject: "secondary", close: "ghost", policy: "link" }}
        classNames={{ button: "pill", title: "heading", active: "badge" }}
        styles={{ close: { borderRadius: "50%" }, policy: { textUnderlineOffset: "3px" } }}
      />
    </>
  );
}
```

Each control accepts `default`, `secondary`, `outline`, `ghost` or `link`. The settings button defaults to `secondary`. Pass children to replace its icon. Both components accept `className` and `style`. The settings button also exposes `--ovr-consent-settings-size`, `--ovr-consent-settings-radius`, `--ovr-consent-settings-background`, `--ovr-consent-settings-hover` and `--ovr-consent-settings-color`. The `button` styles apply to both choices before the individual `accept` and `reject` styles. Keep both choices easy to find.

If the site has a theme switch, use `theme="inherit"` and set the panel's background, foreground, muted, border and button variables from your site palette. The system preference will no longer override those colors. Set `--ovr-consent-shadow: none` for a flat card. For the `default` variant, set `--ovr-consent-primary`, `--ovr-consent-primary-text` and `--ovr-consent-primary-hover` on either component.

| Action      | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Allow       | `POST /api/analytics/consent` issues a signed grant. A still-valid browser identifier keeps its original expiry. The page currently shown is counted once. Pages left before the choice are not. If consent is already valid, Allow only closes the panel. If an earlier withdrawal has not reached the server yet, Allow sends it first and fails with the error message if it still cannot. While collection is off, Allow fails without saving approval or replacing the cookie. |
| Decline     | The browser remembers the rejection. If the previous choice is unknown or was Allow, a single `DELETE` clears any remaining HttpOnly identifier. Without a valid identifier this skips PostgreSQL. With a signed identifier it erases linked views.                                                                                                                                                                                                                                 |
| Withdraw    | Counting stops immediately. The client saves pending erasure before sending `DELETE /api/analytics/consent`. If offline, it retries when connectivity returns or the next page loads.                                                                                                                                                                                                                                                                                               |
| Allow again | A fresh identifier is issued, so the new consent cannot be linked to the old one.                                                                                                                                                                                                                                                                                                                                                                                                   |
| Expiry      | The server rejects the cookie after `consentDays`. The panel asks again when the stored decision expires or the server reports a missing cookie.                                                                                                                                                                                                                                                                                                                                    |

The browser stores the decision, approval version, expiry, a local change timestamp and a pending cleanup flag in `localStorage` under `7ovr-analytics-consent`. Declines are remembered for 365 days. Pass `rejectionDays` to the provider to change that. Changes sync to other tabs through the `storage` event.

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
