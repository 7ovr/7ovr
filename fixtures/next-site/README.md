# A small 7Ovr site

This Next.js example has a bilingual home page, posts, a contact form, a newsletter submission endpoint, consent-based Analytics and one CMS sign-in. The developer controls the schema in `site.mjs`, the forms in `editor.js` and the page markup in `document.jsx`.

## Run locally

From the repository root with Node 26 and pnpm installed, run `pnpm install --frozen-lockfile` and `pnpm example ../my-site`. Choose a new directory. This builds local packages and copies the example there. It does not publish packages or copy your environment.

From the generated directory, run `npm install` and `npx cms-credentials`. Keep the editor password private. Add the generated hash and secret to `.env.local` with these settings, using a fresh local PostgreSQL database.

```dotenv
DATABASE_URL=postgresql://localhost/ovr_example
SITE_URL=http://localhost:3000
CMS_LOCAL_MEDIA_DIRECTORY=.cms-media
CMS_ADMIN_PASSWORD_HASH=replace-with-generated-hash
BETTER_AUTH_SECRET=replace-with-generated-secret
```

The migration and seed commands write to the example database. The seed requires an empty CMS and publishes a sample home page in Polish and English plus an article at `/en/news`.

```sh
npx cms-migrate
npx crm-migrate --shared-auth
npx analytics-migrate --shared-auth
npx --no-install 7ovr doctor --database
npm run seed
npm run dev
```

Visit `/` and `/en`, submit a message at `/contact`, then open `/admin/pages`, `/admin/inbox` or `/admin/analytics`. In a production setup, configure persistent image storage and the canonical HTTPS origin. Review the forms, consent wording and retention settings for your site.
