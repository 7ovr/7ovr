# Preview a Saved Draft

Set `previewPath="/cms-preview"` on `<Admin />`, add `"/cms-preview"` to `reservedPaths` in your CMS config, and create `src/app/cms-preview/page.tsx`. The editor sends the entry ID and language when it opens this route. Without `previewPath`, the Preview tab lists the saved field values and tells the editor that the page view is not connected.

```tsx
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { cms } from "@/lib/cms";

export const metadata = { robots: { index: false, follow: false } };

type Props = PageProps<"/cms-preview">;

export default function Preview({ searchParams }: Props) {
  return (
    <Suspense fallback={null}>
      <Draft searchParams={searchParams} />
    </Suspense>
  );
}

async function Draft({ searchParams }: Pick<Props, "searchParams">) {
  const { entryId, locale } = await searchParams;
  if (typeof entryId !== "string" || typeof locale !== "string") notFound();

  const draft = await cms.preview({ entryId, locale });
  if (draft.kind !== "pages" || draft.model !== "home") notFound();
  return <h1>{typeof draft.content.title === "string" ? draft.content.title : ""}</h1>;
}
```

Without Cache Components, use a dynamic route so a signed-out request returns HTTP 404 before streaming starts. Keep the same `Draft` function, `Props` type and metadata. Remove the `Suspense` import and replace the default `Preview` component with these exports.

```tsx
export const dynamic = "force-dynamic";
export default Draft;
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

A root layout cannot read `searchParams`. If yours needs the locale, for example to set the document language, create the page at `src/app/cms-preview/[locale]/[entryId]/page.tsx` instead, read both values from `params`, and add this rewrite before your own.

```ts
async rewrites() {
  return [
    {
      source: "/cms-preview",
      has: [
        { type: "query", key: "entryId", value: "(?<entryId>[0-9a-f-]{36})" },
        { type: "query", key: "locale", value: "(?<locale>en|pl)" },
      ],
      destination: "/cms-preview/:locale/:entryId",
    },
  ];
}
```

List your own locales in the last pattern. Keep `previewPath="/cms-preview"`, use `/cms-preview/:path*` as the header source, and exclude the address from your locale rewrites and proxy matcher.

Save a new heading and open **Preview**. The public page keeps its published heading. Keep the request-dependent draft inside `Suspense`, outside every `"use cache"` function. Verify the response is private and marked `no-store`. Opening the same URL while signed out must show the not-found page without any draft content. A streamed response can already have HTTP 200 headers when Next.js renders that page.

## Select a field in Preview

You can mark individual elements in the authenticated preview route. A developer chooses the field keys. The editor sees **Select field** only when a marked element matches an editable field in the current document.

```tsx
function Article({ content, preview = false }) {
  const mark = (name: string) => (preview ? { "data-7ovr-field": name } : {});
  return (
    <article>
      <h1 {...mark("title")}>{content.title}</h1>
      <p {...mark("details.author")}>{content.details?.author}</p>
      {content.sources?.map((row) => (
        <p key={row.id} {...mark(`sources.${row.id}.name`)}>
          {row.name}
        </p>
      ))}
    </article>
  );
}
```

Set `preview` only in the server component that renders the saved preview. Use simple, visible elements present when the frame loads. Skip empty text elements unless you render a visible placeholder in the preview. Use the row ID for a repeatable field. Keep markers outside user-supplied HTML. A group or array container does not identify a single input.

Choose **Select field**, then click a highlighted element or focus it and press Enter or Space. Escape inside the preview exits selection. The CMS opens the corresponding tab and section and focuses the field. Edits and publication still use the normal form. The preview continues to show saved localized content and published shared content.

The admin attaches the selection behavior inside the same-origin preview iframe. No public script, editor credentials, or cross-window messages are needed. A separate preview tab keeps its normal behavior.
