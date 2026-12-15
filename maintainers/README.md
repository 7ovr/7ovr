# Work on 7Ovr

Branch from `develop` and target it with pull requests. When ready to release, open a pull request from `develop` to `master`.

Use Node.js 26 and pnpm 12.5.1 at the workspace root. Run `pnpm install --frozen-lockfile`, then `pnpm hooks:install`. Set `CMS_TEST_DATABASE_URL` to a disposable PostgreSQL database and run `pnpm test`. Tests that need PostgreSQL skip locally when the variable is missing.

## Workspace checks

Run `pnpm lint`, `pnpm format:check`, `pnpm typecheck` and `pnpm test` from the root. Use `pnpm --filter @7ovr/cms... build` to build the CMS and its dependencies. Run component tooling from `packages/ui` so it uses the package's aliases and stylesheet.

Read the [Security and Architecture Review](security-review.md) before deploying the integrated inbox.

## Package Documentation

Keep each package README focused on the product, requirements and one quick start. Link to `docs/README.md` for the guide index and group detailed guides by task under `docs/`. Use relative Markdown links between pages in the same package and the published HTML paths for links across packages.

Each package runs the shared documentation builder during `npm pack`. The archive contains the Markdown sources and the corresponding HTML in `dist/docs`. The package README becomes `quick-start.html` and the index becomes `README.html`. The combined fixture checks documentation links against all five installed archives.

## Test a Product

Set `CMS_TEST_DATABASE_URL` for both products. Use a disposable PostgreSQL database. The test scripts rebuild the selected product and expect its shared dependencies to be built.

```sh
pnpm --filter @7ovr/core --filter @7ovr/ui build
pnpm --filter @7ovr/cms test
pnpm --filter @7ovr/crm test
```

For a release check, run `npm run pack:core`, `npm run pack:ui`, `npm run pack:cms`, `npm run pack:crm` and `npm run pack:analytics` at the root. Use the resulting absolute archive paths in clean directories outside the workspace. The [Check Workflow](../.github/workflows/check.yml) includes the exact install and verification commands.

| Setup          | Archives            | What to verify                                                                                                   |
| -------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| CMS only       | Core, UI, CMS       | CMS types, credentials, migrations, route listing and the upgrade rehearsal below                                |
| CRM only       | Core, UI, CRM       | Form types, standalone login, consent, request limits and inbox actions without CMS or Next.js                   |
| Analytics only | Core, UI, Analytics | Option types, credentials, migrations, cleanup preview, pre-database rejections and client size                  |
| Combined site  | All five            | Public form submission, consent and visit counting, shared sign-in and sign-out, mobile inbox and CMS publishing |

For the combined check, copy `fixtures/next-site` outside the workspace and run `npm install` with all five archive paths in that copy. Run `npx playwright install chromium --only-shell`, then `node --test site.test.mjs`. The test builds and starts the production app. It deliberately simulates a cache refresh failure to verify the editor's retry flow.

## Upgrade rehearsal

Run `npm run pack:core`, `npm run pack:ui` and `npm run pack:cms` from the root. Copy `fixtures/cms-upgrade` to a temporary directory outside the workspace. In that copy, install all three archives with `npm install --ignore-scripts /absolute/path/to/packages/cms/7ovr-cms-0.0.3.tgz /absolute/path/to/packages/core/7ovr-core-0.0.2.tgz /absolute/path/to/packages/ui/7ovr-ui-0.0.2.tgz` and run `node --test upgrade.test.mjs` with the disposable database configured.

The fixture uses pinned releases from before the workspace move. It verifies active sessions, unpublished edits, translations, media references, migration history and rollback. Keep the fixture outside the workspace so local links cannot mask missing files. CI also runs the production Next.js site against the same archives.

[Repository Conventions](../CLAUDE.md) / [Publish to npm](npm-release.md)
