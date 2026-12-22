<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr UI</h1>
<p align="center">React controls, layouts and themes for admin interfaces.</p>
<p align="center"><a href="https://www.npmjs.com/package/@7ovr/ui">npm</a> / <a href="#how-it-works">How It Works</a> / <a href="#requirements">Requirements</a> / <a href="#quick-start">Quick Start</a> / <a href="https://unpkg.com/@7ovr/ui/dist/docs/layout/workspace.html">Workspace Guide</a> / <a href="https://unpkg.com/@7ovr/ui/dist/docs/README.html">Documentation</a> / <a href="https://unpkg.com/@7ovr/ui/LICENSE">MIT</a></p>

## How It Works

Build a custom admin page with the same controls as the CMS, CRM and Analytics. Your app supplies the data, navigation and actions. If you already use a product's built-in admin, keep its existing component and stylesheet imports.

For a combined workspace, wrap the admin routes in [AdminPreferences](docs/preferences/language-and-theme.md#share-settings-across-admin-pages) to share language and theme from the loading screen through sign-in and navigation.

## Requirements

Use React 19, React DOM 19 and a bundler that handles CSS and fonts. Next.js is optional.

## Quick Start

```sh
npm i @7ovr/ui react@19 react-dom@19
```

Import the stylesheet once at the admin entry point. Wrap the page in `AdminProvider` to share language and theme settings.

```tsx
"use client";

import "@7ovr/ui/styles.css";
import { AdminProvider } from "@7ovr/ui/provider";
import { AdminRoot } from "@7ovr/ui/shell";
import { StatePanel } from "@7ovr/ui/state-panel";

export function Inbox() {
  return (
    <AdminProvider>
      <AdminRoot>
        <StatePanel title="No messages" description="New submissions will appear here." />
      </AdminRoot>
    </AdminProvider>
  );
}
```

Follow the [Workspace Guide](https://unpkg.com/@7ovr/ui/dist/docs/layout/workspace.html) to add navigation and a sidebar.

## License

[MIT](https://unpkg.com/@7ovr/ui/LICENSE). Made by [7Ovr](https://7ovr.com/).
