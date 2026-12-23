import type { MediaCleanup, MediaCleanupCandidate } from "@7ovr/cms/editor";
import { createCms } from "@7ovr/cms/next";

export const cms = createCms({
  locales: ["en"],
  defaultLocale: "en",
  hostPages: ["footer"],
  pages: {
    footer: { company: { type: "text", localized: true, required: true } },
    homepage: { title: { type: "text", required: true } },
  },
  posts: { article: { priority: { type: "number" } } },
});

export async function checkFields() {
  const srcSet: string | undefined = (await cms.media([]))[0]?.srcSet;
  const page = await cms.read(Promise.resolve({ cmsPath: ["pl"] }), "pages", "homepage");
  const post = await cms.read("/blog/hello", "posts", "article");
  const legacy = await cms.read("/", "pages.homepage");
  const title: string = page.content.title;
  const priority: number | undefined = post.content.priority;
  const legacyTitle: string = legacy.content.title;
  const footer = await cms.readHostPage("footer", "en");
  const company: string | undefined = footer?.company;
  const homeTitle: string | undefined = (await cms.readPage("homepage", "en"))?.title;
  const sharedCompany: string | undefined = (await cms.readPage("footer", "en"))?.company;
  const path: string | undefined = await cms.pathFor("homepage", "en");
  const resolved = await cms.resolve("/");
  const firstPublishedAt: Date = post.firstPublishedAt;
  const publishedAt: Date = resolved.publishedAt;
  const headline: string | undefined =
    resolved.model === "homepage" ? resolved.content.title : undefined;
  return {
    srcSet,
    title,
    priority,
    legacyTitle,
    company,
    headline,
    homeTitle,
    sharedCompany,
    path,
    firstPublishedAt,
    publishedAt,
  };
}

export function withSharedPool(pool: import("@7ovr/core/postgres").Pool) {
  return createCms(cms.config, { pool });
}

type AuthorizeMethod = Parameters<typeof cms.authorizeAdmin>[1];
type Assert<Value extends true> = Value;
export type RejectsUnknownMethod = Assert<"PUT" extends AuthorizeMethod ? false : true>;

export async function checkCleanup(reviewedIds: readonly string[], apply: boolean) {
  const policy = { olderThanDays: 90, limit: 25 };
  const counts: { matched: number; deleted: number } = await cms.cleanMedia({ ...policy, apply });
  const preview = await cms.cleanMedia({ ...policy, includeCandidates: true });
  const candidates: MediaCleanupCandidate[] = preview.candidates;
  const result = await cms.cleanMedia({ ...policy, apply: true, reviewedIds });
  const skipped: string[] = result.skippedIds;
  return { counts, candidates, skipped, deleted: result.deletedIds };
}

export type RejectsDestructivePreview = Assert<
  { olderThanDays: 1; includeCandidates: true; apply: true } extends MediaCleanup ? false : true
>;
export type RejectsImplicitApply = Assert<
  { olderThanDays: 1; reviewedIds: string[] } extends MediaCleanup ? false : true
>;
