import type { ClientAddress, TrafficPolicy } from "@7ovr/core/security";
import type { AuthorizeAdmin } from "@7ovr/core/auth";
import { cache } from "react";
import { connect, type Pool } from "@7ovr/core/postgres";
import { linkedEntryId, urlHref } from "@/url";
import { setTimeout as delay } from "node:timers/promises";
import { revalidatePath, revalidateTag, unstable_cache } from "next/cache.js";
import { after } from "next/server.js";
import { createRouteIndex } from "@/routing";
import { openStore, type Scope } from "@/postgres/index";
import {
  read,
  checkPublication,
  type ModelName,
  type PublishedContent,
  type PublishedPage,
} from "@/read";
import {
  defineConfig,
  kindFields,
  modelFields,
  type CollectionItem,
  type CollectionName,
  type Fields,
  type ContentValues,
  type SiteConfig,
} from "@/schema";
import { createPublicationProxy } from "@/proxy";
import type { openEditor, MediaCleanup, MediaCleanupResult } from "@/editor/index";

export type CmsParams = { cmsPath?: string[] };
const overlappingRenderWindow = 3000;
type PathInput = string | CmsParams | Promise<CmsParams>;
type Collection<C extends SiteConfig> = keyof C & ("pages" | "posts");
type Model<C extends SiteConfig, K extends Collection<C>> = keyof C[K] & string;
type PageName<C extends SiteConfig> = keyof NonNullable<C["pages"]> & string;
type PageContent<C extends SiteConfig, M extends PageName<C>> = ContentValues<
  Extract<NonNullable<C["pages"]>[M], Fields>
>;
type ResolvedPage<C extends SiteConfig> = {
  [K in Collection<C>]: {
    [M in Model<C, K>]: C[K][M] extends Fields
      ? PublishedPage<ContentValues<C[K][M]>> & { kind: K; model: M }
      : never;
  }[Model<C, K>];
}[Collection<C>];

async function pathnameOf(input: PathInput) {
  if (typeof input === "string") return input;
  return "/" + ((await input).cmsPath ?? []).map(encodeURIComponent).join("/");
}

async function navigate(
  result: { status: 404 } | { status: 307 | 308; location: string },
): Promise<never> {
  const navigation = await import("next/navigation");
  if (result.status === 307) return navigation.redirect(result.location);
  if (result.status === 308) return navigation.permanentRedirect(result.location);
  return navigation.notFound();
}

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
}

export function createCms<const C extends SiteConfig>(
  config: C,
  options: {
    pool?: Pool;
    clientAddress?: ClientAddress;
    traffic?: TrafficPolicy;
    draftRecovery?: boolean;
    publicationCache?: string;
  } = {},
) {
  defineConfig(config);
  const namespace = options.publicationCache;
  if (namespace !== undefined && !/^[a-zA-Z0-9._-]{1,64}$/.test(namespace))
    throw new Error("Invalid publicationCache namespace");
  const tag = namespace ? "7ovr-cms:" + namespace : undefined;
  function publicRead<A extends unknown[], T>(key: string, read: (...args: A) => Promise<T>) {
    return tag
      ? unstable_cache(read, [tag, process.env.VERCEL_DEPLOYMENT_ID ?? "local", key], {
          tags: [tag],
        })
      : read;
  }
  let pool = options.pool;
  function databasePool() {
    return (pool ??= connect(required("DATABASE_URL")));
  }
  let database: ReturnType<typeof openStore<C>> | undefined;
  let editing: Promise<ReturnType<typeof openEditor>> | undefined;
  function store() {
    return (database ??= openStore(config, databasePool()));
  }
  function origin() {
    const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const url =
      process.env.SITE_URL ?? (production ? "https://" + production : process.env.CMS_ORIGIN);
    if (!url) throw new Error("Set SITE_URL to the public site origin");
    return new URL(url).origin;
  }
  function mediaOptions() {
    const blobToken = process.env.CMS_PRIVATE_BLOB_TOKEN ?? process.env.BLOB_READ_WRITE_TOKEN;
    const localMediaDirectory = process.env.CMS_LOCAL_MEDIA_DIRECTORY;
    return {
      origin: process.env.CMS_ORIGIN ?? origin(),
      ...(blobToken ? { blobToken } : localMediaDirectory ? { localMediaDirectory } : {}),
    };
  }
  function refreshPublishedContent() {
    if (tag) revalidateTag(tag, { expire: 0 });
    revalidatePath("/", "layout");
    revalidatePath("/sitemap.xml");
  }
  function editor() {
    return (editing ??= import("@/editor/index")
      .then(({ openEditor }) =>
        openEditor(config, {
          pool: databasePool(),
          ...(options.traffic && { traffic: options.traffic }),
          ...(options.clientAddress && { clientAddress: options.clientAddress }),
          ...mediaOptions(),
          publicOrigin: origin(),
          draftRecovery: options.draftRecovery === true,
          passwordHash: required("CMS_ADMIN_PASSWORD_HASH"),
          secret: required("BETTER_AUTH_SECRET"),
          onPublished: () => {
            refreshPublishedContent();
            after(async () => {
              await delay(overlappingRenderWindow);
              refreshPublishedContent();
            });
          },
        }),
      )
      .catch((error) => {
        editing = undefined;
        throw error;
      }));
  }
  const routeRows = publicRead("routes", () => store().publishedRouteRows());
  const routes = cache(async () =>
    tag ? createRouteIndex(config, await routeRows()) : store().publishedRoutes(),
  );
  const routesForPath = cache((path: string) => (tag ? routes() : store().routesForPath(path)));
  const published = cache(async <M extends ModelName<C>>(pathname: string, model: M) => {
    const result = await read<C, M>(pathname, {
      store: store(),
      origin: origin(),
      routes: await routesForPath(pathname),
      model,
    });
    if (result.status !== 200) return navigate(result);
    return { ...result, pathname };
  });
  function readByPath<K extends Collection<C>, M extends Model<C, NoInfer<K>>>(
    input: PathInput,
    collection: K,
    model: M,
  ): Promise<PublishedPage<PublishedContent<C, `${K}.${M}` & ModelName<C>>>>;
  function readByPath<M extends ModelName<C>>(
    input: PathInput,
    qualifiedModel: M,
  ): Promise<PublishedPage<PublishedContent<C, M>>>;
  async function readByPath(
    input: PathInput,
    collection: string,
    model?: string,
  ): Promise<PublishedPage<unknown>> {
    const path = await pathnameOf(input);
    const key = model === undefined ? collection : collection + "." + model;
    return published(path, key as ModelName<C>);
  }
  const resolve = cache(async (pathname: string): Promise<ResolvedPage<C>> => {
    const index = await routesForPath(pathname);
    const match = index.resolve(pathname);
    if (match.status !== 200) return navigate(match);
    const { entryId, locale } = match.route;
    const doc = await store().readPublishedDocument(match.route);
    if (!doc || doc.path !== match.route.path) return navigate({ status: 404 });
    if (doc.kind === "collections") return navigate({ status: 404 });
    const fields = kindFields(config, doc.kind, doc.model);
    if (!fields) return navigate({ status: 404 });
    checkPublication(fields, doc.content, doc.kind + "." + doc.model, entryId, locale);
    return {
      ...doc,
      entryId,
      locale,
      pathname,
      status: 200,
      alternates: index.seo(origin()).forPath(pathname),
    } as ResolvedPage<C>;
  });
  const paths = cache(
    async (kind: "pages" | "posts") => (await store().publishedRoutes(kind)).paths,
  );
  const pageRows = publicRead("pages", (locale: string) => store().publishedPages(locale));
  const pages = cache(async (locale: string) => {
    const rows = config.locales.includes(locale) ? await pageRows(locale) : [];
    const index = new Map<string, (typeof rows)[number] | null>();
    for (const row of rows) index.set(row.model, index.has(row.model) ? null : row);
    return index;
  });
  async function pageFor(name: PageName<C>, locale: string) {
    const page = (await pages(locale)).get(name);
    if (page === null)
      throw new Error(`Multiple published pages for ${name} in ${locale}. Read by path instead.`);
    return page;
  }
  const pageContent = async (entryId: string, locale: string, model: string) =>
    (await store().readPublished({ entryId, locale }, model))?.content ?? null;
  const hostContent = publicRead("host", pageContent);
  const readPage = cache(
    async <M extends PageName<C>>(name: M, locale: string): Promise<PageContent<C, M> | null> => {
      const page = await pageFor(name, locale);
      if (!page) return null;
      const model = "pages." + name;
      const readContent = config.hostPages?.includes(name) ? hostContent : pageContent;
      const content = await readContent(page.entryId, locale, model);
      if (!content) return null;
      checkPublication(
        modelFields(config.pages, name, model),
        content,
        model,
        page.entryId,
        locale,
      );
      return content as PageContent<C, M>;
    },
  );
  const collectionRows = cache(
    publicRead("collection", (name: string, locale: string) =>
      store().publishedItemRows(name, locale),
    ),
  );
  const collectionItems = cache(async (name: string, locale: string) => {
    if (!Object.hasOwn(config.collections ?? {}, name))
      throw new Error("Unknown collection: " + name);
    const rows = config.locales.includes(locale) ? await collectionRows(name, locale) : [];
    return store().publishedItems(name, locale, rows);
  });
  const collectionItem = cache(async (name: string, id: string, locale: string) => {
    if (!Object.hasOwn(config.collections ?? {}, name))
      throw new Error("Unknown collection: " + name);
    const rows = config.locales.includes(locale) ? await collectionRows(name, locale) : [];
    const row = rows.find((entry) => entry.id === id);
    return row ? store().publishedItem(name, locale, row) : null;
  });
  async function staticParams() {
    return (await routes()).paths.map((path) => ({
      cmsPath: path.split("/").filter(Boolean).map(decodeURIComponent),
    }));
  }
  return {
    config,
    origin,
    paths,
    async linkHref(value: string | undefined, locale: string) {
      if (!value) return undefined;
      const id = linkedEntryId(value);
      return id ? (await routes()).pathForEntry(id, locale) : urlHref(value);
    },
    readPage,
    readHostPage<M extends NonNullable<C["hostPages"]>[number] & PageName<C>>(
      name: M,
      locale: string,
    ) {
      return config.hostPages?.includes(name) ? readPage(name, locale) : Promise.resolve(null);
    },
    async pathFor(name: PageName<C>, locale: string) {
      return (await pageFor(name, locale))?.pathname ?? undefined;
    },
    async readCollection<N extends CollectionName<C>>(
      name: N,
      locale: string,
    ): Promise<CollectionItem<C, N>[]> {
      return (await collectionItems(name, locale)) as CollectionItem<C, N>[];
    },
    async readCollectionItem<N extends CollectionName<C>>(
      name: N,
      id: string,
      locale: string,
    ): Promise<CollectionItem<C, N> | null> {
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
      return (await collectionItem(name, id.toLowerCase(), locale)) as CollectionItem<C, N> | null;
    },
    proxy: createPublicationProxy({ site: config, matchPath: (path) => store().matchPath(path) }),
    resolve: async (input: PathInput) => resolve(await pathnameOf(input)),
    read: readByPath,
    staticParams,
    async optionalCatchAllParams() {
      const params = await staticParams();
      return params.length ? params : [{ cmsPath: [] }];
    },
    async alternates(path: string) {
      return (await routesForPath(path)).seo(origin()).forPath(path);
    },
    async sitemap() {
      return (await routes()).seo(origin()).sitemap();
    },
    media: (ids: readonly string[]) => store().readMediaByIds(ids),
    async authorizeAdmin(...args: Parameters<AuthorizeAdmin>) {
      await (await editor()).authorizeAdmin(...args);
    },
    authHandler: async (request: Request) => (await editor()).authHandler(request),
    async adminHandler(request: Request) {
      if (!process.env.CMS_ADMIN_PASSWORD_HASH || !process.env.BETTER_AUTH_SECRET)
        return Response.json({ error: "editor_not_configured" }, { status: 503 });
      return (await editor()).adminHandler(request);
    },
    async readMedia(request: Request, id: string) {
      const { serveMedia } = await import("@/editor/media");
      return serveMedia(
        store(),
        mediaOptions(),
        id,
        request,
        process.env.CMS_ADMIN_PASSWORD_HASH && process.env.BETTER_AUTH_SECRET
          ? async (req, method) => (await editor()).authorizeAdmin(req, method)
          : undefined,
      );
    },
    cleanMedia: async <P extends MediaCleanup>(policy: P): Promise<MediaCleanupResult<P>> =>
      (await editor()).cleanMedia(policy),
    readLocalMedia: async (id: string) => (await editor()).readLocalMedia(id),
    async preview({ entryId, locale }: { entryId?: string; locale: string }) {
      if (
        !entryId ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(entryId) ||
        !config.locales.includes(locale)
      )
        return navigate({ status: 404 });
      const { headers } = await import("next/headers");
      const { EditorAccessError } = await import("@/editor/options");
      const request = new Request(new URL("/cms-preview", process.env.CMS_ORIGIN ?? origin()), {
        headers: await headers(),
      });
      try {
        const snapshot = await (
          await editor()
        ).readPreviewDocument(request, { entryId, locale }, true);
        if (snapshot) {
          const { kind, ...document } = snapshot;
          if (kind !== "collections") return { ...document, kind, entryId, locale };
        }
      } catch (error) {
        if (!(error instanceof EditorAccessError)) throw error;
      }
      return navigate({ status: 404 });
    },
    readPreview: async (request: Request, scope: Scope) =>
      (await editor()).readPreview(request, scope, true),
  };
}
