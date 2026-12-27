# Image Storage

For local development on a loopback origin such as `http://localhost:3000`, set `CMS_LOCAL_MEDIA_DIRECTORY` to a persistent directory. Use this mode with both Blob tokens unset. With `openEditor`, pass `localMediaDirectory` and use `editor.readMedia(request, id)`.

For hosted sites, connect a [private Vercel Blob store](https://vercel.com/docs/vercel-blob/private-storage) and set `CMS_PRIVATE_BLOB_TOKEN` on the server. It takes precedence over `BLOB_READ_WRITE_TOKEN`, which can also be used if it points to a private store. Use a dedicated private store per site and leave the legacy token off the app server. Place local files outside the site's `public/` directory and any static file mounts. Local mode rejects paths inside the current project's `public/` directory.

Both modes require the same Next.js route at `src/app/api/cms/media/[id]/route.ts`. Pass the original request to preserve the editor cookie.

```ts
import { cms } from "@/lib/cms";

export async function GET(request: Request, { params }: RouteContext<"/api/cms/media/[id]">) {
  return cms.readMedia(request, (await params).id);
}
```

The route serves images referenced by the current published content. Other images require a signed-in editor. Drafts and missing images use `private, no-store`. Published images use `private, no-cache, must-revalidate`. The browser may keep a copy. For each conditional request, the CMS checks publication in PostgreSQL before returning `304` for a matching ETag. This skips the storage read and image transfer. Removing the last live reference makes the next signed-out request return `404`, even with a matching ETag.

Bypass image optimizers and CDN caching for this route, including for previously published images. For Next.js Image, set `unoptimized` to preserve the original request. Restrict `images.localPatterns` to your public asset paths, excluding `/api/cms/media/**`, so the optimizer cannot independently cache these URLs.

The old `readLocalMedia(id)` helper only serves published local images. Update your route before upgrading. For existing public objects, follow [Move images to private storage](migrate-to-private.md). [Image Uploads](image-uploads.md)

## Responsive images

For published pages with Cache Components, cache the cover markup as shown below. Keep draft previews and the image route uncached. Without Cache Components, omit `"use cache"` and the `cacheLife` import and call.

Use the `srcSet` from `cms.media()` and set `sizes` to match your layout. This example caps the displayed width at 768 pixels. An older image without variants uses the original URL. Let the browser load below-the-fold images lazily. Pass `priority` for the main image visible on first paint.

```tsx
import { cacheLife } from "next/cache";
import type { ImageValue } from "@7ovr/cms";
import { cms } from "@/lib/cms";

export async function Cover({
  image,
  priority = false,
}: {
  image?: ImageValue;
  priority?: boolean;
}) {
  "use cache";
  cacheLife("max");
  if (!image) return null;
  const [media] = await cms.media([image.id]);
  if (!media) return null;
  return (
    <img
      src={media.url}
      srcSet={media.srcSet}
      sizes="(max-width: 768px) 100vw, 768px"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      style={{ width: "100%", maxWidth: 768, height: "auto" }}
      width={media.width}
      height={media.height}
      alt={image.decorative ? "" : image.alt}
    />
  );
}
```
