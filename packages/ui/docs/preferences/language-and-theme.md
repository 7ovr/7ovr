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
