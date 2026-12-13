# Publishing and History

## Publish a Translation

Select the language, edit its fields, and choose **Save** for a draft. Open **Preview** to check the saved draft in the site's layout. Choose **Publish** and confirm to make that translation live.

## Shared Fields

Fields with `localized: false` share one value across languages. Use **Publish shared fields** to update that value for every published translation. Publish required shared fields before the first translation.

## Compare and Restore

Open **History** and select a version to see what would change. **Live** identifies the version visitors see. **Restore** copies the selected version into a draft. Review it and publish when ready.

## Unpublish

Select **Unpublish** on a post to take one language offline. Its draft and history stay available. Its URL drops out of the sitemap and the other translations' language links.

Developers can withdraw a fixed page from a server-side maintenance script with `store.unpublish(scope, expectedRevision)`. Refresh the site's caches after the operation.

## Refresh the Live Site

Publishing, unpublishing, or moving an entry to Trash refreshes cached pages and the sitemap. If that refresh fails, use the retry action in the editor. You can reopen the editor and retry later without creating another publication.

For custom refresh handlers, `await store.pendingRefreshToken(scope)` returns `undefined` when no refresh is pending. Check for a token before calling `store.completeRefresh(scope, token)`. Use the token you read before the refresh so a later publication keeps its own pending update.

## Recover an Edit

If two editors save changes to the same draft, the editor keeps independent edits and asks which value to keep where they overlap. If your session expires, sign in again in the same tab to keep your pending edits.
