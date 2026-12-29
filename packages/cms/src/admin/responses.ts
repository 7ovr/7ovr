import { z } from "zod";
import { defineConfig, type ContentObject, type SiteConfig } from "@/schema";
import type { Catalog } from "@/admin/client";

const revision = z.int().nonnegative();
const text = z.string().nullable();
const content: z.ZodType<ContentObject> = z.lazy(() =>
  z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), content, z.array(content)])),
);
const snapshot = z.object({ content, path: text });
const draft = snapshot.extend({ revision });

const site = z.custom<SiteConfig>((input) => {
  try {
    // Reuse the recursive field and locale checks from the server.
    defineConfig(input as SiteConfig);
    return true;
  } catch {
    return false;
  }
});
const catalog = z.object({
  publicOrigin: z
    .url({ protocol: /^https?$/ })
    .refine((value) => new URL(value).origin === value)
    .optional(),
  draftRecovery: z.boolean().optional(),
  site,
  entries: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["pages", "posts", "collections"]),
      model: z.string(),
      scope: text,
      title: text,
      path: text,
      revision: revision.nullable(),
      liveRevision: revision.nullable(),
      publicPath: text,
    }),
  ),
  pendingRefreshes: z.array(z.object({ entryId: z.string(), locale: text, title: z.string() })),
}) satisfies z.ZodType<Catalog>;

const media = z.object({
  width: z.number().optional(),
  height: z.number().optional(),
  bytes: z.number().optional(),
  url: z.string().min(1),
  srcSet: z.string().optional(),
});
const image = media.extend({
  duplicate: z.boolean().optional(),
  id: z.string(),
  filename: text,
  width: z.int().positive(),
  height: z.int().positive(),
});
const trashed = z.object({ id: z.string(), title: z.string() });

export const responses = {
  catalog,
  translation: z.object({ content, changed: z.boolean() }),
  revision,
  saved: z.union([
    revision,
    z.object({ revision, liveRevision: revision.nullable(), publicPath: text }),
  ]),
  draft: draft.nullable(),
  preview: snapshot.nullable(),
  publication: z.object({
    translation: draft.nullable(),
    shared: draft.nullable(),
    locales: z.array(z.string()),
    targets: z.array(z.object({ id: z.string(), locale: z.string() })),
  }),
  history: z.array(
    draft.extend({ publishedAt: z.iso.datetime().transform((value) => new Date(value)) }),
  ),
  published: z.union([revision, z.object({ revision, refreshPending: z.literal(true) })]),
  deleted: z.object({ refreshPending: z.boolean() }),
  created: z.uuid(),
  uploaded: z.object({ id: z.uuid(), duplicate: z.boolean().optional() }),
  usage: z.object({
    items: z.array(
      z.object({
        entryId: z.uuid(),
        title: z.string(),
        scope: z.string(),
        status: z.enum(["draft", "live", "trash"]),
      }),
    ),
    more: z.boolean(),
  }),
  media,
  images: z.object({ items: z.array(image), more: z.boolean() }),
  trash: z.object({ items: z.array(trashed), more: z.boolean() }),
  items: z.object({
    items: z.array(z.object({ id: z.string(), values: z.record(z.string(), z.unknown()) })),
  }),
  signedIn: z.object({ signedIn: z.literal(true) }),
  signedOut: z.object({ success: z.literal(true) }),
  done: z.null(),
};
