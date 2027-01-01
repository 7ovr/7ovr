# Language and Theme

`AdminProvider` defaults to English and the system theme. Place it above the admin root and any controls that use `useAdminUI()`. A single provider keeps controls in the same workspace synchronized.

## Set the Language

English and Polish include default labels. To override them, supply both labels. The spinner uses `loading` and the dialog close control uses `close`. Your app supplies the rest of the translated text.

```tsx
"use client";

import type { ReactNode } from "react";
import { AdminProvider } from "@7ovr/ui/provider";
import { AdminRoot } from "@7ovr/ui/shell";

export function PolishAdmin({ children }: { children: ReactNode }) {
  return (
    <AdminProvider lang="pl" labels={{ close: "Zamknij", loading: "Wczytywanie" }}>
      <AdminRoot>{children}</AdminRoot>
    </AdminProvider>
  );
}
```

Built-in dialogs inherit the provider settings. For a custom portal, spread the result of `usePortalProps()` onto its outer container to carry the language, theme and portal class outside the admin root.

To follow an existing product’s settings, call `useAdminPreferences("cms", "en")`, `useAdminPreferences("crm", "en")` or `useAdminPreferences("analytics", "en")` from `@7ovr/ui/provider`. Pass `language` and `themeKey` to the provider as `lang` and `storageKey`. Use `changeLanguage` in your language picker.

## Share Settings Across Admin Pages

When the CMS, CRM and Analytics share an admin layout, wrap its children once and import one product's `admin.css` there. Install the same version of `@7ovr/ui` as the products and check for a single copy with `npm ls @7ovr/ui`.

```tsx
import type { ReactNode } from "react";
import { AdminPreferences } from "@7ovr/ui/provider";
import "@7ovr/cms/admin.css";

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AdminPreferences namespace="cms" defaultLanguage="pl" documentLanguage fallback="Studio">
      {children}
    </AdminPreferences>
  );
}
```

The CMS, inbox and reports now use `7ovr-cms-language` and `7ovr-cms-theme` before the first session request completes. Saved choices take precedence over the shared default. The other products' stored values stay untouched. Changes reach other open tabs on the same origin. If storage is blocked, the current panel still accepts changes.

Choose `namespace="crm"` for a workspace centered on the CRM. This sets only the preference keys. Configure authentication separately. Standalone installations can omit the wrapper.

Use a neutral `fallback` such as a logo to avoid flashing the default language before the browser reads a saved choice. Omit it to render the default language on the server. Set `documentLanguage` only when the admin owns the whole page. It keeps the document's language in sync with the active panel.

The saved theme applies before the first paint through a small inline script, so a dark panel stays dark on reload. This requires the `admin.css` import in the shared layout. With the import only on the product pages, the panel can flash white before their styles load. Without the CMS, import `@7ovr/crm/admin.css` or `@7ovr/analytics/admin.css` instead. If your Content Security Policy requires a nonce for scripts, pass it as `nonce`.

## Switch Panels Without a Reload

By default, a sidebar link to another product loads a new document. Pass your framework's router to keep the sidebar and top bar in place while the next panel loads. The router needs a `push(href)` method. An optional `prefetch(href)` prepares the other panels in advance.

In Next.js, create a client component such as `src/app/admin/preferences.tsx` and wrap the children of the shared admin layout with it. Keep the `admin.css` import in the layout.

```tsx
"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AdminPreferences } from "@7ovr/ui/provider";

export function Preferences({ children }: { children: ReactNode }) {
  return (
    <AdminPreferences
      namespace="cms"
      defaultLanguage="pl"
      documentLanguage
      fallback="Studio"
      router={useRouter()}
    >
      {children}
    </AdminPreferences>
  );
}
```

Each product keeps its own route, so direct links, reload, Back and Forward work as before. A panel still confirms the session before it shows any content. Leaving the CMS with unsaved edits asks for confirmation, including with Back. Under a Content Security Policy that restricts scripts, set `nonce` so that Back is covered on every site. Keep previews and other pages with their own layout outside the shared layout.

## Save a Theme

The provider saves the selection in local storage under `7ovr-theme`. Set `storageKey` to reuse an existing preference or keep separate settings for different workspaces. The supported values are `system`, `light` and `dark`.

```tsx
"use client";

import { Button } from "@7ovr/ui/button";
import { useAdminUI } from "@7ovr/ui/provider";

export function SystemThemeButton() {
  const { theme, changeTheme } = useAdminUI();
  return (
    <Button type="button" disabled={theme === "system"} onClick={() => changeTheme("system")}>
      Use system theme
    </Button>
  );
}
```

The provider starts with the system theme and reads the saved preference after mounting. The current page can still change its theme if local storage is unavailable.
