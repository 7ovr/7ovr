import type { openStore } from "@/postgres/index";
import {
  validatePublishedFields,
  type ContentValues,
  type Fields,
  type SiteConfig,
} from "@/schema";

type Store = ReturnType<typeof openStore>;
type PublishedStore = Pick<Store, "publishedRoutes" | "readPublished"> &
  Partial<Pick<Store, "routesForPath">>;

interface ReadOptions {
  store: PublishedStore;
  origin: string;
  routes?: Awaited<ReturnType<PublishedStore["publishedRoutes"]>>;
}

type Models<C extends SiteConfig> = {
  [K in keyof C["pages"] & string as `pages.${K}`]: C["pages"][K];
} & {
  [K in keyof C["posts"] & string as `posts.${K}`]: C["posts"][K];
};

type Result = Awaited<ReturnType<typeof readPath>>;
export type ModelName<C extends SiteConfig> = keyof Models<C> & string;
type Publication<Content> = Omit<Extract<Result, { status: 200 }>, "content"> & {
  content: Content;
};
type Values<F> = F extends Fields ? ContentValues<F> : never;
type ModelResult<F> = Exclude<Result, { status: 200 }> | Publication<Values<F>>;
export type PublishedContent<C extends SiteConfig, M extends ModelName<C>> = Values<Models<C>[M]>;
export type PublishedPage<Content> = Publication<Content> & { pathname: string };

export function checkPublication(
  fields: Fields,
  content: unknown,
  model: string,
  entryId: string,
  locale: string,
) {
  try {
    validatePublishedFields(fields, content);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : "Invalid publication";
    throw new Error(
      `${reason} in ${model} (entry ${entryId}, locale ${locale}). Migrate the content or republish this translation before deploying the new schema.`,
      { cause },
    );
  }
}

export function read<const C extends SiteConfig, M extends keyof Models<NoInfer<C>> & string>(
  path: string,
  options: ReadOptions & { store: PublishedStore & { site: C }; model: M },
): Promise<ModelResult<Models<C>[M]>>;
export function read(path: string, options: ReadOptions & { model?: never }): Promise<Result>;
export function read(
  path: string,
  options: ReadOptions & { store: PublishedStore & { site?: SiteConfig }; model?: string },
): Promise<Exclude<Result, { status: 200 }> | Publication<unknown>> {
  return readPath(path, options);
}

async function readPath(
  path: string,
  {
    store,
    origin,
    routes,
    model,
  }: ReadOptions & { store: PublishedStore & { site?: SiteConfig }; model?: string },
) {
  const index = routes ?? (await (store.routesForPath?.(path) ?? store.publishedRoutes()));
  const match = index.resolve(path);
  if (match.status !== 200) return match;
  const snapshot = await store.readPublished(match.route, model);
  if (!snapshot || snapshot.path !== match.route.path) return { status: 404 } as const;
  if (model !== undefined) {
    const split = model.indexOf(".");
    const kind = model.slice(0, split);
    const name = model.slice(split + 1);
    const models = kind === "pages" || kind === "posts" ? store.site?.[kind] : undefined;
    if (!models || !Object.hasOwn(models, name)) throw new Error("Unknown model: " + model);
    checkPublication(
      models[name],
      snapshot.content,
      model,
      match.route.entryId,
      match.route.locale,
    );
  }
  return {
    status: 200 as const,
    ...snapshot,
    locale: match.route.locale,
    entryId: match.route.entryId,
    alternates: index.seo(origin).forPath(path),
  };
}
