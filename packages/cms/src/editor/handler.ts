import type { AuthorizeAdmin } from "@7ovr/core/auth";
import {
  BodyTimeoutError,
  BodyTooLargeError,
  readBody,
  privateJson as json,
} from "@7ovr/core/security";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { OrderConflict, RevisionConflict, type openStore } from "@/postgres/index";
import { collectionRowLabel, type Fields, type SiteConfig } from "@/schema";
import type { Scope, Snapshot } from "@/postgres/index";
import { ImageInUse } from "@/editor/media";
import { EditorAccessError, type EditorOptions } from "@/editor/options";

const scope = z.object({ entryId: z.uuid(), locale: z.string().min(1).nullable() });
const revision = z.number().int().nonnegative();
const operation = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("searchImages"),
    filter: z.enum(["all", "landscape", "portrait", "square", "duplicates"]).optional(),
    query: z.string().max(255),
    offset: z.int().min(0).max(2147483647),
  }),
  z.object({ operation: z.literal("deleteImage"), id: z.uuid() }),
  z.object({ operation: z.literal("deletePage"), entryId: z.uuid() }),
  z.object({ operation: z.literal("deletePost"), entryId: z.uuid() }),
  z.object({ operation: z.literal("recoverPost"), entryId: z.uuid() }),
  z.object({ operation: z.literal("deleteItem"), entryId: z.uuid() }),
  z.object({ operation: z.literal("recoverItem"), entryId: z.uuid() }),
  z.object({
    operation: z.literal("reorder"),
    collection: z.string().min(1),
    ids: z.array(z.uuid()).min(1).max(10000),
    expected: z.array(z.uuid()).max(10000),
  }),
  z.object({
    operation: z.literal("create"),
    kind: z.enum(["pages", "posts", "collections"]),
    model: z.string(),
  }),
  z.object({
    operation: z.literal("save"),
    includePublication: z.boolean().optional(),
    create: z.object({ kind: z.enum(["posts", "collections"]), model: z.string() }).optional(),
    scope,
    revision,
    snapshot: z.object({ path: z.string().nullable(), content: z.record(z.string(), z.unknown()) }),
  }),
  z.object({
    operation: z.literal("publish"),
    scope,
    revision,
    review: z
      .object({ sharedRevision: revision.nullable(), locales: z.array(z.string()) })
      .optional(),
  }),
  z.object({ operation: z.literal("unpublish"), scope, revision }),
  z.object({ operation: z.literal("refresh"), scope }),
  z.object({ operation: z.literal("restore"), scope, revision, publication: revision }),
]);

function definitions(group: SiteConfig["pages"]) {
  return Object.fromEntries(
    Object.entries(group ?? {}).map(([name, fields]) => [name, fieldDefinitions(fields)]),
  );
}
function collectionDefinitions(collections: SiteConfig["collections"]) {
  return Object.fromEntries(
    Object.entries(collections ?? {}).map(([name, definition]) => [
      name,
      {
        label: definition.label && {
          singular: definition.label.singular,
          plural: definition.label.plural,
        },
        rowLabel: definition.rowLabel,
        columns: definition.columns,
        fields: fieldDefinitions(definition.fields),
      },
    ]),
  );
}
function fieldDefinitions(fields: Fields): Fields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => {
      const { type, localized, required, section, label, help, multiline } = field;
      const common = { localized, required, section, label, help, multiline };
      if (type === "image")
        return [
          key,
          {
            ...common,
            type,
            recommendedWidth: field.recommendedWidth,
            aspectRatio: field.aspectRatio,
          },
        ];
      if (type === "text")
        return [
          key,
          {
            ...common,
            type,
            format: field.format,
            maxLength: field.maxLength,
            recommendedLength: field.recommendedLength,
          },
        ];
      if (type === "number") return [key, { ...common, type, min: field.min }];
      if (type === "select") return [key, { ...common, type, options: field.options }];
      if (type === "computed")
        return [
          key,
          field.operation === "concat"
            ? {
                localized,
                section,
                label,
                help,
                type,
                operation: field.operation,
                operands: field.operands,
                separator: field.separator,
              }
            : {
                localized,
                section,
                label,
                help,
                type,
                operation: field.operation,
                operands: field.operands,
              },
        ];
      if (type === "group" || type === "array") {
        const nested = {
          ...common,
          fields: fieldDefinitions(field.fields),
          rowLabel: field.rowLabel,
        };
        return [
          key,
          type === "array"
            ? { ...nested, type, minRows: field.minRows, maxRows: field.maxRows }
            : { ...nested, type },
        ];
      }
      return [key, { ...common, type }];
    }),
  );
}

export async function unpublishPost(
  store: ReturnType<typeof openStore>,
  scope: Scope,
  revision: number,
  refreshToken?: string,
) {
  const kind = (await store.readPublishedDocument(scope))?.kind;
  if (kind !== "posts" && kind !== "collections") throw new EditorAccessError(403);
  return store.unpublish(scope, revision, refreshToken);
}

export function createAdminHandler(
  config: SiteConfig,
  store: ReturnType<typeof openStore>,
  authorize: AuthorizeAdmin,
  upload: (request: Request) => Promise<unknown>,
  onPublished?: EditorOptions["onPublished"],
  draftRecovery = false,
  publicOrigin?: string,
  removeImage?: (id: string) => Promise<void>,
) {
  async function refresh(scope: Scope, token?: string) {
    try {
      if (token && !onPublished) return false;
      await onPublished?.(scope);
      if (token) await store.completeRefresh(scope, token);
      return true;
    } catch {
      console.error("CMS publication cache refresh failed", {
        entryId: scope.entryId,
        locale: scope.locale,
      });
      return false;
    }
  }
  return async function handler(request: Request): Promise<Response> {
    try {
      if (request.method !== "GET" && request.method !== "POST")
        return json({ error: "Method not allowed" }, 405);
      await authorize(request, request.method);
      const query = new URL(request.url).searchParams;
      if (request.method === "GET") {
        const view = query.get("view") ?? "entries";
        if (view === "images" && query.has("search"))
          return json({ error: "Use POST for image searches." }, 400);
        if (view === "trash" || view === "images") {
          const offset = z.coerce
            .number()
            .int()
            .min(0)
            .max(2147483647)
            .parse(query.get("offset") ?? 0);
          const trashLocale = query.get("locale") ?? config.defaultLocale;
          const collection = query.get("collection");
          const items =
            view === "images"
              ? await store.listMedia(offset)
              : collection
                ? await store.listTrashedCollectionItems(collection, trashLocale, offset)
                : await store.listTrashedPosts(trashLocale, offset);
          return json({ items: items.slice(0, 24), more: items.length > 24 });
        }
        if (view === "usage") return json(await store.mediaUsage(z.uuid().parse(query.get("id"))));
        if (view === "media") {
          const media = await store.readMedia(z.uuid().parse(query.get("id")));
          return media ? json(media) : json({ error: "Image unavailable." }, 404);
        }
        if (view === "items") {
          const name = query.get("collection") ?? "";
          const definition = Object.hasOwn(config.collections ?? {}, name)
            ? config.collections![name]!
            : undefined;
          if (!definition) return json({ error: "Unknown collection" }, 404);
          const shown = new Set(definition.columns ?? []);
          const title = collectionRowLabel(definition);
          if (title) shown.add(title);
          const items = await store.listCollectionDrafts(
            name,
            query.get("locale") || config.defaultLocale,
          );
          return json({
            items: items.map(({ id, content }) => ({
              id,
              values: Object.fromEntries(Object.entries(content).filter(([key]) => shown.has(key))),
            })),
          });
        }
        if (view === "entries") {
          const [entries, pendingRefreshes] = await Promise.all([
            store.listEntries(),
            store.listPendingRefreshes(),
          ]);
          return json({
            entries,
            pendingRefreshes,
            ...(publicOrigin && { publicOrigin: new URL(publicOrigin).origin }),
            ...(draftRecovery && { draftRecovery: true }),
            site: {
              locales: config.locales,
              defaultLocale: config.defaultLocale,
              prefixDefaultLocale: config.prefixDefaultLocale ?? false,
              pages: definitions(config.pages),
              posts: definitions(config.posts),
              collections: collectionDefinitions(config.collections),
              hostPages: config.hostPages ?? [],
            },
          });
        }
        const target = scope.parse({
          entryId: query.get("entryId"),
          locale: query.get("locale") || null,
        });
        if (view === "translation") {
          const result = await store.translationSource(target, query.get("source") ?? "");
          return result ? json(result) : json({ error: "Translation unavailable." }, 404);
        }
        if (view === "draft") return json(await store.readDraft(target));
        if (view === "publication")
          return json(await store.publicationReview(target, query.get("links") === "1"));
        if (view === "preview") return json(await store.readPreview(target, true));
        if (view === "history") return json(await store.history(target));
        return json({ error: "Unknown view" }, 400);
      }
      if (query.get("operation") === "upload") return json(await upload(request));
      const body = await readBody(request, 4 * 1024 * 1024);
      const input = operation.parse(JSON.parse(body.toString("utf8")));
      if (
        input.operation === "deletePage" ||
        (input.operation === "create" && input.kind === "pages")
      )
        throw new EditorAccessError(403);
      if (input.operation === "searchImages") {
        const items = await store.listMedia(input.offset, input.query, input.filter);
        return json({ items: items.slice(0, 24), more: items.length > 24 });
      }
      if (input.operation === "deleteImage") {
        if (!removeImage) throw new EditorAccessError(403);
        await removeImage(input.id);
        return json(null);
      }
      if (input.operation === "deletePost") {
        const token = onPublished && randomUUID();
        await store.trashPost(input.entryId, token);
        return json({
          refreshPending: !(await refresh({ entryId: input.entryId, locale: null }, token)),
        });
      }
      if (input.operation === "deleteItem") {
        const token = onPublished && randomUUID();
        await store.trashCollectionItem(input.entryId, token);
        return json({
          refreshPending: !(await refresh({ entryId: input.entryId, locale: null }, token)),
        });
      }
      if (input.operation === "reorder") {
        const token = onPublished && randomUUID();
        await store.reorderCollection(input.collection, input.ids, {
          expected: input.expected,
          ...(token ? { refreshToken: token } : {}),
        });
        return json({
          refreshPending: !(await refresh({ entryId: input.ids[0]!, locale: null }, token)),
        });
      }
      if (input.operation === "recoverPost" || input.operation === "recoverItem") {
        await (input.operation === "recoverPost"
          ? store.recoverPost(input.entryId)
          : store.recoverCollectionItem(input.entryId));
        return json(null);
      }
      if (input.operation === "create")
        return json(
          input.kind === "collections"
            ? await store.createCollectionItem(input.model)
            : await store.createEntry(input.kind, input.model),
        );
      if (input.operation === "restore")
        return json(
          await store.restoreDraft(input.scope, input.revision, input.publication, {
            lockPagePath: true,
          }),
        );
      if (input.operation === "save") {
        const saved = await store.saveDraftWithPublication(
          input.scope,
          input.revision,
          input.snapshot as Snapshot,
          { lockPagePath: true, create: input.create },
        );
        return json(input.includePublication ? saved : saved.revision);
      }
      if (input.operation === "refresh") {
        return (await refresh(input.scope, await store.pendingRefreshToken(input.scope)))
          ? json(null)
          : json({ error: "The site cache could not be refreshed. Try again." }, 503);
      }
      const token = onPublished && randomUUID();
      const published =
        input.operation === "unpublish"
          ? await unpublishPost(store, input.scope, input.revision, token)
          : await store.publish(input.scope, input.revision, token, input.review);
      return (await refresh(input.scope, token))
        ? json(published)
        : json({ revision: published, refreshPending: true });
    } catch (error) {
      if (error instanceof EditorAccessError)
        return json(
          { error: error.status === 401 ? "Sign in to continue." : "Request denied." },
          error.status,
        );
      if (error instanceof BodyTimeoutError) return json({ error: "Request timed out." }, 408);
      if (error instanceof BodyTooLargeError)
        return json({ error: "Editor request exceeds 4 MiB." }, 413);
      if (error instanceof RevisionConflict)
        return json(
          { error: "Another editor changed this draft. Reload before saving again." },
          409,
        );
      if (error instanceof ImageInUse)
        return json({ error: error.message }, error.busy ? 423 : 409);
      if (error instanceof OrderConflict)
        return json({ error: "Another editor changed the order. Try again." }, 409);
      if (error instanceof z.ZodError || error instanceof SyntaxError)
        return json({ error: "Invalid editor request." }, 400);
      if (error instanceof Error && "code" in error && error.code === "23505")
        return json({ error: "This URL is already published." }, 409);
      if (
        error instanceof Error &&
        /^(Missing |Unknown |Invalid |Wrong scope|Shared fields|Choose a translation|Published translations changed|Published paths differ|Expected |Reserved |Path collides|Public path collision|Image exceeds|Image storage is unavailable|Input buffer)/.test(
          error.message,
        )
      )
        return json({ error: error.message }, 422);
      return json({ error: "The operation could not be completed." }, 500);
    }
  };
}
