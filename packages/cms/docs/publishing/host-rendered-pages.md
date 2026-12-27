# Host-Rendered Pages

Define the model under `pages` and add it to `hostPages` for a route owned by the application.

```ts
hostPages: ["notFound"],
pages: {
  notFound: {
    heading: { type: "text", localized: true, required: true },
  },
},
```

Create its single entry with `store.createEntry("pages", "notFound")`. Editors find it under Pages. Render its typed published content with `await cms.readHostPage("notFound", locale)`. Use fallback copy if it returns `null`. Host-rendered pages have no CMS pathname or sitemap entry.

With Cache Components, use the [Cached Page Reader](../routing/next-integration.md#cache-components) pattern for `readHostPage`. Pass the resolved locale into the reader and keep request headers outside it.

For localized 404 HTML, use `cms.proxy(request, { onMissing })` to rewrite missing URLs to your error route with status 404. Add host-owned routes and asset prefixes to `reservedPaths`. Set the error page's document language and `noindex`.
