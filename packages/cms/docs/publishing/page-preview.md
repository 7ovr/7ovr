# Preview a Saved Draft

Set `previewPath="/cms-preview"` on `<Admin />`, add `"/cms-preview"` to `reservedPaths` in your CMS config, and create `src/app/cms-preview/page.tsx`. The editor sends the entry ID and language when it opens this route.

```tsx
import { notFound } from "next/navigation";
import { cms } from "@/lib/cms";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function Preview({ searchParams }: PageProps<"/cms-preview">) {
  const { entryId, locale } = await searchParams;
  if (typeof entryId !== "string" || typeof locale !== "string") notFound();

  const draft = await cms.preview({ entryId, locale });
  if (draft.kind !== "pages" || draft.model !== "home") notFound();
  return <h1>{typeof draft.content.title === "string" ? draft.content.title : ""}</h1>;
}
```

The built-in editor preview, `cms.preview` and `cms.readPreview` combine the last saved translation with the currently published shared fields. Unpublished shared values are excluded, even before the first shared publication. A notice in Preview explains pending shared edits. Saving is manual.

For a custom preview using `openEditor` or `openStore`, pass `true` as the final argument to `readPreview` or `readPreviewDocument` to use published shared fields. For example, use `editor.readPreviewDocument(request, scope, true)`. Existing low-level calls without this option still combine both saved drafts.

This example renders the homepage. Share its presentation components with the public routes and handle incomplete fields in drafts. Keep the preview route on the editor's origin.

Add a rule for `/cms-preview` to `headers()` in your Next.js config. If you already set frame policies, allow this route to be framed by its own origin.

```ts
async headers() {
  return [
    {
      source: "/cms-preview",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    },
  ];
}
```

Save a new heading and open **Preview**. The public page keeps its published heading. Verify that preview responses use private, no-store caching and that opening the preview URL while signed out returns 404.
