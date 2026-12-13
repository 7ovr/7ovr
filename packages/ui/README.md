# Shared UI

Use the shared React 19 controls, layout and theme to build a 7Ovr admin interface. The package works independently of Next.js, authentication and storage. Existing CMS sites keep their CMS admin and stylesheet imports.

## Standalone use

```sh
npm install @7ovr/ui react react-dom
```

Import the stylesheet once at the admin entry point. Import controls through their individual modules.

```tsx
import "@7ovr/ui/styles.css";
import { Button } from "@7ovr/ui/button";
import { AdminProvider } from "@7ovr/ui/provider";
import { AdminRoot } from "@7ovr/ui/shell";

export function Inbox() {
  return (
    <AdminProvider>
      <AdminRoot>
        <Button type="button">Open inbox</Button>
      </AdminRoot>
    </AdminProvider>
  );
}
```

Use `WorkspaceRoot` and `WorkspaceSidebar` from `@7ovr/ui/shell` for a full-height workspace. The host supplies navigation, content and actions. Use one provider for products that share an admin shell.

## Preferences

`AdminProvider` defaults to English and the system theme. For Polish controls, supply `lang="pl"` and `labels={{ close: "Zamknij", loading: "Wczytywanie" }}`. Portals inherit the language and theme. In a client component, `useAdminUI()` exposes `theme` and `changeTheme` for `system`, `light` and `dark`. The provider stores the selection under `7ovr-theme` by default. Set `storageKey` to preserve an existing preference.

## Development

Run `pnpm --filter @7ovr/ui test` from the workspace root. The CMS compiles these styles together with its own editing rules, so its users only import `@7ovr/cms/admin.css`.
