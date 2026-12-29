# Collections

Use `collections` for lists that editors manage and the site renders itself, such as products, team members or opening hours. An item has no public path and no sitemap entry. It has fields, translations, a draft and a published version, and a place in a manual order.

## Define a Collection

Add `collections` to your `createCms` configuration. Each key names one collection and becomes its own section in the editor beside Pages and Posts. Names use letters, digits, `-` and `_`. `pages` and `posts` are reserved.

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

| Option     | Behavior                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `fields`   | The same field types, `localized`, `required`, `label`, `help` and `section` options as pages and posts. `id` is reserved.      |
| `label`    | The names editors see. Without it the section uses the key, such as `Products`, and the button reads **Create Item**.           |
| `rowLabel` | The text field that titles an item in lists. It defaults to `title`, then to the first text field.                              |
| `columns`  | Extra list columns in order. Use `text`, `number`, `date`, `url`, `select`, `checkbox` or `computed` fields from the top level. |

Nothing about a collection is built in. A URL, a price or a promotion switch exists only if you add the field. Fields are shared across languages unless you set `localized: true`. The picture above is localized so each language carries its own alt text.

## Computed Fields

A `computed` field derives its value from other top-level fields of the same item. The formula is data, not a function, because the editor receives the schema as JSON and recalculates the value in the browser while the editor types.

| Operation    | Operands                                                 | Result                                                            |
| ------------ | -------------------------------------------------------- | ----------------------------------------------------------------- |
| `sum`        | `number` fields or numeric computed fields               | A number. Empty operands count as `0`.                            |
| `difference` | At least two numeric operands                            | The first operand minus the rest. Empty operands count as `0`.    |
| `product`    | Numeric operands                                         | A number once every operand has a value.                          |
| `concat`     | `text`, `number`, `date`, `select` or `url`, or computed | The non-empty values joined with `separator`, a space by default. |

Numeric results are rounded to ten decimal places, so `0.1 + 0.2` reads `0.3`. A computed field can use another computed field, but not itself. Computed fields are available in collections only.

The CMS never stores or accepts a computed value. A save that includes one is rejected. The editor shows the value read only, and every read calculates it again from the stored operands.

## Edit Items

Editors open the collection, choose **Create Product**, fill in the fields and use **Save**, **Publish shared fields** and **Publish** exactly as on a page. Each language is published on its own and **Unpublish** takes one language offline. **Delete** moves an item to **Trash**, where it can be restored.

The arrows in the **Order** column move an item up or down. The order applies to every language and takes effect on the site at once. Clear the search, status filter and sorting to reorder.

With `<Admin basePath="/admin" />`, add `src/app/admin/collections/page.tsx` with the same one-line export as [the pages and posts routes](../routing/next-integration.md#give-each-collection-its-own-url). Every collection opens at `/admin/collections?collection=<name>`.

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

Outside Next.js, `openStore(config, url)` offers the same `readCollection` and `readCollectionItem`.

## Seed Items

Create items in the seed script with a fixed UUID. `createCollectionItem` returns the existing item when the ID is already present, so the script can run again. New items go to the end of the order.

```js
const entryId = await store.createCollectionItem(
  "products",
  "7b1d4c5e-3f1a-4f0e-8a6b-0c9d2e4f6a10",
);
const shared = { entryId, locale: null };
if (!(await store.readDraft(shared))) {
  const revision = await store.saveDraft(shared, 0, {
    content: { setup: 8, printing: 38, delivery: 15, promo: true },
    path: null,
  });
  await store.publish(shared, revision);
  const polish = { entryId, locale: "pl" };
  const draft = await store.saveDraft(polish, 0, {
    content: { name: "Koło zębate daszkowe", detail: "Ø 110 × 48 mm" },
    path: null,
  });
  await store.publish(polish, draft);
}
```

Items never have a path. Publish required shared fields before the first translation. Set the order with `store.reorderCollection("products", ids)`.

[Field Labels and Help](../admin/field-presentation.md) / [Upgrade the CMS](../operations/upgrade.md#collections)
