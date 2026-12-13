# Route Configuration Changes

1. Set `DATABASE_URL` to the target database. Run `npx cms-migrate`, then `npx cms-routes src/lib/cms.ts` with the proposed config.
2. Review changed URLs, collisions, and incompatible published fields. Migrate or republish incompatible content and rerun the check.
3. For a default-language or prefix change, apply the reviewed mapping with `npx cms-routes src/lib/cms.ts --apply` during deployment. Deploy that config and refresh cached HTML and the sitemap.
