import {
  defineFields,
  type ModelName,
  type PublishedContent,
  defineConfig,
  createRouteIndex,
  read,
  type ContentValues,
  type CollectionItem,
  type CollectionName,
} from "@7ovr/cms";
import { openStore } from "@7ovr/cms/postgres";
import { openEditor } from "@7ovr/cms/editor";
import { renderMarkdown } from "@7ovr/cms/markdown";

const meta = defineFields({
  category: { type: "select", options: [{ label: "Update", value: "update" }] },
});
const site = defineConfig({
  locales: ["de", "fr"],
  defaultLocale: "de",
  posts: {
    article: {
      ...meta,
      title: { type: "text", required: true, localized: true },
      priority: { type: "number" },
      details: { type: "group", fields: { heading: { type: "text", required: true } } },
      faq: { type: "array", fields: { question: { type: "text", required: true } } },
    },
  },
});

const shop = defineConfig({
  locales: ["de"],
  defaultLocale: "de",
  collections: {
    products: {
      fields: {
        name: { type: "text", required: true, localized: true },
        setup: { type: "number" },
        price: { type: "computed", operation: "sum", operands: ["setup"] },
        caption: { type: "computed", operation: "concat", operands: ["name"] },
      },
    },
  },
});
type Product = CollectionItem<typeof shop, "products">;
export const product: Product = { id: "1", name: "Zahnrad", price: 8 };
export type RejectsMissingPrice = AssertFalse<
  { id: string; name: string } extends Product ? true : false
>;
export type RejectsTextPrice = AssertFalse<
  { id: string; name: string; price: string } extends Product ? true : false
>;
export type RejectsUnknownCollection = AssertFalse<
  "missing" extends CollectionName<typeof shop> ? true : false
>;

type Article = ContentValues<typeof site.posts.article>;
const minimal: Article = { title: "Titel" };
type AssertFalse<Value extends false> = Value;
export type RejectsMissingTitle = AssertFalse<{} extends Article ? true : false>;
export type RejectsUnknownRowField = AssertFalse<
  "answer" extends keyof NonNullable<Article["faq"]>[number] ? true : false
>;
export type RejectsTextPriority = AssertFalse<
  { title: string; priority: string } extends Article ? true : false
>;
export type RejectsUnknownCategory = AssertFalse<
  { title: string; category: "missing" } extends PublishedContent<typeof site, "posts.article">
    ? true
    : false
>;
export type RejectsUnknownModel = AssertFalse<
  "posts.missing" extends ModelName<typeof site> ? true : false
>;
export { minimal, openEditor };
const routes = createRouteIndex(site, []);
type Resolution = ReturnType<typeof routes.resolve>;
export type RejectsRedirectWithoutLocation = AssertFalse<
  { status: 308 } extends Resolution ? true : false
>;
type RefreshToken = Awaited<ReturnType<ReturnType<typeof openStore>["pendingRefreshToken"]>>;
export type RequiresTokenCheck = AssertFalse<RefreshToken extends string ? true : false>;
export type RejectsInvalidToken = AssertFalse<number extends RefreshToken ? true : false>;

export async function checkModelRead(url: string) {
  const store = openStore(site, url);
  const result = await read("/article", {
    store,
    origin: "https://example.com",
    model: "posts.article",
  });
  if (result.status !== 200) return;
  const title: string = result.content.title;
  const priority: number | undefined = result.content.priority;
  const heading: string | undefined = result.content.details?.heading;
  const questions: { id: string; question: string }[] | undefined = result.content.faq;
  const html: string = renderMarkdown(title);
  return { title, priority, heading, questions, html };
}

type EditorInput = Parameters<typeof openEditor>[1];
type Pool = Exclude<Parameters<typeof openStore>[1], string>;
export type RejectsConflictingSources = AssertFalse<
  {
    origin: string;
    secret: string;
    passwordHash: string;
    pool: Pool;
    databaseUrl: string;
  } extends EditorInput
    ? true
    : false
>;
export function withSharedPool(pool: Pool, origin: string, passwordHash: string, secret: string) {
  return {
    store: openStore(site, pool),
    editor: openEditor(site, { pool, origin, passwordHash, secret }),
  };
}
