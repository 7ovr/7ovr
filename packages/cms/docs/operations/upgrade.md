# Upgrade the CMS

Run `npx cms-migrate` against the site's `DATABASE_URL` before starting an updated package. It applies pending migrations in order and checks the checksums of applied migrations.

## Check the Blob Dependency

Run `npm ls @vercel/cli-config zod` and `npm audit --omit=dev` in the site. With `@vercel/blob@2.9.0`, the CLI configuration dependency can install a separate copy of Zod 4.1.11 affected by [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5). The CMS workspace override applies only in this repository.

If your site resolves that copy, merge this override into the **site's root** `package.json` for npm.

```json
{
  "overrides": {
    "@vercel/cli-config@0.3.1": {
      "zod": "4.6.7"
    }
  }
}
```

For pnpm, merge the following into the site's `pnpm-workspace.yaml`.

```yaml
overrides:
  "@vercel/cli-config@0.3.1>zod": "4.6.7"
```

Reinstall, verify the dependency tree and audit result, and commit the updated lockfile. Remove the override once the resolved dependency uses a patched Zod without it. CRM-only sites do not install Blob through the CRM.
