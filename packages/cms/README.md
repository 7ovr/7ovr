<p align="center"><img src="https://7ovr.com/apple-icon.png" alt="" width="56" height="56" /></p>
<h1 align="center">7Ovr CMS</h1>
<p align="center">A headless CMS for Next.js sites you build and hand over to clients.</p>
<p align="center"><a href="https://www.npmjs.com/package/@7ovr/cms">npm</a> / <a href="#how-it-works">How It Works</a> / <a href="#requirements">Requirements</a> / <a href="#quick-start">Quick Start</a> / <a href="https://unpkg.com/@7ovr/cms/dist/docs/routing/next-integration.html">Next.js Guide</a> / <a href="https://unpkg.com/@7ovr/cms/dist/docs/README.html">Documentation</a> / <a href="https://unpkg.com/@7ovr/cms/LICENSE">MIT</a></p>

## How It Works

**The developer owns the structure.** Build the page layouts in Next.js and define the editable fields in TypeScript. On a services page, for example, you can give the client a heading, description, and image to edit while keeping the route and layout fixed.

**The client owns the content.** In `/admin`, edit those fields, save a draft, preview it on the site, and publish each language when it’s ready. If the site has a blog, the client can also create, edit, unpublish, and trash posts.

## Requirements

| What you need                          | What it does                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Next.js 16 App Router and React 19** | Run the site, editor, and API routes together on a Node.js host. Use HTTPS in production.                                                                                |
| **Node.js 22.18 or later**             | Run the TypeScript setup and seed scripts directly.                                                                                                                      |
| **PostgreSQL**                         | Store content, translations, publication history, and editor sessions. Set `DATABASE_URL` to your database connection string.                                            |
| **Image storage** (only for uploads)   | Mount the [media route](docs/media/local-development.md). Use private Blob or a local directory on localhost. [Migrate older uploads](docs/media/migrate-to-private.md). |

## Quick Start

Install the CMS in your Next.js site. The examples use `@/lib/cms` for your site's CMS module and assume `@/*` maps to `./src/*`. Use your project's alias and layout.

```sh
npm i @7ovr/cms
```

In your site's `.env.local`, set `DATABASE_URL` to a [PostgreSQL connection string](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html#private-database-access) and `SITE_URL` to your site's origin. Run `npx cms-migrate` to create the CMS tables.

### Configure Content

Define the fields clients can edit in `src/lib/cms.ts`. This homepage has a required heading and an optional search title in English and Polish.

```ts
import { createCms } from "@7ovr/cms/next";

export const cms = createCms({
  locales: ["en", "pl"],
  defaultLocale: "en",
  pages: {
    home: {
      title: { type: "text", localized: true, required: true },
      seoTitle: { type: "text", localized: true },
    },
  },
});
```

### Render a Published Page

Serve public pages from `src/app/[[...cmsPath]]/page.tsx`. If the site has `src/app/page.tsx`, move its UI into this route and delete it so only one route handles `/`.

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
  return { title: content.seoTitle?.trim() || content.title, alternates };
}

export default async function Page({ params }: Props) {
  const { content } = await home(await params);
  return <h1>{content.title}</h1>;
}
```

The route shows the not-found page until a translation is published. For redirects, a sitemap, and the editor, follow the [Next.js Integration Guide](https://unpkg.com/@7ovr/cms/dist/docs/routing/next-integration.html). English then serves at `/` and Polish at `/pl`.

## Reuse typed fields

Keep field names and select values as literals when splitting a schema into modules. `defineFields` validates the definitions and preserves their types. `ModelName` and `PublishedContent` infer model keys and published values from the same configuration.

```ts
import { defineConfig, defineFields, type ModelName, type PublishedContent } from "@7ovr/cms";

const heading = defineFields({ title: { type: "text", localized: true, required: true } });
const site = defineConfig({ locales: ["en"], defaultLocale: "en", pages: { home: heading } });
type Model = ModelName<typeof site>;
type Home = PublishedContent<typeof site, "pages.home">;
```

## License

[MIT](https://unpkg.com/@7ovr/cms/LICENSE). Made by [7Ovr](https://7ovr.com/).
