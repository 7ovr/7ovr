# 7Ovr

Build a Next.js site, then give your client a place to publish content, read form submissions, or do both. You own the routes, layouts and TypeScript definitions. Your client works in the admin interface.

| Your client needs to                            | Start with    | Set up                                                      |
| ----------------------------------------------- | ------------- | ----------------------------------------------------------- |
| Edit and publish pages or posts                 | `@7ovr/cms`   | [CMS Quick Start](packages/cms/README.md#quick-start)       |
| Read messages and collect newsletter consent    | `@7ovr/crm`   | [CRM Quick Start](packages/crm/README.md#quick-start)       |
| Switch between content and inbox with one login | Both packages | [Share CMS Access](packages/crm/README.md#share-cms-access) |

Each product works independently. A combined site can share one PostgreSQL database and one admin session. Each product owns its tables and migrations.

## CMS

Define content models in TypeScript and give clients an admin interface to edit, translate, preview and publish their content. Install the CMS directly in your Next.js project.

```sh
npm i @7ovr/cms
```

[Quick Start](packages/cms/README.md) / [Documentation](packages/cms/docs/README.md) / [Next.js Integration](packages/cms/docs/routing/next-integration.md)

## CRM

Post a contact form to a route on your site. The client can read, archive and delete submissions in `/admin/inbox` without an email provider. Newsletter forms record consent. Sending campaigns is outside the package.

[CRM Setup Guide](packages/crm/README.md) / [Example Contact Page](fixtures/next-site/app/contact/page.jsx) / [Shared Server Setup](fixtures/next-site/editor.js)

## Core

[Core](packages/core/README.md) provides single-admin authentication, request guards, PostgreSQL pools and migrations. Products can share a sign-in or keep separate sessions on the same database.

## Shared UI

[Shared UI](packages/ui/README.md) supplies the admin controls, theme, layout and fonts. CMS sites get these through their existing CMS imports.

## Contributing

This repository uses a private pnpm workspace. Each package owns its source, build, documentation and npm manifest. The fixtures install packed releases outside the workspace to exercise the same imports as client sites.

[Contributor Setup](maintainers/README.md) / [Repository Conventions](CLAUDE.md) / [Releases](maintainers/npm-release.md)
