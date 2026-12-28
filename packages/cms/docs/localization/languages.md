# Languages

Set `locales` to the languages your site supports and choose one as `defaultLocale`. For an English and Polish site, use `locales: ["en", "pl"]` and `defaultLocale: "en"`. Use a unique canonical language code for each translation.

## Language Prefixes

By default the English homepage lives at `/` and Polish at `/pl`. Set `prefixDefaultLocale: true` to give English its own `/en` URL too. Once the English homepage is published, `/` temporarily redirects to it. When changing the default or prefix on a live site, [review the route changes](../routing/configuration-changes.md) before deployment.

## Reading Translation Status

Pages and Posts list every configured language. Open the language selector in a document to check another translation before switching. The badges describe saved revisions. The editor reports unsaved changes separately.

| Status            | What visitors see                                                                    |
| ----------------- | ------------------------------------------------------------------------------------ |
| Not started       | No translation has been saved.                                                       |
| Draft             | The translation is private. This includes translations taken offline with Unpublish. |
| Published         | Visitors see the current saved revision.                                             |
| Published + draft | Visitors see the previous publication. A newer draft is ready to review.             |

The publication count includes only languages with a saved revision. If Polish is live and English has never been started, the post is published. Saving an English draft changes the summary to **1 of 2 live**. Editing Polish does not mark English as outdated. In the list, each language shows its code and a status icon. Hover over or select the badge to see the full names and statuses. Pending shared fields appear there separately because publishing them affects all live translations.

## Filter Pages and Posts

Choose a content language, then filter by translation status. **Missing translation** finds entries with no draft in that language. **Draft** shows private translations, including those taken offline. **Published** includes all live translations. **Unpublished changes** finds live translations with pending edits in that language or in shared fields. On single-language sites, use **Not started** to find entries without a draft.

Search and sorting work within the filtered results. Opening an entry takes you to the chosen language. Choose **All** to remove the status filter.

## Missing Translations

Save and publish each language independently. A translation stays private until you publish it. Its public URL returns 404, and it appears in the sitemap and language alternates only after publication.

## Compare Translations

Open **Compare translations** in Publication details. Pick another saved language of the same entry. The panel loads its saved fields on demand. **Copy to empty fields** starts a translation or fills gaps without overwriting existing top-level values. The panel skips incompatible values, such as a removed choice or a list that exceeds the new row limit. It identifies which fields need a new value. To replace a field, use **Copy field** and confirm. Review links, images and alt text. The path and shared values stay unchanged. Save and publish manually.

The count measures populated fields against nonempty source fields. It cannot verify the language or quality of the translation. A warning compares the saved source with its last publication at the time the target went live. If no such source publication exists, the current source is new. Reopen the panel to refresh it.
