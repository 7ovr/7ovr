# 7Ovr

Developer-configured packages for Next.js sites you build and hand over to clients.

## CMS

Define content models in TypeScript and give clients an admin interface to edit, translate, preview and publish their content. Install the CMS directly in your Next.js project.

```sh
npm i @7ovr/cms
```

[Quick Start](packages/cms/README.md) / [Documentation](packages/cms/docs/README.md) / [Next.js Integration](packages/cms/docs/routing/next-integration.md)

## Core

[Core](packages/core/README.md) provides single-admin authentication, request guards, PostgreSQL pools and migrations. Products can share a sign-in or keep separate sessions on the same database.

## Shared UI

[Shared UI](packages/ui/README.md) supplies the admin controls, theme, layout and fonts. CMS sites get these through their existing CMS imports.

## Contributing

This repository uses a private pnpm workspace. Each package owns its source, build, documentation and npm manifest. The fixtures install packed releases outside the workspace to exercise the same imports as client sites.

[Contributor Setup](maintainers/README.md) / [Repository Conventions](CLAUDE.md) / [Releases](maintainers/npm-release.md)
