# Image Storage

For local development on a loopback origin such as `http://localhost:3000`, set `CMS_LOCAL_MEDIA_DIRECTORY` to a persistent directory. Use this mode with `BLOB_READ_WRITE_TOKEN` unset. With `openEditor`, pass `localMediaDirectory` and use `editor.readLocalMedia(id)`.

For a Next.js site, add `src/app/api/cms/media/[id]/route.ts`:

```ts
import { cms } from "@/lib/cms";

export async function GET(_request: Request, { params }: RouteContext<"/api/cms/media/[id]">) {
  return cms.readLocalMedia((await params).id);
}
```

For hosted uploads, set `BLOB_READ_WRITE_TOKEN` for a public Vercel Blob store. If you move a site to another store, preserve the URLs recorded for earlier uploads, including images referenced by publication history. [Image Uploads](image-uploads.md)

In the site renderer, look up the image field's media ID for its stored URL and dimensions. Use the field value for alt text.

```tsx
import type { ImageValue } from "@7ovr/cms";
import { cms } from "@/lib/cms";

export async function Cover({ image }: { image?: ImageValue }) {
  if (!image) return null;
  const [media] = await cms.media([image.id]);
  if (!media) return null;
  return (
    <img
      src={media.url}
      width={media.width}
      height={media.height}
      alt={image.decorative ? "" : image.alt}
    />
  );
}
```
