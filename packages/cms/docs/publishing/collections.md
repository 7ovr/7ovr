# Collections

Use `collections` for lists that editors manage and the site renders itself, such as products, team members or opening hours. An item has no public path and no sitemap entry. It has fields, translations, a draft and a published version, and a place in a manual order.

## Define a Collection

Add `collections` to your `createCms` configuration. Each key names one collection and becomes its own section in the editor beside Pages and Posts. Names start with a letter and use letters, digits, `-` and `_`. `pages` and `posts` are reserved.

```ts
collections: {
  products: {
    label: { singular: "Product", plural: "Products" },
    rowLabel: "name",
    columns: ["price", "seller", "promo"],
    fields: {
      name: { type: "text", localized: true, required: true },
      detail: { type: "text", localized: true },
      picture: { type: "image", localized: true },
      setup: { type: "number", required: true },
      printing: { type: "number", required: true },
      delivery: { type: "number" },
      price: {
        type: "computed",
        operation: "sum",
        operands: ["setup", "printing", "delivery"],
        label: "Full price",
      },
      colours: { type: "checkbox" },
      url: { type: "url", label: "Sale URL" },
      seller: { type: "text" },
      promo: { type: "checkbox", label: "Promoted" },
    },
  },
},
```

| Option     | Behavior                                                                                                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fields`   | The same field types, `localized`, `required`, `label`, `help` and `section` options as pages and posts. `id` is reserved.                                                                                           |
| `label`    | The names editors see. Without it the section uses the key, such as `Products`, and the button reads **Create Item**.                                                                                                |
| `rowLabel` | The stored `text` field that titles an item in lists and in Trash. It defaults to `title`, then to the first text field.                                                                                             |
| `columns`  | Extra list columns in order. Use `text`, `number`, `date`, `url`, `select`, `checkbox` or `computed` fields from the top level. They replace the **Publication** column, because **Languages** shows the same state. |

Nothing about a collection is built in. A URL, a price or a promotion switch exists only if you add the field. Fields are shared across languages unless you set `localized: true`. The picture above is localized so each language carries its own alt text.

## Computed Fields

A `computed` field derives its value from other top-level fields of the same item. The formula is data, not a function, because the editor receives the schema as JSON and recalculates the value in the browser while the editor types.

| Operation    | Operands                                                 | Result                                                            |
| ------------ | -------------------------------------------------------- | ----------------------------------------------------------------- |
| `sum`        | `number` fields or numeric computed fields               | A number. Empty operands count as `0`.                            |
| `difference` | At least two numeric operands                            | The first operand minus the rest. Empty operands count as `0`.    |
| `product`    | Numeric operands                                         | A number once every operand has a value.                          |
| `concat`     | `text`, `number`, `date`, `select` or `url`, or computed | The non-empty values joined with `separator`, a space by default. |

Numeric results are rounded to ten decimal places, so `0.1 + 0.2` reads `0.3`, and each step of a calculation that passes the number range stays at the largest number. `concat` joins the stored value of a `select`, not its label. A computed field can use another computed field, but not itself. Computed fields are available in collections only.

The editor shows a computed field with the language fields when any operand is localized, and with the shared fields otherwise.

The CMS never stores or accepts a computed value. A save that includes one is rejected. The editor shows the value read only, and every read calculates it again from the stored operands. When you turn a stored field into a computed field under the same key, the old stored values are ignored and disappear from each item with its next save.

## Edit Items

Editors open the collection, choose **Create Product**, fill in the fields and use **Save**, **Publish shared fields** and **Publish** exactly as on a page. Each language is published on its own and **Unpublish** takes one language offline. **Delete** moves an item to **Trash**, where it can be restored.

The arrows in the **Order** column move an item up or down. The order applies to every language and takes effect on the site at once. Clear the search, status filter and sorting to reorder. When another editor changed the order in the meantime, the move is refused and the list reloads. A restored item returns to the end of the order. The arrows work for collections of up to 10,000 items.

With `<Admin basePath="/admin" />`, add `src/app/admin/collections/page.tsx` with the same one-line export as [the pages and posts routes](../routing/next-integration.md#give-each-collection-its-own-url). Every collection opens at `/admin/collections?collection=<name>`.

## Link From Other Panels

The CMS sidebar lists every collection by itself. The CRM and Analytics don't load the CMS schema, so list your collections in `CollectionLinks` on their pages, in the order the sidebar should use.

```tsx
<CollectionLinks collections={["pages", "posts", { name: "products", label: "Products" }]} />
```

Set `label` to the collection's `label.plural`. Without it the link uses the key, such as `Products`. Leave out `"posts"` when the site has none. To translate a label, pass the same `fieldTranslations` as on the CMS `<Admin />`.

## Read Items

`cms.readCollection(name, locale)` returns the items published in that language, in their manual order. Each item has its `id`, its fields and its computed values, typed from the schema. `cms.readCollectionItem(name, id, locale)` returns one item or `null`.

```tsx
import { cms } from "@/lib/cms";

export async function Products({ locale }: { locale: string }) {
  const products = await cms.readCollection("products", locale);
  const promoted = products.find((product) => product.promo);
  return (
    <table>
      <tbody>
        {products.map((product) => (
          <tr key={product.id}>
            <td>{product.name}</td>
            <td>{product.price}</td>
            <td>{product === promoted ? "Promoted" : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

Resolve pictures with `cms.media(ids)` as for [page images](../media/local-development.md#responsive-images). With Cache Components, wrap the call in the [Cached Page Reader](../routing/next-integration.md#cache-components) pattern. Publishing, unpublishing, deleting and reordering refresh the same caches as a page publication. Saving a draft does not, because drafts never reach the site. With `publicationCache`, each collection and language is one cached read.

A published item that no longer fits the schema, such as one without a newly required field, is left out of `readCollection` and logged with `console.error` until it is republished. The other items stay on the site. `readCollectionItem` throws for such an item, as a page read does. Run `npx cms-routes <config-file>` before deploying a schema change to find such items.

Outside Next.js, `openStore(config, url)` offers the same `readCollection` and `readCollectionItem`.

## Seed Items

Create items in the seed script with a fixed version 4 UUID, such as one from `crypto.randomUUID()`. `createCollectionItem` returns the existing ID when the item is already present, and `null` when an editor moved it to Trash, so the script can run again. New items go to the end of the order, so create them in the order you want.

```js
const entryId = await store.createCollectionItem(
  "products",
  "7b1d4c5e-3f1a-4f0e-8a6b-0c9d2e4f6a10",
);
if (entryId) {
  const scopes = [
    [null, { setup: 8, printing: 38, delivery: 15, promo: true }],
    ["pl", { name: "Koło zębate daszkowe", detail: "Ø 110 × 48 mm" }],
  ];
  for (const [locale, content] of scopes) {
    const scope = { entryId, locale };
    if (await store.readDraft(scope)) continue;
    const revision = await store.saveDraft(scope, 0, { content, path: null });
    await store.publish(scope, revision);
  }
}
```

Items never have a path. Publish required shared fields before the first translation. The script fills only a scope that has no draft, so it never overwrites or publishes an editor's work. A run that stops between a save and its publish leaves that draft for an editor to publish.

`store.reorderCollection("products", ids)` puts the listed items first and replaces the editors' order, so do not call it on every seed run.

[Field Labels and Help](../admin/field-presentation.md) / [Upgrade the CMS](../operations/upgrade.md#collections)
