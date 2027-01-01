# Field Labels and Help

Use `label` for the name editors see and `help` for a short instruction. Keep the field key stable because it identifies the stored value. Put literal values in backticks, as in ``help: "Enter the date as `YYYY-MM-DD`."``.

Use `fieldTranslations` for model names, field labels, nested fields, sections, option labels and help. Each key matches the displayed wording. For a model, use its generated name, such as `Article` for `article` or `News item` for `newsItem`.

```tsx
<Admin
  fieldTranslations={{
    pl: {
      Article: "Artykuł",
      Headline: "Nagłówek",
      Byline: "Autorstwo",
      "Author name": "Imię i nazwisko autora",
      "Use the full name.": "Podaj pełne imię i nazwisko.",
    },
  }}
/>
```

The interface language determines the displayed labels. Missing translations fall back to the original wording. Switching the interface language preserves the content language, unsaved values, field keys and stored option values. The same model translation appears in the Create Post menu, list, untitled fallback and publication details. Names supplied by `pageNames` still take priority for pages.

| Field      | Editor and site behavior                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `text`     | `multiline: true` renders a textarea and `multiline: false` renders a single line. Set `format: "markdown"` for formatted content. |
| `number`   | Stores a number.                                                                                                                   |
| `checkbox` | Stores a boolean.                                                                                                                  |
| `date`     | Stores a calendar date such as `2026-11-05` without a time zone.                                                                   |
| `select`   | Displays each option's `label` and stores its stable `value`.                                                                      |
| `url`      | Stores the entered domain, path, or fragment. Render with `urlHref(value)` from `@7ovr/cms` to add HTTPS to bare domains.          |
| `computed` | Shows a value derived from other fields. Collections only. [Computed Fields](../publishing/collections.md#computed-fields)         |
| `image`    | Stores a media `id`, `alt` text, and an optional `decorative` flag. [Image Alt Text](../media/image-alt-text.md)                   |

## Render Markdown

Markdown fields store Markdown source. The toolbar supports headings, bold, italic, quotes, lists, and links. Use **Insert table** or paste a pipe table with a header and delimiter row. Tab and Shift+Tab move between cells, Enter moves down or adds a row, and Ctrl+Enter or Cmd+Enter continues below the table.

Render the field in a Server Component and style the resulting HTML in your site.

```tsx
import { renderMarkdown } from "@7ovr/cms/markdown";

export function ArticleBody({ source }: { source: string }) {
  return <article dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />;
}
```

The renderer uses the editor's CommonMark settings, supports pipe tables and escapes raw HTML. A standalone YouTube URL or link embeds a player from `www.youtube-nocookie.com`. Links in sentences stay inline. For a custom player, use `youtubeEmbedUrl` from `@7ovr/cms`.

## Nested Fields

A `group` stores a fixed object. An `array` lets editors add, remove, and reorder rows. Set `localized` and `section` on the top-level field. Children inherit them. Use `rowLabel` to title a collapsible group or row from a child text value. Give seeded rows stable UUIDs in `id`.

```ts
questions: {
  type: "array",
  localized: true,
  maxRows: 12,
  rowLabel: "question",
  fields: {
    question: { type: "text", required: true },
    answer: { type: "text", multiline: true },
  },
},
```

## Links to Pages and Posts

Use `{ type: "link" }` to pick a published page or post by title or path in the editing language. The stable reference follows the target's current published URL. Resolve it with `await cms.linkHref(value, locale)` and omit the link if it returns `undefined`. Typed URLs still work. Set `localized: true` to choose different destinations by language.

## Find and Reuse Content

Use **Find field** in the document header to jump to a field by its label, section or row caption. The editor opens the corresponding tab, section and nested rows. **Duplicate** creates new row identities while keeping references to images. **Expand all** and **Collapse all** apply to the current list. **Undo removal** restores removed items in reverse order until the draft is saved, discarded or replaced. It cannot exceed the configured row limit.

For text fields set `recommendedLength: 60` for guidance or `maxLength: 80` for a publication limit. Both count Unicode code points in the source, including Markdown syntax. The limit also applies to nested fields. Longer drafts remain editable and existing published pages stay readable.

For number fields set `min: 0` to refuse lower numbers at publication. Editors see the minimum under the field. Drafts and existing published pages with a lower number stay readable.

## Choose Language Flags

The pages and posts lists show a flag for each site language. English uses the British flag and Polish uses the Polish flag. Any other language shows its code. A faded flag marks a language that is not published. The info button beside the flags lists every language with its status.

A language is not a country, so pick the flag your client expects. Pass an image address for each language code with `languageFlags`.

```tsx
<Admin languageFlags={{ en: "/flags/us.svg", de: "/flags/de.svg" }} />
```
