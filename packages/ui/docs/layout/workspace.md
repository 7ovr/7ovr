# Workspace Layout

Use `AdminRoot` for a single page such as a sign-in screen. For an admin area with persistent navigation, use `WorkspaceRoot` with `WorkspaceSidebar` and a content section. Both roots render a `main` element, so choose one per page.

## Add Navigation

Place the provider above the workspace. The sidebar sits beside the content on desktop and above it on smaller screens. The following example assumes the app serves `/admin`, `/admin/inbox` and `/logo.svg`.

```tsx
"use client";

import type { ReactNode } from "react";
import "@7ovr/ui/styles.css";
import { Brand } from "@7ovr/ui/brand";
import { AdminProvider } from "@7ovr/ui/provider";
import { WorkspaceRoot, WorkspaceSidebar } from "@7ovr/ui/shell";

export function Workspace({ children }: { children: ReactNode }) {
  return (
    <AdminProvider>
      <WorkspaceRoot>
        <WorkspaceSidebar>
          <Brand brand={{ name: "Example", logoSrc: "/logo.svg" }} />
          <nav aria-label="Admin">
            <a href="/admin">Content</a>
            <a href="/admin/inbox">Inbox</a>
          </nav>
        </WorkspaceSidebar>
        <section aria-label="Workspace" style={{ overflow: "auto" }}>
          {children}
        </section>
      </WorkspaceRoot>
    </AdminProvider>
  );
}
```

The brand name supplies the logo's alternative text. Use an anchor for a destination and a button for an action. Pass your active page as `children` so switching views can keep the same provider.

## Include Styles

Import `@7ovr/ui/styles.css` once for a standalone workspace. Let the bundler resolve its local Geist fonts. When extending a built-in admin, keep the product's own CSS import, either `@7ovr/cms/admin.css` or `@7ovr/crm/admin.css`.

[Forms and Feedback](../controls/forms-and-feedback.md) / [Language and Theme](../preferences/language-and-theme.md)
