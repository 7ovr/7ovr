import { defineConfig, createRouteIndex, read, type ContentValues } from "@7ovr/cms";
import { openStore } from "@7ovr/cms/postgres";
import { openEditor } from "@7ovr/cms/editor";
import { renderMarkdown } from "@7ovr/cms/markdown";

const site = defineConfig({
  locales: ["de", "fr"],
  defaultLocale: "de",
  posts: {
    article: {
      title: { type: "text", required: true, localized: true },
      priority: { type: "number" },
      details: { type: "group", fields: { heading: { type: "text", required: true } } },
      faq: { type: "array", fields: { question: { type: "text", required: true } } },
    },
  },
});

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
export { minimal, openEditor };
createRouteIndex(site, []);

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
