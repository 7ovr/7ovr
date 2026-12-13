import { openStore, type Scope, type Snapshot } from "@/postgres/index";
import { connect } from "@/postgres/connection";
import type { SiteConfig } from "@/schema";
import { createEditorAuth } from "@/editor/auth";
import { EditorAccessError, type EditorOptions } from "@/editor/options";
import { mediaStorage, uploadImage } from "@/editor/media";
import { createAdminHandler, unpublishPost } from "@/editor/handler";

export { EditorAccessError, type EditorOptions } from "@/editor/options";
import { hashPassword } from "better-auth/crypto";
export async function hashEditorPassword(password: string): Promise<string> {
  if (!password || password.length > 1024)
    throw new Error("Expected a password between 1 and 1024 characters");
  return hashPassword(password);
}

export function openEditor(config: SiteConfig, options: EditorOptions) {
  let storage: ReturnType<typeof mediaStorage> | undefined;
  function media() {
    return (storage ??= mediaStorage(options));
  }
  const store = openStore(config, options.databaseUrl);
  const pool = connect(options.databaseUrl);
  const auth = createEditorAuth(options, pool);
  return {
    readLocalMedia: (id: string) =>
      options.localMediaDirectory
        ? media().get(id)
        : Promise.resolve(new Response(null, { status: 404 })),
    authHandler: auth.handler,
    adminHandler: createAdminHandler(
      config,
      store,
      auth.authorize,
      (request) => uploadImage(pool, media(), request),
      options.onPublished,
    ),
    async listEntries(request: Request) {
      await auth.authorize(request, "GET");
      return store.listEntries();
    },
    async close() {
      await Promise.all([store.close(), pool.end()]);
    },
    async readDraft(request: Request, scope: Scope) {
      await auth.authorize(request, "GET");
      return store.readDraft(scope);
    },
    async readPreview(request: Request, scope: Scope) {
      await auth.authorize(request, "GET");
      return store.readPreview(scope);
    },
    async readPreviewDocument(request: Request, scope: Scope) {
      await auth.authorize(request, "GET");
      return store.readPreviewDocument(scope);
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
