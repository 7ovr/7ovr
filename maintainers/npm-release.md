# Publish to npm

Use Node.js 26, pnpm, npm, and an npm account with 2FA and publish access to the `7ovr` organization. Sign in with `npm login`.

## Release Shared Packages First

The CMS and CRM pin exact versions of Core and UI. When changing a shared package, update its version and the matching dependencies in the product manifests, then run `pnpm install`. Check that the lockfile links the dependencies to `../core` and `../ui`. CI tests the four archives together. Product-only changes can reuse existing shared releases.

Before releasing a product, pack any new dependency from the tested checkout. Inspect the compiled modules, declarations and licenses. Check the UI stylesheet and fonts. Use the actual versioned archive names in these examples.

| Package | Pack                | Publish                                                                                                 | Verify                              |
| ------- | ------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Core    | `npm run pack:core` | `npm publish ./packages/core/7ovr-core-0.0.1.tgz --access public --registry=https://registry.npmjs.org` | `npm view @7ovr/core@0.0.1 version` |
| UI      | `npm run pack:ui`   | `npm publish ./packages/ui/7ovr-ui-0.0.1.tgz --access public --registry=https://registry.npmjs.org`     | `npm view @7ovr/ui@0.0.1 version`   |

Use `--tag next` for prereleases. The CMS prerelease command checks both pins against npm before packaging.

## CRM Releases

Pack with `npm run pack:crm`. Verify the exact Core and UI pins in the CRM manifest are already on npm. Check the CRM archive in a standalone site with `crm-migrate` and in a CMS site with `crm-migrate --shared-auth`. Publish the tested CRM archive by filename. The `publish:next` script below targets only the CMS.

## Test With next

After CI passes, run `npm run publish:next` from a clean, up-to-date `develop` checkout with dependencies installed. Add `-- --dry-run` to rehearse. The command builds the package and assigns a unique prerelease version in a temporary directory. Only the `next` tag moves. Check both tags with `npm view @7ovr/cms dist-tags`.

Test sites use `"@7ovr/cms": "next"`. Refresh and commit the site's lockfile to try a newer build. Frozen CI installs keep using the locked build.

## Release to latest

When testing is complete, cut a stable version from the tested code on `develop`. Never point `latest` at a prerelease. Switch test sites back to the stable dependency and refresh their lockfiles.

1. Include the new `packages/cms/package.json` version in `develop`. Merge the release pull request from `develop` into `master` using a merge commit to preserve their shared history. Check out the merged commit, verify CI passed for it, and confirm `git status --short` is empty.
2. From the private workspace root, run `pnpm install --frozen-lockfile`, then `npm run pack:cms`. This builds the CMS and writes its tarball to `packages/cms`. Change to that directory and use the printed filename below.
3. Inspect the archive with `tar -tf 7ovr-cms-0.0.1.tgz`. Check the compiled entry points, migrations, docs, `LICENSE`, `THIRD_PARTY_NOTICES`, and `fonts/license.txt`. Install the tarball by absolute path in a clean Next.js test site and run `npx cms-migrate` against a disposable PostgreSQL database.
4. Run `npm login --registry=https://registry.npmjs.org`, then `npm whoami --registry=https://registry.npmjs.org` to check the publishing identity.
5. From the directory containing the tested tarball, publish that exact file and complete npm's authentication prompt:

```sh
npm publish ./7ovr-cms-0.0.1.tgz --access public --tag latest --registry=https://registry.npmjs.org
```

Verify `npm view @7ovr/cms dist-tags.latest --registry=https://registry.npmjs.org` reports the release version. In a fresh project without npm credentials, run `npm i @7ovr/cms`. Published versions are immutable. Use a new version for corrections. [npm Publishing Guide](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages/)
