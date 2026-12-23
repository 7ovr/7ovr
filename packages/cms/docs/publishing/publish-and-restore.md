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

### Optional refresh recovery

The site developer can enable the option with `createCms(site, { draftRecovery: true })` or the same option on `openEditor`. It is off by default. Keep the CMS auth route available for POST requests and exclude it from caches and response logging.

Select **Recover edits after a refresh** in the document. You can continue editing and saving while it turns on. Wait for confirmation before refreshing. If a check times out, dismiss the warning and try enabling it again, or use **Retry** when a copy is already waiting. The option applies to this tab, entry, content language and shared fields. After refreshing, choose **Restore** to review changes against the latest saved draft, or **Discard** to keep the saved version. **Save** and **Publish** remain manual. Preview still shows the saved draft.

The editor prepares an encrypted copy in memory and uses session storage when the page unloads. The copy expires 15 minutes after the last edit or when the sign-in ends, whichever comes first. The CMS checks the active sign-in again on Restore. A new sign-in, even with the same site password, cannot restore an older session's copy. If your session expires with the editor still open, sign in again in that tab and select recovery again.

If the editor opens but cannot check a recovery copy because of a connection or server problem, choose **Retry** or **Discard**. Retrying keeps the original expiry time.

If the browser shows its own error page during a refresh, it may lose the marker that identifies the tab. When the editor opens again, it discards a copy it cannot verify and explains why. If the session ends before you restore a copy, the editor discards it. Sign in again on the same screen to see the notice. Refreshing or leaving the sign-in screen clears the notice.

You can recover across changes to labels and help text. An expired copy, a different sign-in or an incompatible field change prevents recovery. The editor will tell you when a copy cannot be used.

**Save changes in every CMS tab before signing out.** On sites with refresh recovery enabled, signing out of the CMS or a panel sharing its sign-in clears recovery and discards unsaved edits in other open CMS tabs, even where the checkbox was off. Anyone using the still-signed-in tab can restore edits. Sign out before handing over a device.

Save before leaving. Recovery depends on browser storage and encryption. Closing the tab, a crash, refreshing during encryption, unresolved conflicts or a copy over 1 MiB including the original draft can leave changes unrecoverable. Unsaved image references do not prevent media cleanup. Replace or remove unavailable images before saving.
