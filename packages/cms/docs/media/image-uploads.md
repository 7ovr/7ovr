# Image Uploads

Signed-in editors can upload still JPEG, PNG, or WebP images up to 3 MiB and 16 million pixels. The server decodes each image and stores it as an immutable WebP. The editor makes a larger photo smaller in the browser before it uploads, with a longest side of 3000 pixels or less, so editors do not need to resize it first. Only the editor can see an unpublished upload. Anyone can fetch an image while it is used by a live page or post. Previously downloaded copies cannot be recalled. PostgreSQL records the ID, URL, dimensions, and encoded size. [Local Image Storage](local-development.md)

## Image sizes

The CMS also creates private 480, 960 and 1600 pixel wide WebP files when the source is wider than those sizes. It preserves the aspect ratio and never enlarges a file. Encoding and storing up to three additional files adds upload time and storage usage. They are generated once per upload. The library lists one item only after all writes succeed.

The original keeps its URL. The [responsive image example](local-development.md#responsive-images) shows how the browser selects a size. Requests for unavailable widths return `404`. Existing uploads and migrated legacy files keep their original size.

## Delete an image

Editors can delete an image in the image library with its bin button. The CMS removes the original, its resized files and the database record. It does not wait for a retention period.

It refuses, and says why, while the image is mentioned in a saved draft, live content, Trash or History. An image that was published once stays, because an earlier version can be restored. Unsaved edits are not checked, except that the field you opened the library from is cleared.

## Clean up unused uploads

Run cleanup from a trusted server script. There is no automatic expiration. Choose a retention period that covers unfinished editing work. Verify your backups and confirm that the database and storage belong to the same site.

**Check outside references before deleting.** The CMS protects IDs mentioned in saved drafts, Trash, live and historical versions, and active media transfers. It cannot see references in host code, external sites or unsaved browser edits. Use separate storage for assets managed outside the CMS.

### Preview a Batch

```ts
const policy = { olderThanDays: 90, limit: 25 };
const preview = await cms.cleanMedia({ ...policy, includeCandidates: true });
console.table(preview.candidates);
```

The preview makes no changes. It returns `matched`, `deleted: 0` and up to `limit` candidates, oldest first. Use `olderThanDays` from 1 to 36,500 and a batch limit from 1 to 100. The limit defaults to 25.

| Field                      | Meaning                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`, `filename`           | Immutable media ID and original upload name, if recorded. Keep the report private.                       |
| `ageDays`                  | Complete 24-hour periods since the CMS created the record.                                               |
| `width`, `height`, `bytes` | Recorded dimensions and encoded byte count for the original WebP. The byte count excludes resized files. |
| `variantWidths`            | Intended resized widths. Individual files may be missing after an interruption.                          |
| `hidden`                   | The upload is unavailable in the library. It may be an unfinished upload or a previous cleanup attempt.  |

### Apply a Reviewed Selection

Save the preview with the policy and select IDs from that preview. The server trusts the caller to identify which IDs were reviewed. Pass the selected IDs explicitly, even when the selection is empty.

```ts
async function deleteReviewed(reviewedIds: readonly string[]) {
  const candidates = new Set(preview.candidates.map((item) => item.id));
  if (reviewedIds.some((id) => !candidates.has(id))) {
    throw new Error("Select only IDs from the reviewed batch");
  }
  return cms.cleanMedia({ ...policy, apply: true, reviewedIds });
}
```

Use unique lowercase IDs as returned by the preview. An empty array deletes nothing. Invalid selections and selections larger than the batch limit are rejected. The CMS checks the selected IDs again under a row lock before removing the original and its variants. It never fills the batch with other uploads.

`matched` counts eligible records at the start of the call. `deleted` counts completed deletions. Inspect `deletedIds` and `skippedIds` to reconcile the selection. Missing, busy or newly ineligible IDs can be skipped. If storage fails, the call throws. Earlier deletions remain complete and the failed record stays hidden. Review again and retry the affected IDs.

### Existing Scripts

`cms.cleanMedia(policy)` still previews counts only. **Omitting `reviewedIds` from a call with `apply: true` still deletes the next eligible batch.** Both legacy calls return only `matched` and `deleted`. Use the explicit selection workflow whenever a person reviews candidates.

## Find an Image

Run `cms-migrate` before updating the editor. The image library adds a separate fingerprint table for new uploads. Identical encoded WebP files are marked as duplicates. Existing uploads remain usable without backfilling. Uploads keep separate immutable URLs, permissions and cleanup decisions. To reuse an image, choose it in the library.

Filter by orientation or duplicates, search filenames and check the encoded size and dimensions. **Where used** checks up to 50 current draft, published and Trash references on demand. Older history, removed models and locales, external references and unsaved browser edits are outside this list. Always use the cleanup preview for deletion decisions.

Use `{ type: "image", recommendedWidth: 1440, aspectRatio: 16 / 9 }` to suggest dimensions. The library and selected field flag smaller widths and ratios that differ by more than two percent. These hints never crop or block an upload.
