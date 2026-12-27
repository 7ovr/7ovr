# Read Published Content

## In a Next.js route

Use the `cms` instance you created for your site. With the homepage model from the [integration guide](../routing/next-integration.md), read a published translation by its public path:

```ts
const { content, locale, alternates } = await cms.read("/pl", "pages", "home");
```

With Cache Components, put published reads in the [Cached Page Reader](../routing/next-integration.md#cache-components) and resolve the route parameters before calling it.

In an App Router page, pass `params` in place of `"/pl"` to read the requested URL. The helper handles redirects and missing pages through Next.js. If the route serves several models, use `cms.resolve(params)` and choose the page component by `kind` and `model`.

## Publication Dates

`cms.read` and `cms.resolve` return two JavaScript `Date` values alongside `content`. Both belong to the requested translation.

- `firstPublishedAt` records when the translation first went live.
- `publishedAt` records when its current live revision was published.

Saving a draft or publishing shared fields leaves both dates unchanged. Use a separate `date` field for an editorial date, such as the original date of an imported article.

## Reuse Content From Another Page

Use the page model and an explicit locale when a section or link is optional. For example, a pricing page can borrow the homepage title and link back to its Polish translation.

```tsx
import { cacheLife } from "next/cache";
import { cms } from "@/lib/cms";

export async function HomeLink() {
  "use cache";
  cacheLife("max");
  const [home, href] = await Promise.all([cms.readPage("home", "pl"), cms.pathFor("home", "pl")]);
  return home && href ? <a href={href}>{home.title}</a> : null;
}
```

Without Cache Components, omit `"use cache"` and the `cacheLife` import and call.

- `readPage` returns the typed fields of a published page, including shared fields, or `null`. It also works for [Host-Rendered Pages](host-rendered-pages.md).
- `pathFor` returns the current public pathname, including any locale prefix, or `undefined`. Host-rendered pages have no pathname.

Neither helper redirects, triggers a 404, or falls back to another language. They share the page lookup for a locale within a server render. Repeated reads of the same model and locale also share the content.

Use these helpers for models with one published page per language. If several pages share the model in that language, both helpers throw. Use `cms.read` with a specific path or `cms.linkHref` with a saved link for individual entries.

## With a store

For direct access to the response status, import `read` from `@7ovr/cms` and call `read(pathname, { store, origin })` on the server. Pass `routes` to reuse an existing route index.

| Status     | Result                                                                               |
| ---------- | ------------------------------------------------------------------------------------ |
| 200        | Entry ID, locale, locale-relative path, merged published content, and SEO alternates |
| 307 or 308 | Redirect location                                                                    |
| 404        | No matching publication                                                              |

Pass `model: "pages.home"` for typed homepage content. A URL owned by another model returns 404. Model-aware reads validate stored values against the current field definitions. Migrate or republish affected content before deploying breaking schema changes.

For images, call `store.readMediaByIds(ids)` and match results by ID. The store skips the query for an empty list.

To verify, publish two translations and read both canonical URLs. Compare the content, locale, and alternates, then save a draft and confirm the public read stays the same.
