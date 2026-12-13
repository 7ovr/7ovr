# Work on the CMS

Branch from `develop` and target it with pull requests. When ready to release, open a pull request from `develop` to `master`.

Use Node.js 26 and pnpm 12.5.1 at the workspace root. Run `pnpm install --frozen-lockfile`, then `pnpm hooks:install`. Set `CMS_TEST_DATABASE_URL` to a disposable PostgreSQL database and run `pnpm test`. Tests that need PostgreSQL skip locally when the variable is missing.

## Workspace checks

Run `pnpm lint`, `pnpm format:check`, `pnpm typecheck` and `pnpm test` from the root. Use `pnpm --filter @7ovr/cms... build` to build the CMS and its dependencies. Run component tooling from `packages/ui` so it uses the package's aliases and stylesheet.

## Upgrade rehearsal

Run `npm run pack:core`, `npm run pack:ui` and `npm run pack:cms` from the root. Copy `fixtures/cms-upgrade` to a temporary directory outside the workspace. In that copy, install all three archives with `npm install --ignore-scripts /absolute/path/to/packages/cms/7ovr-cms-0.0.1.tgz /absolute/path/to/packages/core/7ovr-core-0.0.1.tgz /absolute/path/to/packages/ui/7ovr-ui-0.0.1.tgz` and run `node --test upgrade.test.mjs` with the disposable database configured.

The fixture uses pinned releases from before the workspace move. It verifies active sessions, unpublished edits, translations, media references, migration history and rollback. Keep the fixture outside the workspace so local links cannot mask missing files. CI also runs the production Next.js site against the same archives.

[Repository Conventions](../CLAUDE.md) / [Publish to npm](npm-release.md)
