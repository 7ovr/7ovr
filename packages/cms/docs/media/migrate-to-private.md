# Move images to private storage

Use this procedure only for existing CMS uploads in a public Vercel Blob store. New sites start with [private storage](local-development.md). A [Blob store's access mode](https://vercel.com/docs/vercel-blob) is fixed at creation. The transfer preserves image IDs, draft references, dimensions, filenames and publication history.

## Prepare

1. Back up the database and files to a restricted location. Inventory public objects, cached pages, old deployments and any hard-coded URLs. Pause uploads through the old application. A previously shared public URL stays reachable until the object is retired and caches expire.
2. Create a private Blob store. Set `CMS_PRIVATE_BLOB_TOKEN` to its token on the server and migration runner. Set `CMS_LEGACY_BLOB_TOKEN` **only on the migration runner** to read and retire the original objects. Keep credentials out of client code, command arguments and logs. Remove old public tokens from the application.
3. Install the [media route](local-development.md) and exclude it from optimizers and shared caches. Run `npx cms-migrate` with the site's server-side `DATABASE_URL`. Prepare the updated app with the same database and private store. Keep affected pages behind maintenance access during the switch if missing images are unacceptable. The new app never falls back to public Blob URLs.

## Copy and verify

Run these commands from the site with the installed CMS version. Supply all three variables in the runner environment. If `DATABASE_URL` is already set, the CLI skips loading environment files. The first command only counts eligible records in one batch.

```sh
npx cms-migrate-media
npx cms-migrate-media --apply
```

Repeat the second command until it reports zero matches. Each invocation handles up to 25 images. Use `--limit 100` to change this, from 1 to 1,000. Run one transfer at a time. The tool accepts only the expected public Blob host format and CMS object path. Hostnames are case-insensitive. Object paths must match exactly, including case. It reads one image at a time, verifies the private copy by SHA-256 and atomically switches the database reference to `/api/cms/media/<id>`. The original stays in place until the separate retirement step.

If a batch stops, fix the reported configuration or data issue and rerun it. Verified rows stay switched. A write with a lost response is checked again without overwriting the destination. A checksum mismatch stops the transfer. The CLI also stops if the expected WebP type, size or object path differs, or if an encoded image exceeds 64 MiB. Investigate the two objects before proceeding. Inspect unrecognized paths, incomplete uploads and files without database rows separately.

## Check the new app

- Check a published image through the app in a signed-out browser. Check a draft with an editor account, then confirm the same URL returns 404 signed out.
- Verify direct private object access requires credentials. Refresh generated pages and caches so old Blob URLs disappear. Check historical revisions and translations.
- For recovery, keep the private copies and restore the matching database backup in isolation. Rerun the transfer before reopening the site. Never roll back to public delivery.

## Retire the public store

Only after verification, preview the retirement batch. The second command permanently removes originals and requires explicit approval from the site owner.

```sh
npx cms-migrate-media --retire-public
npx cms-migrate-media --retire-public --apply
```

Repeat until zero matches. Retirement rechecks the private checksum and conditionally deletes the original using its recorded ETag. Changed originals require investigation. Unfinished transfers stay protected from normal image cleanup.

Inventory the old store again. Move any unrelated assets separately and remove the public store in the hosting dashboard. Revoke its token, remove `CMS_LEGACY_BLOB_TOKEN`, purge caches and verify old URLs no longer work. Zero matching rows alone does not establish that the store is empty. Downloaded copies cannot be recalled.
