# Languages

Set `locales` to the languages your site supports and choose one as `defaultLocale`. For an English and Polish site, use `locales: ["en", "pl"]` and `defaultLocale: "en"`. Use a unique canonical language code for each translation.

## Language Prefixes

By default the English homepage lives at `/` and Polish at `/pl`. Set `prefixDefaultLocale: true` to give English its own `/en` URL too. Once the English homepage is published, `/` temporarily redirects to it. When changing the default or prefix on a live site, [review the route changes](../routing/configuration-changes.md) before deployment.

## Missing Translations

Save and publish each language independently. A translation stays private until you publish it. Its public URL returns 404, and it appears in the sitemap and language alternates only after publication.
