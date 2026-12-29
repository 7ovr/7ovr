# Upgrade the CMS

Run `npx cms-migrate` against the site's `DATABASE_URL` before starting an updated package. It applies pending migrations in order and checks the checksums of applied migrations.

## Image Library

Run `cms-migrate` before updating uploads or library routes. The separate `cms_library` ledger creates the fingerprint table for new uploads. Retain the table on rollback.

## Collections

Back up the database and run `npx cms-migrate` before deploying CMS 0.0.7 or later, with or without [collections](../publishing/collections.md) in the configuration. The separate `cms_collections` ledger lets entries hold collection items and adds their manual order. The migration replaces the two original checks on `cms_entries.kind` and stops when it does not find exactly those, leaving any check you added in place. Sites without `collections` need no other change.

To roll back, remove `collections` from the configuration together with the package. An older CMS version then ignores stored items, so keep the ledger and the items. With `collections` still configured and an item live, an older version fails to publish pages and posts.

## Publication Review

Update the CMS admin, preview route and editor API together. The new confirmation reads the authenticated `view=publication` response before enabling Publish. An older editor API cannot complete this check. Existing API clients can still publish with the revision alone. The extra review checks require no database migration. See [Preview a Saved Draft](../publishing/page-preview.md) for the shared field behavior.

## Check the Blob Dependency

The CMS pins `@vercel/blob` to `2.4.0` for token-based uploads. This version avoids the CLI configuration dependency that installed a second copy of Zod affected by [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). For new uploads, the token must belong to a private store.

## Upgrade image delivery

Use a [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access) and run the command on a direct or session-pooled connection. The migration role needs the database’s `TEMPORARY` privilege for [index verification and recovery](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#online-upgrades). The image lookup index builds concurrently. Its separate `cms_media_migrations` history keeps the original CMS ledger readable by older versions. Rerun the same command after interruption.

Run `npx cms-migrate` before deploying responsive image support. The migration adds a list of available widths to each media record. Existing images keep their URLs and need no backfill. Render [responsive images](../media/local-development.md#responsive-images) to use the smaller files generated on new uploads.

New installs can go straight to [Image Storage](../media/local-development.md). Existing local installations must pass the request to `readMedia` for editor previews. Sites with public Blob objects must follow [Move images to private storage](../media/migrate-to-private.md) before reopening image delivery. The CMS hides unmigrated URLs.

## Check site overrides

If you added a site-level Zod override for the CMS, check whether another dependency still needs it. For npm, run the following in the site after upgrading.

```sh
npm ls @vercel/blob @vercel/cli-config zod
npm audit --omit=dev
```

If no other package needs the override, remove it, reinstall and repeat both checks before committing the lockfile. Test one upload and confirm that an existing published image still loads.
