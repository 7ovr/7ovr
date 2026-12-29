# Next.js Integration

This guide takes a Next.js site from install to a published, bilingual homepage with a working editor.

Use a Next.js 16 App Router site with React 19, a Node.js host, and PostgreSQL. The seed script runs on Node.js 22.18 or later. For image uploads, configure [image storage](../media/local-development.md). See the [full requirements](../../README.md#requirements).

Examples assume `@/*` maps to `./src/*` in `tsconfig.json`. If your app lives at the project root, omit `src/` from the file paths and use your site's import alias.

## 1. Install and Migrate

Install the package with `npm i @7ovr/cms`. [Check the Blob Dependency](../operations/upgrade.md#check-the-blob-dependency) in the site lockfile.

Set these variables in an untracked `.env.local` or the deployment environment:

| Variable       | Value                                                        |
| -------------- | ------------------------------------------------------------ |
| `DATABASE_URL` | The site's PostgreSQL connection string                      |
| `SITE_URL`     | The site's canonical origin, such as `http://localhost:3000` |

Set `SITE_URL` before running `next build`, even locally. Use a [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access) with verified TLS, or loopback for local development. Use a direct connection for migrations.

Run `npx cms-migrate` from the site to create the CMS tables. A successful run prints `CMS database is up to date.`

The CMS lazily opens a single connection pool for public reads, editing, authentication and uploads. If the site already manages a pool created by `connect()` from `@7ovr/core/postgres`, pass it with `createCms(config, { pool })`. The caller owns that pool. The migration and route commands still read `DATABASE_URL`.

## 2. Define Content

Create `src/lib/cms.ts`. This server module defines the editable fields and provides public reads and editor handlers.

```ts
import { createCms } from "@7ovr/cms/next";

export const cms = createCms({
  locales: ["en", "pl"],
  defaultLocale: "en",
  pages: {
    home: {
      title: { type: "text", localized: true, required: true },
      seoTitle: { type: "text", localized: true },
      seoDescription: { type: "text", localized: true },
    },
  },
});
```

Next.js files import this module as `@/lib/cms`. Node scripts, including the seed script below and `cms-routes`, load it directly. Keep the module on the server and use Node-compatible imports. For other site files, use relative paths ending in `.ts` and enable `allowImportingTsExtensions` in `tsconfig.json`.

## 3. Render Published Pages

Create `src/app/[[...cmsPath]]/page.tsx`. Move the layout and content of `src/app/page.tsx` into this route, then delete that file so the catch-all serves `/`. Next.js generates the `PageProps` type during `next dev`, `next build`, or `next typegen`.

Check `next.config.ts` first. The route below uses Cache Components on Next.js 16.5. Keep `cacheComponents: true` and `partialPrefetching: true` if your starter sets them. **Without Cache Components**, omit the `instant` export, `"use cache"`, and the `cacheLife` import and call. The rest of the route stays the same.

```tsx
import { cacheLife } from "next/cache";
import { cms } from "@/lib/cms";

type Props = PageProps<"/[[...cmsPath]]">;

export const instant = false;
export const generateStaticParams = cms.optionalCatchAllParams;

async function home(params: Awaited<Props["params"]>) {
  "use cache";
  cacheLife("max");
  return cms.read(params, "pages", "home");
}

export async function generateMetadata({ params }: Props) {
  const { content, alternates } = await home(await params);
  return {
    title: content.seoTitle?.trim() || content.title,
    description: content.seoDescription?.trim() || undefined,
    alternates,
  };
}

export default async function Page({ params }: Props) {
  const { content } = await home(await params);
  return <h1>{content.title}</h1>;
}
```

### Cache Components

The app owns the cache boundary. Resolve `params` before calling the shared reader from both `generateMetadata` and the page. Put any other published data reads, such as `cms.media`, inside that reader too. Keep cookies, editor sessions and draft previews outside it. Use this same pattern with `cms.resolve(params)` for a catch-all that serves several models.

For the optional `[[...cmsPath]]` catch-all, `cms.optionalCatchAllParams` supplies the root path for build validation when there are no published paths. This creates no content. The homepage stays unavailable until publication, and the sitemap stays empty. The page-level `instant = false` lets Next.js wait for paths added after the build, including new translations. Known pages can still prerender. Leave out `dynamic = "force-static"` and `dynamic = "force-dynamic"` when using Cache Components.

Keep `cms.staticParams` for routes that should list only published paths. It still returns an empty array before publication. A required `[...cmsPath]` cannot serve the root. With Cache Components, give that route a valid nonempty sample path for build validation or leave out `generateStaticParams` and render on demand.

`cacheLife("max")` keeps public reads cached between visits. The editor revalidates the root layout and sitemap on publication. If you publish outside the editor, call `revalidatePath("/", "layout")` and `revalidatePath("/sitemap.xml")` in the Next.js app after publishing. Run `next build` on an empty migrated database, start the site, then publish the homepage. Verify the heading and metadata update without rebuilding. Next.js can stream a not-found screen with HTTP 200 after headers have been sent. If you need a strict HTTP 404 for missing pages, handle missing paths in the proxy before rendering.

`cms.read` accepts route params or a literal pathname. Reads for the same path and model share work within a server render. Missing translations and model mismatches trigger the Next.js not-found page. To serve several models from one route, use `cms.resolve(params)` and switch on `kind` and `model`. List posts with `cms.paths("posts")`.

For [Optional Content and Links](../publishing/read-by-path.md#reuse-content-from-another-page), use `cms.readPage("home", locale)` and `cms.pathFor("home", locale)`. An unpublished translation leaves the current page available.

The SEO tab recognizes optional localized text fields named `seoTitle` and `seoDescription` and a localized image field named `seoImage`. Omit all three to hide the tab. The search preview illustrates the selected translation’s public URL and snippet. Your site renders the published metadata. To include a sharing image, resolve its saved ID with `cms.media` and pass the absolute image URL and alt text to `openGraph.images`.

If you set `openGraph` in `generateMetadata`, include `openGraph.images` for the sharing image you want. [Next.js replaces the layout's Open Graph settings](https://nextjs.org/docs/app/api-reference/functions/generate-metadata#merging) when a page defines its own.

### Avoid Duplicate Redirect Lookups

On Next.js 16.5, a catch-all page that calls `cms.read` or `cms.resolve` can handle ordinary redirects on a cache miss. Let Next.js serve cached pages directly. In `src/proxy.ts`, keep the database lookup for requests that need the original query string, URL encoding or method. Exclude your site's static asset prefixes from the matcher.

```ts
import { cms } from "@/lib/cms";

export function proxy(request: Request) {
  return cms.proxy(request, { deferToPage: true });
}

export const config = {
  matcher: ["/((?!api/|admin(?:/|$)|_next/|sitemap\\.xml$|robots\\.txt$|favicon\\.ico$).*)"],
};
```

### Avoid a lookup for each unknown URL

For a small site using the Next.js 16 Data Cache without Cache Components, set `createCms(site, { pool, publicationCache: "my-site" })` in the Next.js app. Use a unique name per site and database. Leave this option out of seed scripts, development and standalone processes. It defaults to off.

The cache holds one index of live paths and redirects, page links per configured locale and published host page content. Random missing URLs share the index. They do not create a CMS Data Cache entry per request. A cold cache still needs PostgreSQL. Rendering a real document on a page cache miss still reads its published revision. The proxy uses its own live lookup when it needs to preserve a query string or a noncanonical path.

Use the same namespace for public rendering and the editor. Publishing expires the `7ovr-cms:my-site` tag and refreshes the layout and sitemap. If you publish outside the Next.js editor, expire that tag and revalidate the layout and sitemap from the app before relying on the changes. Vercel deployments use separate cache keys when `VERCEL_DEPLOYMENT_ID` is available. Leave caching disabled for large route indexes or when external publishers cannot invalidate the cache.

Keep `export const proxy = cms.proxy` if you use a custom missing-page response, depend on proxy-only redirects, disable on-demand routes or use an older Next.js version. In a production build on Next.js 16.4.6 we saw a duplicate Location header for a moved page without the proxy. After publishing a slug change, test the old URL with and without a query string. Both should return a single 308 to the current address. Cache misses, new paths, requests with campaign parameters and regeneration after publishing can still wake PostgreSQL.

For a CMS-only sitemap, create `src/app/sitemap.ts`. Without Cache Components, import `cms` and use `export default cms.sitemap;` instead.

```ts
import { cacheLife } from "next/cache";
import { cms } from "@/lib/cms";

export default async function sitemap() {
  "use cache";
  cacheLife("max");
  return cms.sitemap();
}
```

[Public Path Uniqueness](public-urls.md#public-path-uniqueness) / [Renamed Slugs](public-urls.md#renamed-slugs)

## 4. Mount the Editor

Run `npx cms-credentials` once. Save the generated password in a password manager, and set `CMS_ADMIN_PASSWORD_HASH` and `BETTER_AUTH_SECRET` from its output in `.env.local` or the hosting secret store. Open the editor using the exact scheme, hostname, and port in `SITE_URL`, such as `http://localhost:3000/admin`. With a separate editor origin, set `CMS_ORIGIN` and use that address for the editor and its API routes.

Create the editor page and its two route handlers. Editor JSON requests can be up to 4 MiB. Image uploads have their own 3 MiB limit.

`src/app/admin/page.tsx`

```tsx
import { Admin } from "@7ovr/cms/admin";
import "@7ovr/cms/admin.css";

export const metadata = { robots: { index: false, follow: false } };

export default function AdminPage() {
  return <Admin />;
}
```

### Give each collection its own URL

The single-page setup above works at `/admin`. To use `/admin/pages` and `/admin/posts`, set `<Admin basePath="/admin" />` in the same page and add these two files. Both reuse the same editor and credentials.

`src/app/admin/pages/page.tsx` and `src/app/admin/posts/page.tsx`

```tsx
export { default, metadata } from "../page";
```

A site with [collections](../publishing/collections.md) adds `src/app/admin/collections/page.tsx` with the same export.

Keep `/admin` as the entry point. After sign-in the editor selects the first configured collection. Existing links such as `/admin?collection=posts` open the matching path and keep the search, language, document and tab. A custom mount such as `/studio` needs the matching `basePath` and child routes. Leave the prop unset if the host serves only one page. The tab title combines the localized collection name and `brand.name`, for example `Pages - Tall Order`.

### Register the editor handlers

`src/app/api/cms/auth/[...path]/route.ts`

```ts
import { cms } from "@/lib/cms";

export const GET = cms.authHandler;
export const POST = cms.authHandler;
```

`src/app/api/cms/edit/route.ts`

```ts
import { cms } from "@/lib/cms";

export const GET = cms.adminHandler;
export const POST = cms.adminHandler;
```

Image uploads need storage: a local directory during development or a private Vercel Blob store when hosted. Both require the [image route](../media/local-development.md)

## 5. Publish the First Translation

On a fresh database, create the fixed homepage and its paths with `scripts/seed.mjs`. The script imports the site module by its relative file path with the `.ts` extension, because Node resolves neither `@/` nor extensionless imports.

```js
import { openStore } from "@7ovr/cms/postgres";
import { cms } from "../src/lib/cms.ts";

const store = openStore(cms.config, process.env.DATABASE_URL);
try {
  const entryId = await store.createEntry("pages", "home");
  for (const [locale, title] of [
    ["en", "Home"],
    ["pl", "Strona główna"],
  ]) {
    await store.saveDraft({ entryId, locale }, 0, { path: "/", content: { title } });
  }
} finally {
  await store.close();
}
```

Run it once with `node --env-file=.env.local scripts/seed.mjs`, or with `node scripts/seed.mjs` when `DATABASE_URL` is already set. If the site's `package.json` has no `"type": "module"`, Node warns that it reparsed `cms.ts` as an ES module. The warning is harmless.

Start the site with `npm run dev`. Sign in at `/admin`, open the homepage, and confirm **Publish** in each language. English goes live at `/` and Polish at `/pl`. Open both URLs in a signed-out window and check that `/sitemap.xml` lists both.

Editors use **Save** for drafts. To show drafts in the real layout, wire up the preview route. [Page Preview](../publishing/page-preview.md)

### Seed Shared Fields

For a new `posts.article` with a shared `topic` and localized `title`, add this inside the seed script's `try` block. Fields are shared unless you set `localized: true`. Save them once with `locale: null` and `path: null`. Publish required shared fields before publishing the first translation.

```js
const articleId = await store.createEntry("posts", "article");
const shared = { entryId: articleId, locale: null };
const revision = await store.saveDraft(shared, 0, {
  content: { topic: "Design" },
  path: null,
});
await store.publish(shared, revision);

const english = { entryId: articleId, locale: "en" };
const draft = await store.saveDraft(english, 0, {
  content: { title: "Design systems" },
  path: "/blog/design-systems",
});
await store.publish(english, draft);
```

Each translation has its own revision. Use `0` only for a new draft. Publishing a shared edit updates every live translation.

## Set the Document Language

If your site uses a single `app/layout.tsx` with a fixed language, give CMS pages their own root layout. Move the catch-all page into `src/app/(site)/[[...cmsPath]]/` and the existing root layout into `src/app/(other)/layout.tsx`. Place other HTML pages, including `admin`, under `(other)` so they keep their layout. The group names leave URLs unchanged. [Next.js Root Layouts](https://nextjs.org/docs/app/api-reference/file-conventions/layout#root-layout)

In `src/app/(site)/[[...cmsPath]]/layout.tsx`, use the locale prefix when present. Keep the styles, wrappers, and providers your public pages rely on.

With Cache Components on Next.js 16.5, the layout also needs `instant = false` because it reads the locale from the route parameters. Omit that export without Cache Components.

```tsx
import { cms } from "@/lib/cms";

export const instant = false;

export default async function Layout({ children, params }: LayoutProps<"/[[...cmsPath]]">) {
  const { cmsPath } = await params;
  const locale = cms.config.locales.find((code) => code === cmsPath?.[0]);
  return (
    <html lang={locale ?? cms.config.defaultLocale}>
      <body>{children}</body>
    </html>
  );
}
```

## Add a Form Inbox

If your client also needs contact messages, [Set Up the CRM](https://unpkg.com/@7ovr/crm/dist/docs/auth/share-cms-access.html) on the same origin. Keep the existing CMS credentials and auth routes. Pass `cms.authorizeAdmin` to the CRM and run `npx crm-migrate --shared-auth` alongside `npx cms-migrate`. Signing out of either admin ends the shared session.

With both products mounted under `/admin`, import `{ FolderLinks }` from `@7ovr/crm/admin` and add `navigation={<FolderLinks />}` to the CMS `<Admin />`. This adds Inbox and Contacts with a live unread count. On the CRM side, import `{ CollectionLinks }` from `@7ovr/cms/admin` and pass `navigation={<CollectionLinks />}`. For a single-page CRM install, use `navigation={<InboxLink />}` from `@7ovr/crm/admin` instead. If Next.js owns a separate `/contact` page, add `contact(?:/|$)|` immediately after `(?!` in the proxy matcher above. A form embedded in a CMS page can keep the existing matcher.

## Add Analytics

Use [Shared Access](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html) to mount the dashboard at `/admin/analytics` with `cms.authorizeAdmin` and `authNamespace: "cms"`. Run `npx analytics-migrate --shared-auth`. Keep the consent provider in the public layout. On [approved public pages](https://unpkg.com/@7ovr/analytics/dist/docs/setup/next-integration.html#mark-approved-pages), pass the published `page.pathname` to `analytics.page()` after `cms.resolve()` succeeds. This covers new publications without a separate list of URLs. Exclude previews and private pages.

## Name Pages in the Editor

The editor labels pages by title. Use `<Admin pageNames="path" />` to label them by path instead, such as **Work / Ferrow** for `/work/ferrow`. For custom names, a client component can pass `pageNames({ model, path, locale })` and return `undefined` to keep the default. The collection uses the interface language and the document uses its editing language. Posts always use their article titles.

## Search privacy

Admin searches stay in memory and clear on reload. Image search uses an authenticated POST body. Other list filters still appear in the URL. You can explicitly use `<Admin searchInUrl />` for shareable document searches. The resulting `q` value can appear in history, logs and analytics. Avoid this setting on sites that handle sensitive information. Set `Referrer-Policy: no-referrer` on all admin pages and exclude them from analytics.

## Protect Admin and Preview Pages

Apply these response headers at the host or in the existing Next.js configuration. Adapt the paths for a custom mount. Merge the frame directives with any existing content security policy. The CMS preview needs to appear in an iframe on the same origin. Do not send the admin framing restriction on the preview route.

| Route                 | Content-Security-Policy  | X-Frame-Options |
| --------------------- | ------------------------ | --------------- |
| `/admin/:path*`       | `frame-ancestors 'none'` | `DENY`          |
| `/cms-preview/:path*` | `frame-ancestors 'self'` | `SAMEORIGIN`    |

Set `Referrer-Policy: no-referrer` and `X-Content-Type-Options: nosniff` on both. Cover the base paths and localized rewrites. On staging, check the final response after proxy and CDN processing. Confirm HTTPS and Secure cookies, a signed-out preview showing the not-found page and no shared caching of private responses. Verify host-wide HTTPS coverage before enabling HSTS. Review trusted proxy addresses, production log redaction, backups, retention jobs and emergency revocation separately.
