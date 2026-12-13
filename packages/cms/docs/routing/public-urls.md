# Public URLs and SEO

## Public Path Uniqueness

The CMS validates the final public URL across pages, posts, reserved host paths, and locale prefixes. List host-owned routes and asset prefixes in `reservedPaths`.

## Renamed Slugs

Publishing a new slug records the previous URL in the same transaction. Old URLs redirect directly to the current URL with status 308. A later publication at an old URL takes ownership of that address.

## Published SEO Links

Each published translation has an absolute, self-referencing canonical URL. Language alternates follow the entry's published translations. The default language also appears as `x-default` when published. The sitemap uses the same published routes.
