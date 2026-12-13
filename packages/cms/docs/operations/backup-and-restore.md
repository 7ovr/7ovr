# Back Up and Restore a Site

1. Snapshot PostgreSQL with your provider or `pg_dump --format=custom`. Record the site config, migration version, and media location. Keep credentials in the hosting secret store.
2. Copy the corresponding media directory or Blob objects after the database snapshot. Preserve keys and URLs, including images referenced by history.
3. Restore to an empty, isolated database with your provider or `pg_restore`. Point a private deployment with separate editor credentials at the restored database and media.
4. Run `npx cms-migrate` and `npx cms-routes ./src/lib/cms.ts`. Sign in, inspect a draft and its history, render each published locale, and open an older image.
5. Check public origin, editor origin, and storage before switching traffic. Rotate the session secret when restoring old session data.

Before switching traffic, check both draft and published content in the restored site, including an image from an earlier revision.
