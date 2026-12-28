# Workspace Layout

Use `AdminRoot` for a single page such as a sign-in screen. For an admin area with persistent navigation, use `WorkspaceRoot` with a `sidebar` and a content section. Both roots render a `main` element, so choose one per page.

## Add Navigation

Place the provider above the workspace. Pass navigation to `sidebar` and render `WorkspaceHeader` inside the content section. Below 48rem the header opens the same navigation in a sheet. On desktop it sits beside the content. The following example assumes the app serves `/admin`, `/admin/inbox` and `/logo.svg`.

```tsx
"use client";

import type { ReactNode } from "react";
import "@7ovr/ui/styles.css";
import { WorkspaceBrand, WorkspaceHeader, WorkspacePane } from "@7ovr/ui/workspace";
import { AdminProvider } from "@7ovr/ui/provider";
import { WorkspaceRoot } from "@7ovr/ui/shell";

export function Workspace({ children }: { children: ReactNode }) {
  return (
    <AdminProvider>
      <WorkspaceRoot
        sidebar={
          <>
            <WorkspaceBrand brand={{ name: "Example", logoSrc: "/logo.svg" }} />
            <nav aria-label="Admin">
              <a href="/admin">Content</a>
              <a href="/admin/inbox">Inbox</a>
            </nav>
          </>
        }
      >
        <WorkspacePane aria-label="Workspace">
          <WorkspaceHeader>
            <span>Workspace</span>
          </WorkspaceHeader>
          {children}
        </WorkspacePane>
      </WorkspaceRoot>
    </AdminProvider>
  );
}
```

To link to a built-in product, call `workspacePath(basePath, section)` from `@7ovr/ui/workspace-path` with `pages`, `posts`, `inbox`, `contacts` or `analytics`. For example, `workspacePath("/admin", "analytics")` returns `/admin/analytics`. Use an anchor for a destination and a button for an action. Pass your active page as `children` to keep the provider mounted. Existing layouts with `WorkspaceSidebar` as a direct child of `WorkspaceRoot` keep their own menu row. Choose one navigation pattern per workspace.

## Build a List

Use `TableToolbar` from `@7ovr/ui/table-toolbar` for the title, search, optional filters, actions and mobile sort control. Use `SortableTableHead` from `@7ovr/ui/table-sort` for desktop columns. Pass the same sort state to both controls. Place `TableFilter` from `@7ovr/ui/table-filter` inside `TableToolbarFilters` for each filter. It shows a short label beside the current value. Set `accessibleLabel` when the short label needs more context. Give each data cell a label for the phone layout.

Use `TablePagination` from `@7ovr/ui/pagination` for navigation. Pass a one-based `page` and set `canNext` from the list result. For cursor pagination, omit `total`. The last page shows the final count once `canNext` is false. For a known page count, pass that count as `total`.

## Include Styles

Import `@7ovr/ui/styles.css` once for a standalone workspace. Let the bundler resolve its local Geist fonts. When extending a built-in admin, keep the product's own CSS import, either `@7ovr/cms/admin.css` or `@7ovr/crm/admin.css`.

[Forms and Feedback](../controls/forms-and-feedback.md) / [Language and Theme](../preferences/language-and-theme.md)

## Responsive lists

Inside `WorkspacePane`, use `WorkspaceContent` to center a list. The pane forwards native section attributes and its ref, so the app controls focus and scroll position.

Use `TableToolbar` with `TableToolbarFilters` for paired filters and `TableToolbarActions` for grouped actions. On narrow screens the group moves below the title. Give its primary button `data-grow=""` to fill the available space. Pass a lone icon button directly as `actions`.

Import `ListTable`, `ListTableHeader` and `ListTableRow` from `@7ovr/ui/table`. Pass column headings as children of `ListTableHeader` and a localized `actionsLabel` for its final column. Set each cell's `mobileLabel` for the card layout. Choose a row tone of `neutral`, `info` or `warning` and include the status in text. Keep a keyboard-accessible link or button in clickable rows.

## Connect Product Sidebars

Install matching product versions and check `npm ls @7ovr/ui` for a single UI version. Two copies can leave embedded links in the default language when the rest of the admin changes language. Pass `<AnalyticsLink />` from `@7ovr/analytics/admin` to the CMS or CRM admin’s `navigation` prop. See [Share Sign-In and Connections](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html) for the links back to the editor and inbox.
