# Publish to npm

Use Node.js 26, pnpm, npm, and an npm account with 2FA and publish access to the `7ovr` organization. Sign in with `npm login`.

## Release Shared Packages First

The CMS, CRM and Analytics pin exact versions of Core and UI. When changing a shared package, update its version and the matching dependencies in the product manifests, then run `pnpm install`. Check that the lockfile links the dependencies to `../core` and `../ui`. CI tests the five archives together. Product-only changes can reuse existing shared releases. Before reusing a version, compare its published JavaScript and declarations with the tested build. A matching version string alone cannot detect an unpublished runtime change.

Before releasing a product, pack any new dependency from the tested checkout. Inspect the compiled modules, declarations and licenses. Check the UI stylesheet and fonts. Use the actual versioned archive names in these examples.

| Package | Pack                | Publish                                                                                                 | Verify                              |
| ------- | ------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Core    | `npm run pack:core` | `npm publish ./packages/core/7ovr-core-0.0.2.tgz --access public --registry=https://registry.npmjs.org` | `npm view @7ovr/core@0.0.2 version` |
| UI      | `npm run pack:ui`   | `npm publish ./packages/ui/7ovr-ui-0.0.2.tgz --access public --registry=https://registry.npmjs.org`     | `npm view @7ovr/ui@0.0.2 version`   |

Use `--tag next` for prereleases. The CMS-only prerelease command checks both exact pins against npm before packaging. Use it when both dependencies are already published.

## Shared Admin Preferences Preview

The workspace targets Core 0.0.3, UI 0.0.3, CMS 0.0.4, CRM 0.0.3 and Analytics 0.0.2. Publish matching previews together so that all panels use one preference context.

1. Start from the tested `develop` commit. Pack the five packages and unpack each archive into its own temporary directory. Append the same `-next.<timestamp>.g<commit>` suffix to each workspace version in those copies.
2. Set the exact `@7ovr/core` and `@7ovr/ui` dependencies in all three temporary product manifests to the matching previews. Repack with `npm pack --ignore-scripts`. Verify the five archives together in a fresh consumer and rehearse each with `npm publish <archive> --access public --tag next --dry-run`.
3. Publish the tested Core and UI archives first with `--access public --tag next`. Verify both versions before publishing the three dependent archives with the same flags. Check all five `next` tags and confirm that `latest` stayed unchanged.
4. Install the matching versions in a test site. Check that `npm ls @7ovr/ui` resolves a single version. Verify loading, sign-in and navigation with both a saved preference and a fresh browser.

## Previous Stable Releases

These versions shipped together. Check the registry and package manifests before preparing a new release. Never republish an existing version.

| Step | Package           | Version | Needs on npm first                                       |
| ---- | ----------------- | ------- | -------------------------------------------------------- |
| 1    | `@7ovr/core`      | 0.0.2   | Publish the updated PostgreSQL rate limiter first.       |
| 2    | `@7ovr/ui`        | 0.0.2   | Nothing                                                  |
| 3    | `@7ovr/cms`       | 0.0.3   | Core 0.0.2 and UI 0.0.2                                  |
| 4    | `@7ovr/crm`       | 0.0.2   | Core 0.0.2 and UI 0.0.2                                  |
| 5    | `@7ovr/analytics` | 0.0.1   | Core 0.0.2 and UI 0.0.2, and CRM 0.0.2 for a CRM sign-in |

Test the five archives together in CI before publishing any of them.

## CRM 0.0.3 From Develop

This release adds optional [Owner Email Alerts](../packages/crm/docs/forms/owner-alerts.md) and migrations 004 and 005. Alerts start off. Existing sites can keep saving enquiries without a mail provider. Include the migration and rollback instructions in the release notes.

1. Merge the reviewed changes into `develop`. Start from a clean checkout matching `origin/develop` with green CI. Check `npm view @7ovr/crm dist-tags`. The workspace targets 0.0.3. Confirm that version is still available before stable publication.
2. Run `pnpm install --frozen-lockfile` and `npm run pack:crm`. Compare the built Core and UI code with the published 0.0.2 packages. Inspect the archive for the `@7ovr/crm/resend` entry point, types, admin assets, license and rendered owner guide.
3. Install the archive by absolute path in a clean consumer with the published dependencies. Run `crm-migrate` and `crm-migrate --shared-auth` on separate disposable databases. Check upgrades from 003 and 004, an empty queue with alerts off, and one owner alert per new enquiry with a fake transport. Include duplicates, spam traps, retries and the private link.
4. For a preview, give a temporary copy a unique version such as `0.0.3-next.<timestamp>.g<commit>` before packing. Verify the archive and rehearse with `npm publish <archive> --access public --tag next --dry-run`. The workspace `publish:next` command only packages the CMS. Publish the exact tested preview only when authorised, then verify the `next` tag and test a fresh install.
5. For stable publication, follow the release merge process below. Build and verify the stable CRM archive at the merged commit. Publish the tested file with `--tag latest` and verify the registry and an independent install. Keep a newer preview on `next`.

For existing sites, back up first and use the same authentication mode as before. Migrate before deploying. Keep alerts off until the recipient, privacy notice, private link and scheduled recovery are verified. Disable alerts before a rollback, leave the schema in place and never rerun the previous migrator on the upgraded database.

## Analytics Releases

Pack with `npm run pack:analytics`. Verify the exact Core and UI pins in the analytics manifest are already on npm. Check the archive in a standalone site with `analytics-migrate` and in a CMS site with `analytics-migrate --shared-auth`. Shared CRM installs need the CRM release that exposes `crm.authorizeAdmin`. Publish the tested archive by filename.

## Keep next up to date

The [tag workflow](../.github/workflows/npm-tags.yml) checks Core, UI, CMS, CRM and Analytics after a GitHub release is published. A daily check at 05:37 UTC also covers manual npm releases. It creates a missing `next` tag or advances a stale one to the stable `latest` version. A newer preview such as `0.0.4-next.1` stays ahead of `0.0.3`. Once `0.0.4` ships, both tags point to it.

Configure [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) on each package under Settings. Choose GitHub Actions, organization `7ovr`, repository `7ovr`, workflow filename `npm-tags.yml` and leave the environment blank. Enable **Allow npm dist-tag** and leave **Allow npm publish** unchecked. npm includes staging access. The workflow only updates `next` and uses short-lived OIDC credentials. Direct publication remains manual. Restrict changes to this workflow and its script because npm grants tag management across all tags on each package.

Only `olewandowski1` can start or rerun the tag job in the original repository. The job checks the repository and actor IDs and the triggering account before requesting npm access. Keep the GitHub branch and tag rules restricted to the owner. A change to the schedule or default branch can change the scheduled actor. If the job is skipped, check the actor and repository settings. Review npm team access before adding members to the organization.

After adding a connection, run **Sync npm next tags** on `develop` in GitHub Actions with the default preview enabled. This runs `npm dist-tag ls` through OIDC even for packages whose tags are already aligned. Check for **Valid** in each package's trusted publisher settings within two days. Public tag reads can succeed without authentication, so check the status on npm even when the job succeeds.

Clear the preview checkbox to apply changes. If a tag changed during a run, inspect the new versions and rerun. No npm token is needed in GitHub. Locally, run `npm run sync:next -- --dry-run` with dependencies installed. Omitting `--dry-run` uses your npm account and may prompt for verification per package.

## Test a CMS-Only Change With next

After CI passes, run `npm run publish:next` from a clean, up-to-date `develop` checkout with dependencies installed. Add `-- --dry-run` to rehearse. The command builds the package and assigns a unique prerelease version in a temporary directory. Only the `next` tag moves. Check both tags with `npm view @7ovr/cms dist-tags`.

Test sites use `"@7ovr/cms": "next"`. Refresh and commit the site's lockfile to try a newer build. Frozen CI installs keep using the locked build.

## Release to latest

When testing is complete, cut a stable version from the tested code on `develop`. Never point `latest` at a prerelease. Switch test sites back to the stable dependency and refresh their lockfiles.

1. Include the new `packages/cms/package.json` version in `develop`. Merge the release pull request from `develop` into `master` using a merge commit to preserve their shared history. Check out the merged commit, verify CI passed for it, and confirm `git status --short` is empty.
2. From the private workspace root, run `pnpm install --frozen-lockfile`, then `npm run pack:cms`. This builds the CMS and writes its tarball to `packages/cms`. Change to that directory and use the printed filename below.
3. Inspect the archive with `tar -tf 7ovr-cms-0.0.3.tgz`. Check the compiled entry points, migrations, docs, `LICENSE`, `THIRD_PARTY_NOTICES`, and `fonts/license.txt`. Install the tarball by absolute path in a clean Next.js test site and run `npx cms-migrate` against a disposable PostgreSQL database.
4. Run `npm login --registry=https://registry.npmjs.org`, then `npm whoami --registry=https://registry.npmjs.org` to check the publishing identity.
5. From the directory containing the tested tarball, publish that exact file and complete npm's authentication prompt:

```sh
npm publish ./7ovr-cms-0.0.3.tgz --access public --tag latest --registry=https://registry.npmjs.org
```

Verify `npm view @7ovr/cms dist-tags.latest --registry=https://registry.npmjs.org` reports the release version. In a fresh project without npm credentials, run `npm i @7ovr/cms`. Published versions are immutable. Use a new version for corrections. [npm Publishing Guide](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/)
