import { openStore, type Scope, type Snapshot } from "@/postgres/index";
import { openDatabase } from "@7ovr/core/postgres";
import type { SiteConfig } from "@/schema";
import { createAdminAuth } from "@7ovr/core/auth";
import { EditorAccessError, type EditorOptions, type PooledEditorOptions } from "@/editor/options";
import {
  mediaStorage,
  serveMedia,
  uploadImage,
  cleanMedia,
  deleteImage,
  type MediaCleanup,
  type MediaCleanupResult,
} from "@/editor/media";
import { createAdminHandler, unpublishPost } from "@/editor/handler";

export type { MediaCleanup, MediaCleanupCandidate, MediaCleanupResult } from "@/editor/media";
export { EditorAccessError, type EditorOptions, type PooledEditorOptions } from "@/editor/options";
export { hashAdminPassword as hashEditorPassword } from "@7ovr/core/auth";

export function openEditor(config: SiteConfig, options: EditorOptions | PooledEditorOptions) {
  let storage: ReturnType<typeof mediaStorage> | undefined;
  function media() {
    return (storage ??= mediaStorage(options));
  }
  if (options.pool !== undefined && options.databaseUrl !== undefined)
    throw new Error("Provide either a database URL or a pool");
  const { pool, close } = openDatabase(options.pool ?? options.databaseUrl);
  const store = openStore(config, pool);
  const auth = createAdminAuth(pool, { ...options, namespace: "cms" });
  return {
    readMedia: (request: Request, id: string) =>
      serveMedia(store, options, id, request, auth.authorize),
    readLocalMedia: (id: string) =>
      options.localMediaDirectory
        ? serveMedia(store, options, id)
        : Promise.resolve(new Response(null, { status: 404 })),
    cleanMedia: <P extends MediaCleanup>(policy: P): Promise<MediaCleanupResult<P>> =>
      cleanMedia(pool, media(), policy),
    authHandler: auth.handler,
    authorizeAdmin: auth.authorize,
    adminHandler: createAdminHandler(
      config,
      store,
      auth.authorize,
      (request) => uploadImage(pool, media(), request),
      options.onPublished,
      options.draftRecovery === true,
      options.publicOrigin,
      (id) => deleteImage(pool, media(), id),
    ),
    async listEntries(request: Request) {
      await auth.authorize(request, "GET");
      return store.listEntries();
    },
    close,
    async readDraft(request: Request, scope: Scope) {
      await auth.authorize(request, "GET");
      return store.readDraft(scope);
    },
    async readPreview(request: Request, scope: Scope, liveShared = false) {
      await auth.authorize(request, "GET");
      return store.readPreview(scope, liveShared);
    },
    async readPreviewDocument(request: Request, scope: Scope, liveShared = false) {
      await auth.authorize(request, "GET");
      return store.readPreviewDocument(scope, liveShared);
    },
    async history(request: Request, scope: Scope) {
      await auth.authorize(request, "GET");
      return store.history(scope);
    },
    async createEntry(request: Request, kind: "pages" | "posts", model: string) {
      await auth.authorize(request, "POST");
      if (kind === "pages") throw new EditorAccessError(403);
      return store.createEntry(kind, model);
    },
    async createCollectionItem(request: Request, collection: string) {
      await auth.authorize(request, "POST");
      return store.createCollectionItem(collection);
    },
    async saveDraft(request: Request, scope: Scope, expected: number, snapshot: Snapshot) {
      await auth.authorize(request, "POST");
      return store.saveDraft(scope, expected, snapshot, { lockPagePath: true });
    },
    async publish(request: Request, scope: Scope, expected: number) {
      await auth.authorize(request, "POST");
      return store.publish(scope, expected);
    },
    async unpublish(request: Request, scope: Scope, expected: number) {
      await auth.authorize(request, "POST");
      return unpublishPost(store, scope, expected);
    },
    async restoreDraft(request: Request, scope: Scope, expected: number, revision: number) {
      await auth.authorize(request, "POST");
      return store.restoreDraft(scope, expected, revision, { lockPagePath: true });
    },
    async uploadImage(request: Request) {
      await auth.authorize(request, "POST");
      return uploadImage(pool, media(), request);
    },
  };
}
