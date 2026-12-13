# Upgrade the CMS

Run `npx cms-migrate` against the site's `DATABASE_URL` before starting an updated package. It applies pending migrations in order and checks the checksums of applied migrations.

## Check the Blob Dependency

The CMS pins `@vercel/blob` to `2.4.0` for token-based uploads. This version avoids the CLI configuration dependency that installed a second copy of Zod affected by [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). Keep your existing `BLOB_READ_WRITE_TOKEN` and media URLs.

If you added a site-level Zod override for the CMS, check whether another dependency still needs it. For npm, run the following in the site after upgrading.

```sh
npm ls @vercel/blob @vercel/cli-config zod
npm audit --omit=dev
```

If no other package needs the override, remove it, reinstall and repeat both checks before committing the lockfile. Test one upload and confirm that an existing published image still loads.
