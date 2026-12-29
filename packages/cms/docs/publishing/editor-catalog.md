# Pages and Posts

Use `pages` for routes you create and maintain. Clients can edit the fields and translations on those pages. Use `posts` for entries clients can create themselves, such as journal articles.

## Add a Blog

In your `createCms` configuration, add a post model alongside `pages`:

```ts
posts: {
  article: {
    title: { type: "text", localized: true, required: true },
    topic: { type: "text" },
    body: { type: "text", localized: true, format: "markdown" },
  },
},
```

In **Posts**, choose **Create Post**, fill in the title, path, and body, then save or publish the translation. The post joins the list with its first save, so leaving an empty one stores nothing. **Unpublish** takes one translation offline. Moving a post to **Trash** removes the entry from the collection. Open **Trash** to restore it.

The topic is shared across languages. [Seed Shared Fields](../routing/next-integration.md#seed-shared-fields) / [Render Markdown](../admin/field-presentation.md#render-markdown) / [Publication Dates](read-by-path.md#publication-dates)

## Show Posts on the Site

If your catch-all route serves both pages and posts, call `await cms.resolve(params)` and render the component for the returned `kind` and `model`. The homepage-only `cms.read(params, "pages", "home")` example returns 404 for a post.

To build an index for a site with one post model, load its published paths and read the articles. Each result includes the public URL and locale.

```ts
import { cacheLife } from "next/cache";
import { cms } from "@/lib/cms";

export async function publishedArticles() {
  "use cache";
  cacheLife("max");
  const paths = await cms.paths("posts");
  return Promise.all(paths.map((path) => cms.read(path, "posts", "article")));
}
```

Without Cache Components, omit `"use cache"` and the `cacheLife` import and call. Call `await publishedArticles()` from the listing page. Filter by the listing's language and link to each article's `pathname`. Reserve the listing's own route in `reservedPaths`. [Public Path Uniqueness](../routing/public-urls.md#public-path-uniqueness)
