# Image Uploads

Signed-in editors can upload still JPEG, PNG, or WebP images up to 3 MiB and 16 million pixels. The server decodes each image and stores it as an immutable WebP. Only the editor can see an unpublished upload. Anyone can fetch an image while it is used by a live page or post. Previously downloaded copies cannot be recalled. PostgreSQL records the ID, URL, dimensions, and encoded size. [Local Image Storage](local-development.md)

## Image sizes

The CMS also creates private 480, 960 and 1600 pixel wide WebP files when the source is wider than those sizes. It preserves the aspect ratio and never enlarges a file. Encoding and storing up to three additional files adds upload time and storage usage. They are generated once per upload. The library lists one item only after all writes succeed.

The original keeps its URL. The [responsive image example](local-development.md#responsive-images) shows how the browser selects a size. Requests for unavailable widths return `404`. Existing uploads and migrated legacy files keep their original size.

## Clean up unused uploads

Run maintenance in a trusted server script. The default is a preview and there is no automatic expiration. Choose a retention period that covers unfinished editing work. These examples use 90 days.

```ts
const policy = { olderThanDays: 90, limit: 25 };
const preview = await cms.cleanMedia(policy);
```

Review the count and check your backups. To delete one batch, call `cms.cleanMedia({ ...policy, apply: true })`. Each call checks eligibility again. The policy accepts 1 to 36,500 days and 1 to 100 images per batch. Only new CMS-managed objects in the configured storage backend qualify. Keep the site and its storage together.

Cleanup removes all generated sizes along with the original. Cleanup skips IDs mentioned anywhere in drafts, Trash or publication history. It cannot see references in host code or external sites. Use a separate store for assets managed outside the CMS. A failed storage delete leaves a hidden record that a later batch can retry. If an operation fails, check storage and rerun the preview before retrying. Never expose maintenance as a public route.
