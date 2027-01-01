import { openDatabase, transaction, type Pool, type PoolClient } from "@7ovr/core/postgres";
import { createRouteIndex, pathname, publicationPath } from "@/routing";
import {
  collectionRowLabel,
  computeFields,
  defineConfig,
  kindFields,
  validateContent,
  storedFields,
  validatePublishedFields,
  validateLiveShared,
  type SiteConfig,
  type CollectionItem,
  type CollectionName,
  type ContentKind,
  type Fields,
  type ContentValues,
  type ContentObject,
} from "@/schema";
import { assertRoutesReconciled, lockRoutes, reconcileRoutes } from "@/postgres/routes";
export { migrate } from "@/postgres/migrate";

type Kind = ContentKind;
type Content = ContentObject;
export interface Scope {
  entryId: string;
  locale: string | null;
}
export interface NewEntry {
  kind: Exclude<Kind, "pages">;
  model: string;
}
export interface Snapshot {
  content: Content;
  path: string | null;
}
interface PublishedSnapshot extends Snapshot {
  firstPublishedAt: Date;
  publishedAt: Date;
}
type DocumentRow = { kind: Kind; model: string };
export interface Draft extends Snapshot {
  revision: number;
}
export interface Publication extends Draft {
  publishedAt: Date;
}
export interface Media {
  id: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  /** Width descriptors for the generated renditions and original, when available. */
  srcSet?: string;
}

function withSources<T extends Media>({
  variant_widths,
  ...media
}: T & { variant_widths: number[] }) {
  if (variant_widths.length) {
    const sources = variant_widths.map((width) => media.url + "?w=" + width + " " + width + "w");
    media.srcSet = [...sources, media.url + " " + media.width + "w"].join(", ");
  }
  return media;
}

export class OrderConflict extends Error {
  constructor() {
    super("Collection order changed");
  }
}
export class RevisionConflict extends Error {
  constructor() {
    super("The content revision has changed");
  }
}

export function openStore<const C extends SiteConfig>(site: C, source: string | Pool) {
  const config: SiteConfig = site;
  defineConfig(config);
  const postModels = Object.keys(config.posts ?? {});
  const collectionNames = Object.keys(config.collections ?? {});
  const models = [
    Object.keys(config.pages ?? {}),
    [
      ...postModels.map((name) => "posts/" + name),
      ...collectionNames.map((name) => "collections/" + name),
    ],
    config.hostPages ?? [],
  ];
  const configuredModel =
    "((e.kind='pages' AND e.model=ANY($2::text[]) AND e.host_page=(e.model=ANY($4::text[]))) OR (e.kind IN ('posts','collections') AND (e.kind||'/'||e.model)=ANY($3::text[])))";
  const rowLabels = JSON.stringify(
    Object.fromEntries(
      collectionNames.flatMap((name) => {
        const key = collectionRowLabel(config.collections![name]!);
        return key ? [[name, key]] : [];
      }),
    ),
  );
  function titleOf(content: string, parameter: number) {
    return `nullif(${content}->>(CASE WHEN e.kind='collections' THEN $${parameter}::jsonb->>e.model ELSE 'title' END),'')`;
  }
  const { pool, close } = openDatabase(source);
  function scopeKey(scope: Scope) {
    if (scope.locale !== null && !config.locales.includes(scope.locale))
      throw new Error("Unknown locale");
    return [scope.entryId, scope.locale ?? ""];
  }
  function fieldsFor(kind: Kind, model: string) {
    const fields = kindFields(config, kind, model);
    if (!fields) throw new Error("Unknown model: " + model);
    return fields;
  }
  function collectionFields(name: string) {
    const fields = kindFields(config, "collections", name);
    if (!fields) throw new Error("Unknown collection: " + name);
    return fields;
  }
  async function lockCollection(client: PoolClient, name: string) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      "7ovr/cms:collection:" + name,
    ]);
  }
  function publishedItem(name: string, locale: string, row: { id: string; content: Content }) {
    try {
      validatePublishedFields(collectionFields(name), row.content);
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : "Invalid publication";
      throw new Error(
        `${reason} in collections.${name} (entry ${row.id}, locale ${locale}). Migrate the content or republish this translation before deploying the new schema.`,
        { cause },
      );
    }
    return { id: row.id, ...computeFields(collectionFields(name), row.content) };
  }
  function publishedItems(
    name: string,
    locale: string,
    rows: readonly { id: string; content: Content }[],
  ) {
    return rows.flatMap((row) => {
      try {
        return [publishedItem(name, locale, row)];
      } catch (error) {
        console.error("CMS collection item skipped", {
          collection: name,
          entryId: row.id,
          locale,
          reason: error instanceof Error ? error.message : error,
        });
        return [];
      }
    });
  }
  async function publishedItemRows(name: string, locale: string, id?: string) {
    collectionFields(name);
    if (!config.locales.includes(locale)) return [];
    const { rows } = await pool.query<{ id: string; content: Content }>(
      `SELECT e.id,coalesce(s.content,'{}'::jsonb) || h.content AS content
       FROM cms_entries e JOIN cms_drafts d ON d.entry_id=e.id AND d.scope=$2
       JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
       LEFT JOIN cms_drafts sd ON sd.entry_id=e.id AND sd.scope=''
       LEFT JOIN cms_history s ON (s.entry_id,s.scope,s.revision)=(sd.entry_id,sd.scope,sd.live_revision)
       WHERE e.kind='collections' AND e.model=$1 AND e.deleted_at IS NULL
         AND ($3::text IS NULL OR e.id=$3::text::uuid)
       ORDER BY e.position NULLS LAST,e.id`,
      [name, locale, id ?? null],
    );
    return rows;
  }
  async function insertCollectionItem(client: PoolClient, collection: string, id?: string) {
    await lockCollection(client, collection);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO cms_entries(id,kind,model,position)
       SELECT coalesce($2::text::uuid,gen_random_uuid()),'collections',$1,
         (SELECT coalesce(max(position),-1)+1 FROM cms_entries
          WHERE kind='collections' AND model=$1 AND deleted_at IS NULL)
       ON CONFLICT (id) DO NOTHING RETURNING id`,
      [collection, id ?? null],
    );
    return rows[0]?.id;
  }
  // The first save of a new post or item brings its entry with it, so one left empty is never stored.
  async function insertEntry(client: PoolClient, entryId: string, { kind, model }: NewEntry) {
    fieldsFor(kind, model);
    if (!itemId.test(entryId)) throw new Error("Invalid entry ID");
    if (kind === "collections") await insertCollectionItem(client, model, entryId);
    else
      await client.query(
        "INSERT INTO cms_entries(id,kind,model) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING",
        [entryId, kind, model],
      );
  }
  async function createCollectionItem(collection: string): Promise<string>;
  async function createCollectionItem(collection: string, id: string): Promise<string | null>;
  async function createCollectionItem(collection: string, id?: string): Promise<string | null> {
    collectionFields(collection);
    if (id !== undefined && !itemId.test(id)) throw new Error("Invalid collection item ID");
    return transaction(pool, async (client) => {
      const created = await insertCollectionItem(client, collection, id);
      if (created) return created;
      const existing = await client.query<{ id: string; trashed: boolean }>(
        `SELECT id,deleted_at IS NOT NULL AS trashed FROM cms_entries
         WHERE id=$1 AND kind='collections' AND model=$2`,
        [id, collection],
      );
      const [item] = existing.rows;
      if (!item) throw new Error("Invalid collection item ID");
      return item.trashed ? null : item.id;
    });
  }
  async function trashEntry(kind: "posts" | "collections", entryId: string, token?: string) {
    await transaction(pool, async (client) => {
      const entry = await client.query(
        "SELECT id FROM cms_entries WHERE id=$1 AND kind=$2 AND model=ANY($3::text[]) AND deleted_at IS NULL FOR UPDATE",
        [entryId, kind, kind === "posts" ? postModels : collectionNames],
      );
      if (!entry.rowCount) return;
      await lockRoutes(client);
      await client.query("DELETE FROM cms_route_redirects WHERE entry_id=$1", [entryId]);
      await client.query(
        "UPDATE cms_drafts SET revision=revision+1, live_revision=NULL, public_path=NULL WHERE entry_id=$1",
        [entryId],
      );
      await client.query("UPDATE cms_entries SET deleted_at=now() WHERE id=$1", [entryId]);
      await queueRefresh(client, [entryId, ""], token);
    });
  }
  async function recoverEntry(kind: "posts" | "collections", entryId: string) {
    await transaction(pool, async (client) => {
      const { rows } = await client.query<{ model: string }>(
        "SELECT model FROM cms_entries WHERE id=$1 AND kind=$2 AND model=ANY($3::text[]) AND deleted_at IS NOT NULL",
        [entryId, kind, kind === "posts" ? postModels : collectionNames],
      );
      const [entry] = rows;
      if (!entry) return;
      if (kind === "collections") await lockCollection(client, entry.model);
      await client.query(
        `UPDATE cms_entries e SET deleted_at=NULL,position=CASE WHEN e.kind='collections' THEN
           (SELECT coalesce(max(o.position),-1)+1 FROM cms_entries o
            WHERE o.kind='collections' AND o.model=e.model AND o.deleted_at IS NULL)
         ELSE e.position END
         WHERE e.id=$1 AND e.deleted_at IS NOT NULL`,
        [entryId],
      );
    });
  }
  async function listTrashed(
    kind: "posts" | "collections",
    names: readonly string[],
    locale: string,
    offset: number,
  ) {
    return (
      await pool.query<{ id: string; title: string }>(
        `SELECT e.id, coalesce((
        SELECT coalesce(${titleOf("d.content", 6)},nullif(d.path,'')) FROM cms_drafts d
        WHERE d.entry_id=e.id AND coalesce(${titleOf("d.content", 6)},nullif(d.path,'')) IS NOT NULL
        ORDER BY (d.scope=$1) DESC,(d.scope=$2) DESC,d.scope LIMIT 1
      ),e.model) AS title FROM cms_entries e WHERE e.kind=$5 AND e.model=ANY($3::text[])
      AND e.deleted_at IS NOT NULL ORDER BY e.deleted_at DESC,e.id LIMIT 25 OFFSET $4`,
        [locale, config.defaultLocale, names, offset, kind, rowLabels],
      )
    ).rows;
  }
  async function queueRefresh(client: PoolClient, key: string[], token?: string) {
    if (token)
      await client.query(
        `INSERT INTO cms_pending_refreshes(entry_id,scope,token) VALUES ($1,$2,$3)
       ON CONFLICT (entry_id,scope) DO UPDATE SET token=excluded.token`,
        [...key, token],
      );
  }
  async function withLockedDraft<T>(
    scope: Scope & { create?: NewEntry | undefined },
    expected: number,
    operation: (
      client: PoolClient,
      key: string[],
      fields: ReturnType<typeof fieldsFor>,
      draft: Draft | undefined,
      hostPage: boolean,
      kind: Kind,
    ) => Promise<T>,
  ) {
    const key = scopeKey(scope);
    const { create } = scope;
    return transaction(pool, async (client) => {
      if (create && expected === 0) await insertEntry(client, scope.entryId, create);
      const entry = (
        await client.query<{ kind: Kind; model: string; hostPage: boolean }>(
          'SELECT kind, model, host_page AS "hostPage" FROM cms_entries WHERE id=$1 AND deleted_at IS NULL FOR UPDATE',
          [scope.entryId],
        )
      ).rows[0];
      if (!entry || (create && (entry.kind !== create.kind || entry.model !== create.model)))
        throw new Error("Unknown entry");
      if (
        entry.hostPage !==
        (entry.kind === "pages" && Boolean(config.hostPages?.includes(entry.model)))
      )
        throw new Error("Unknown entry for this page configuration");
      const draft = (
        await client.query<Draft>(
          "SELECT revision, content, path FROM cms_drafts WHERE entry_id=$1 AND scope=$2",
          key,
        )
      ).rows[0];
      if ((draft?.revision ?? 0) !== expected) throw new RevisionConflict();
      return operation(
        client,
        key,
        fieldsFor(entry.kind, entry.model),
        draft,
        entry.hostPage,
        entry.kind,
      );
    });
  }

  async function document<Live extends boolean>(
    scope: Scope,
    published: Live,
    liveShared: boolean = published,
  ) {
    const source = published ? "cms_history" : "cms_drafts";
    const revision = published ? "AND h.revision=d.live_revision" : "";
    const sharedRevision = liveShared ? "AND s.revision=sd.live_revision" : "";
    const dates = published
      ? `, h.published_at AS "publishedAt",
         (SELECT first.published_at FROM cms_history first
          WHERE first.entry_id=h.entry_id AND first.scope=h.scope
          ORDER BY first.revision LIMIT 1) AS "firstPublishedAt"`
      : "";
    const { rows } = await pool.query<
      DocumentRow & (Live extends true ? PublishedSnapshot : Snapshot)
    >(
      `SELECT e.kind,e.model,coalesce(s.content,'{}'::jsonb) || h.content AS content,h.path${dates}
       FROM cms_entries e JOIN cms_drafts d ON d.entry_id=e.id
       JOIN ${source} h ON (h.entry_id,h.scope)=(d.entry_id,d.scope) ${revision}
       LEFT JOIN cms_drafts sd ON sd.entry_id=d.entry_id AND sd.scope=''
       LEFT JOIN ${liveShared ? "cms_history" : "cms_drafts"} s ON (s.entry_id,s.scope)=(sd.entry_id,sd.scope) ${sharedRevision}
       WHERE d.entry_id=$1 AND d.scope=$5 AND e.deleted_at IS NULL AND ${configuredModel}`,
      [scope.entryId, ...models, scopeKey(scope)[1]],
    );
    return rows.at(0) ?? null;
  }
  async function lookupRoutes(input: string, alternates: boolean) {
    let path: string;
    try {
      path = pathname(input);
    } catch {
      return createRouteIndex(config, []);
    }
    const [, first = "", ...rest] = path.split("/");
    const locale = config.locales.find((code) => code.toLowerCase() === first.toLowerCase());
    const candidates = new Set([path]);
    if (locale === config.defaultLocale && !config.prefixDefaultLocale)
      candidates.add("/" + rest.join("/"));
    if (path === "/" && config.prefixDefaultLocale) candidates.add("/" + config.defaultLocale);
    const { rows } = await pool.query<{
      entryId: string;
      locale: string;
      path: string;
      previousPaths: string[];
    }>(
      `WITH candidates AS (
        SELECT entry_id,scope,NULL::text AS previous FROM cms_drafts
          WHERE public_path IS NOT NULL AND cms_path_key(public_path)=ANY(ARRAY(SELECT cms_path_key(candidate) FROM unnest($5::text[]) candidate))
        UNION ALL SELECT entry_id,scope,source_path FROM cms_route_redirects WHERE cms_path_key(source_path)=ANY(ARRAY(SELECT cms_path_key(candidate) FROM unnest($5::text[]) candidate))
      ) SELECT e.id AS "entryId",d.scope AS locale,h.path,coalesce(array_agg(DISTINCT c.previous ORDER BY c.previous) FILTER (WHERE c.scope=d.scope AND c.previous IS NOT NULL),'{}') AS "previousPaths"
      FROM candidates c JOIN cms_drafts d ON d.entry_id=c.entry_id ${alternates ? "" : "AND d.scope=c.scope"} JOIN cms_entries e ON e.id=d.entry_id
      JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
      WHERE d.scope=ANY($1::text[]) AND ${configuredModel} AND NOT e.host_page AND e.kind<>'collections'
      GROUP BY e.id,d.scope,h.path ORDER BY e.id,d.scope`,
      [config.locales, ...models, Array.from(candidates)],
    );
    return createRouteIndex(config, rows);
  }
  async function matchPath(input: string) {
    return (await lookupRoutes(input, false)).resolve(input);
  }
  async function redirect(input: string) {
    const match = await matchPath(input);
    return match.status === 307 || match.status === 308 ? match : null;
  }
  async function deleteEntry(kind: Kind, entryId: string): Promise<void> {
    await transaction(pool, async (client) => {
      const key = [entryId];
      const entry = await client.query(
        `SELECT id FROM cms_entries e WHERE id=$1 AND kind=$5 AND ${configuredModel} FOR UPDATE`,
        [entryId, ...models, kind],
      );
      if (!entry.rowCount) return;
      await lockRoutes(client);
      await client.query("DELETE FROM cms_route_redirects WHERE entry_id=$1", key);
      await client.query("DELETE FROM cms_drafts WHERE entry_id=$1", key);
      await client.query("DELETE FROM cms_history WHERE entry_id=$1", key);
      await client.query("DELETE FROM cms_entries WHERE id=$1", key);
    });
  }
  async function publishedRouteRows(kind?: "pages" | "posts") {
    const { rows } = await pool.query<{
      entryId: string;
      locale: string;
      path: string;
      previousPaths: string[];
    }>(
      `SELECT h.entry_id AS "entryId", h.scope AS locale, h.path,
      ARRAY(SELECT source_path FROM cms_route_redirects r WHERE (r.entry_id,r.scope)=(d.entry_id,d.scope)) AS "previousPaths"
      FROM cms_drafts d JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
      JOIN cms_entries e ON e.id=d.entry_id
      WHERE d.scope=ANY($1::text[]) AND ${configuredModel} AND NOT e.host_page AND e.kind<>'collections' AND ($5::text IS NULL OR e.kind=$5) ORDER BY d.public_path`,
      [config.locales, ...models, kind ?? null],
    );
    return rows;
  }
  function saveDraftWithPublication(
    scope: Scope,
    expected: number,
    snapshot: Snapshot,
    options?: { lockPagePath?: boolean; create?: NewEntry | undefined },
  ) {
    const target = { ...scope, create: options?.create };
    return withLockedDraft(target, expected, async (client, key, fields, draft, hostPage, kind) => {
      if (options?.lockPagePath && kind === "pages" && snapshot.path !== (draft?.path ?? null))
        throw new Error("Invalid path change for a developer-managed page");
      if (hostPage && snapshot.path !== null)
        throw new Error("Invalid path for a host-rendered page");
      if (kind === "collections" && snapshot.path !== null)
        throw new Error("Invalid path for a collection item");
      const images = new Set<string>();
      validateContent(
        fields,
        scope.locale === null ? "shared" : "localized",
        snapshot.content,
        "draft",
        (id) => images.add(id.toLowerCase()),
      );
      if (images.size) {
        const media = await client.query<{ url: string | null }>(
          "SELECT url FROM cms_media WHERE id=ANY($1::uuid[]) AND url='/api/cms/media/'||id::text ORDER BY id FOR SHARE",
          [[...images]],
        );
        if (media.rows.length !== images.size || media.rows.some((row) => row.url === null))
          throw new Error("Unknown or incomplete image upload");
      }
      if (scope.locale === null && snapshot.path !== null)
        throw new Error("Shared fields cannot have a path");
      if (snapshot.path !== null && typeof snapshot.path !== "string")
        throw new Error("Invalid draft path");
      const { rows } = await client.query<{
        revision: number;
        liveRevision: number | null;
        publicPath: string | null;
      }>(
        `INSERT INTO cms_drafts(entry_id,scope,revision,content,path) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT(entry_id,scope) DO UPDATE SET revision=excluded.revision, content=excluded.content, path=excluded.path
          RETURNING revision, live_revision AS "liveRevision", public_path AS "publicPath"`,
        [...key, expected + 1, snapshot.content, snapshot.path],
      );
      return rows[0]!;
    });
  }
  return {
    site,
    publishedRouteRows,
    matchPath,
    routesForPath: (input: string) => lookupRoutes(input, true),
    reconcileRoutes: (apply = false) => reconcileRoutes(pool, config, apply),
    async listPendingRefreshes() {
      return (
        await pool.query<Scope & { title: string }>(
          `SELECT p.entry_id AS "entryId",nullif(p.scope,'') AS locale,
          coalesce(${titleOf("d.content", 2)},${titleOf("s.content", 2)},nullif(d.path,''),e.model) AS title
         FROM cms_pending_refreshes p JOIN cms_entries e ON e.id=p.entry_id
         LEFT JOIN cms_drafts d ON d.entry_id=p.entry_id AND d.scope=coalesce(nullif(p.scope,''),$1)
         LEFT JOIN cms_drafts s ON s.entry_id=p.entry_id AND s.scope=''
         ORDER BY e.model,p.entry_id,p.scope`,
          [config.defaultLocale, rowLabels],
        )
      ).rows;
    },
    async pendingRefreshToken(scope: Scope): Promise<string | undefined> {
      return (
        await pool.query<{ token: string }>(
          "SELECT token FROM cms_pending_refreshes WHERE entry_id=$1 AND scope=$2",
          [scope.entryId, scope.locale ?? ""],
        )
      ).rows[0]?.token;
    },
    async completeRefresh(scope: Scope, token: string) {
      await pool.query(
        "DELETE FROM cms_pending_refreshes WHERE entry_id=$1 AND scope=$2 AND token=$3",
        [scope.entryId, scope.locale ?? "", token],
      );
    },
    async listEntries() {
      return (
        await pool.query<{
          id: string;
          kind: Kind;
          model: string;
          scope: string | null;
          title: string | null;
          path: string | null;
          revision: number | null;
          liveRevision: number | null;
          publicPath: string | null;
        }>(
          `SELECT e.id,e.kind,e.model,d.scope,d.path,coalesce(${titleOf("d.content", 5)},d.path) AS title,
        d.revision,d.public_path AS "publicPath",d.live_revision AS "liveRevision" FROM cms_entries e LEFT JOIN cms_drafts d
        ON e.id=d.entry_id AND (d.scope='' OR d.scope=ANY($1::text[]))
        WHERE e.deleted_at IS NULL AND ${configuredModel} ORDER BY e.kind,e.model,e.position NULLS LAST,e.id,d.scope`,
          [config.locales, ...models, rowLabels],
        )
      ).rows;
    },
    close,
    async publicationPaths(entryId: string): Promise<string[]> {
      const result = await pool.query<{ path: string }>(
        `WITH active AS (SELECT e.id FROM cms_entries e WHERE e.id=$1 AND ${configuredModel} AND NOT e.host_page)
        SELECT d.public_path AS path FROM cms_drafts d JOIN active ON active.id=d.entry_id WHERE d.public_path IS NOT NULL AND d.scope=ANY($5::text[])
        UNION SELECT r.source_path AS path FROM cms_route_redirects r JOIN active ON active.id=r.entry_id WHERE r.scope=ANY($5::text[])`,
        [entryId, ...models, config.locales],
      );
      return result.rows.map(({ path }) => path);
    },
    async redirectForPath(path: string): Promise<string | null> {
      const match = await redirect(path);
      return match?.location ?? null;
    },
    redirect,
    async isPublishedImage(id: string, width?: number) {
      // Only a live image field counts. A UUID mentioned in text or in a past revision does not.
      const { rows } = await pool.query<DocumentRow & { scope: string; content: Content }>(
        `SELECT e.kind,e.model,h.scope,h.content
         FROM cms_history h JOIN cms_drafts d ON (d.entry_id,d.scope,d.live_revision)=(h.entry_id,h.scope,h.revision)
         JOIN cms_entries e ON e.id=h.entry_id
         JOIN cms_media m ON m.id=$1::text::uuid AND m.url='/api/cms/media/'||m.id::text
         WHERE e.deleted_at IS NULL AND ${configuredModel}
           AND ($6::smallint IS NULL OR $6=ANY(m.variant_widths))
           AND (h.scope=ANY($5::text[]) OR (h.scope='' AND EXISTS (
             SELECT 1 FROM cms_drafts live WHERE live.entry_id=e.id AND live.scope=ANY($5::text[]) AND live.live_revision IS NOT NULL)))
           AND lower(jsonb_path_query_array(h.content, 'lax $.**.id')::text)::jsonb @> jsonb_build_array($1::text)`,
        [id, ...models, config.locales, width],
      );
      return rows.some((row) => {
        let found = false;
        try {
          const fields = fieldsFor(row.kind, row.model);
          validateContent(
            fields,
            row.scope === "" ? "shared" : "localized",
            storedFields(fields, row.content),
            "draft",
            (image) => {
              if (image.toLowerCase() === id) found = true;
            },
          );
        } catch {
          return false;
        }
        return found;
      });
    },
    async readMedia(id: string, width?: number): Promise<Media | null> {
      const result = await pool.query<Media & { variant_widths: number[] }>(
        "SELECT id,url,width,height,bytes,variant_widths FROM cms_media WHERE id=$1 AND url='/api/cms/media/'||id::text AND ($2::smallint IS NULL OR $2=ANY(variant_widths))",
        [id, width],
      );
      return result.rows[0] ? withSources(result.rows[0]) : null;
    },
    async readMediaByIds(ids: readonly string[]): Promise<Media[]> {
      if (!ids.length) return [];
      const result = await pool.query<Media & { variant_widths: number[] }>(
        "SELECT id,url,width,height,bytes,variant_widths FROM cms_media WHERE id=ANY($1::uuid[]) AND url='/api/cms/media/'||id::text",
        [Array.from(new Set(ids))],
      );
      return result.rows.map(withSources);
    },
    async publishedPages(locale: string) {
      if (!config.locales.includes(locale)) return [];
      const { rows } = await pool.query<{
        model: string;
        entryId: string;
        pathname: string | null;
      }>(
        `SELECT e.model,e.id AS "entryId",d.public_path AS pathname
         FROM cms_entries e JOIN cms_drafts d ON d.entry_id=e.id
         WHERE e.kind='pages' AND e.deleted_at IS NULL AND ${configuredModel}
           AND d.scope=$1 AND d.live_revision IS NOT NULL`,
        [locale, ...models],
      );
      return rows;
    },
    async publishedRoutes(kind?: "pages" | "posts") {
      return createRouteIndex(config, await publishedRouteRows(kind));
    },
    async createEntry(kind: "pages" | "posts", model: string): Promise<string> {
      fieldsFor(kind, model);
      const { rows } = await pool.query<{ id: string }>(
        kind === "pages" && config.hostPages?.includes(model)
          ? "INSERT INTO cms_entries(kind,model,host_page) VALUES ($1,$2,true) ON CONFLICT (model) WHERE host_page DO UPDATE SET model=excluded.model RETURNING id"
          : "INSERT INTO cms_entries(kind,model) VALUES ($1,$2) RETURNING id",
        [kind, model],
      );
      const [entry] = rows;
      if (!entry) throw new Error("Failed to create CMS entry");
      return entry.id;
    },
    deleteEntry,
    trashPost: (entryId: string, refreshToken?: string) =>
      trashEntry("posts", entryId, refreshToken),
    listTrashedPosts: (locale: string, offset: number) =>
      listTrashed("posts", postModels, locale, offset),
    recoverPost: (entryId: string) => recoverEntry("posts", entryId),
    createCollectionItem,
    async reorderCollection(
      collection: string,
      ids: readonly string[],
      options: { expected?: readonly string[]; refreshToken?: string } = {},
    ) {
      collectionFields(collection);
      const wanted = ids.map((id) => id.toLowerCase());
      if (new Set(wanted).size !== wanted.length) throw new Error("Invalid collection order");
      await transaction(pool, async (client) => {
        await lockCollection(client, collection);
        const { rows } = await client.query<{ id: string }>(
          `SELECT id FROM cms_entries WHERE kind='collections' AND model=$1 AND deleted_at IS NULL
           ORDER BY position NULLS LAST,id FOR UPDATE`,
          [collection],
        );
        const current = rows.map((row) => row.id);
        const expected = options.expected?.map((id) => id.toLowerCase());
        if (
          expected &&
          (expected.length !== current.length ||
            expected.some((id, index) => id !== current[index]))
        )
          throw new OrderConflict();
        const known = new Set(current);
        if (wanted.some((id) => !known.has(id))) throw new Error("Unknown collection item");
        const moved = new Set(wanted);
        const order = [...wanted, ...current.filter((id) => !moved.has(id))];
        await client.query(
          `UPDATE cms_entries e SET position=(o.position-1)::integer
           FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id,position) WHERE e.id=o.id`,
          [order],
        );
        if (wanted[0]) await queueRefresh(client, [wanted[0], ""], options.refreshToken);
      });
    },
    trashCollectionItem: (entryId: string, refreshToken?: string) =>
      trashEntry("collections", entryId, refreshToken),
    recoverCollectionItem: (entryId: string) => recoverEntry("collections", entryId),
    listTrashedCollectionItems(collection: string, locale: string, offset: number) {
      collectionFields(collection);
      return listTrashed("collections", [collection], locale, offset);
    },
    async listCollectionDrafts(collection: string, locale: string) {
      const fields = collectionFields(collection);
      scopeKey({ entryId: "", locale });
      const { rows } = await pool.query<{ id: string; content: Content }>(
        `SELECT e.id,coalesce(s.content,'{}'::jsonb) || coalesce(d.content,'{}'::jsonb) AS content
         FROM cms_entries e LEFT JOIN cms_drafts d ON d.entry_id=e.id AND d.scope=$2
         LEFT JOIN cms_drafts s ON s.entry_id=e.id AND s.scope=''
         WHERE e.kind='collections' AND e.model=$1 AND e.deleted_at IS NULL
         ORDER BY e.position NULLS LAST,e.id`,
        [collection, locale],
      );
      return rows.map((row) => ({ id: row.id, content: computeFields(fields, row.content) }));
    },
    publishedItemRows,
    async readCollection<N extends CollectionName<C>>(
      collection: N,
      locale: string,
    ): Promise<CollectionItem<C, N>[]> {
      const rows = await publishedItemRows(collection, locale);
      return publishedItems(collection, locale, rows) as CollectionItem<C, N>[];
    },
    async readCollectionItem<N extends CollectionName<C>>(
      collection: N,
      id: string,
      locale: string,
    ): Promise<CollectionItem<C, N> | null> {
      if (!uuid.test(id)) return null;
      const [row] = await publishedItemRows(collection, locale, id);
      return row ? (publishedItem(collection, locale, row) as CollectionItem<C, N>) : null;
    },
    publishedItem,
    publishedItems,
    async mediaUsage(id: string) {
      const { rows } = await pool.query<{
        entryId: string;
        title: string;
        scope: string;
        status: "draft" | "live" | "trash";
      }>(
        `WITH uses AS (
          SELECT entry_id,scope,content,path,'draft' AS status FROM cms_drafts
          UNION ALL
          SELECT h.entry_id,h.scope,h.content,h.path,'live' FROM cms_history h
          JOIN cms_drafts d ON (d.entry_id,d.scope,d.live_revision)=(h.entry_id,h.scope,h.revision)
          WHERE lower(jsonb_path_query_array(h.content,'lax $.**.id')::text)::jsonb @> jsonb_build_array($1::text)
        )
        SELECT e.id AS "entryId",coalesce(${titleOf("u.content", 7)},nullif(u.content->>'name',''),nullif(u.path,''),
          (SELECT coalesce(${titleOf("d.content", 7)},nullif(d.path,'')) FROM cms_drafts d
          WHERE d.entry_id=e.id AND (d.scope='' OR d.scope=ANY($5::text[]))
            AND coalesce(${titleOf("d.content", 7)},nullif(d.path,'')) IS NOT NULL
          ORDER BY (d.scope=$6) DESC,d.scope LIMIT 1), e.model) AS title,
          u.scope,CASE WHEN e.deleted_at IS NOT NULL THEN 'trash' ELSE u.status END AS status
        FROM uses u JOIN cms_entries e ON e.id=u.entry_id
        WHERE ${configuredModel} AND (u.scope='' OR u.scope=ANY($5::text[]))
          AND lower(jsonb_path_query_array(u.content,'lax $.** ? (exists (@.alt)).id')::text)::jsonb @> jsonb_build_array($1::text)
        ORDER BY status,title,e.id,u.scope LIMIT 51`,
        [id.toLowerCase(), ...models, config.locales, config.defaultLocale, rowLabels],
      );
      return { items: rows.slice(0, 50), more: rows.length > 50 };
    },
    async listMedia(
      offset: number,
      search = "",
      filter: "all" | "landscape" | "portrait" | "square" | "duplicates" = "all",
    ) {
      return (
        await pool.query<
          Media & { filename: string | null; variant_widths: number[]; duplicate: boolean }
        >(
          `SELECT * FROM (
          SELECT m.id,m.url,m.width,m.height,m.bytes,m.variant_widths,m.created_at,
           coalesce(m.filename, CASE WHEN m.pathname LIKE '/%' THEN regexp_replace(m.pathname,'^.*/','') END) AS filename,
           EXISTS(SELECT 1 FROM cms_image_fingerprints other JOIN cms_media ready ON ready.id=other.id
             WHERE other.digest=f.digest AND other.id<>m.id AND ready.url IS NOT NULL) AS duplicate
          FROM cms_media m LEFT JOIN cms_image_fingerprints f ON f.id=m.id
          WHERE m.url='/api/cms/media/'||m.id::text
        ) images WHERE strpos(lower(coalesce(filename,'')),lower($2)) > 0
         AND CASE $3::text WHEN 'landscape' THEN width>height WHEN 'portrait' THEN height>width WHEN 'square' THEN width=height WHEN 'duplicates' THEN duplicate ELSE true END
        ORDER BY created_at DESC,id LIMIT 25 OFFSET $1`,
          [offset, search.trim(), filter],
        )
      ).rows.map(withSources);
    },
    deletePage: (entryId: string) => deleteEntry("pages", entryId),
    async translationSource(scope: Scope, source: string) {
      if (!scope.locale || source === scope.locale || !config.locales.includes(source))
        throw new Error("Invalid source language");
      const { rows } = await pool.query<{ content: Content; changed: boolean }>(
        `
        SELECT s.content, t.published_at IS NOT NULL AND s.content IS DISTINCT FROM (
          SELECT h.content FROM cms_history h
          WHERE h.entry_id=s.entry_id AND h.scope=s.scope AND h.published_at<=t.published_at
          ORDER BY h.revision DESC LIMIT 1
        ) AS changed
        FROM cms_entries e JOIN cms_drafts s ON e.id=s.entry_id
        LEFT JOIN cms_drafts d ON d.entry_id=e.id AND d.scope=$5
        LEFT JOIN cms_history t ON (t.entry_id,t.scope,t.revision)=(d.entry_id,d.scope,d.live_revision)
        WHERE e.id=$1 AND s.scope=$6 AND e.deleted_at IS NULL AND ${configuredModel}`,
        [scope.entryId, ...models, scopeKey(scope)[1], source],
      );
      return rows[0] ?? null;
    },
    async readDraft(scope: Scope): Promise<Draft | null> {
      const { rows } = await pool.query<Draft & { kind: Kind; model: string }>(
        "SELECT revision, content, path, kind, model FROM cms_drafts JOIN cms_entries ON id=entry_id WHERE entry_id=$1 AND scope=$2 AND deleted_at IS NULL",
        scopeKey(scope),
      );
      const [row] = rows;
      if (!row) return null;
      const { kind, model, ...draft } = row;
      const fields = kindFields(config, kind, model);
      return fields ? { ...draft, content: storedFields(fields, draft.content) } : draft;
    },
    async readPreview(scope: Scope, liveShared = false): Promise<Snapshot | null> {
      const row = await document(scope, false, liveShared);
      return row ? { content: row.content, path: row.path } : null;
    },
    saveDraftWithPublication,
    async saveDraft(
      scope: Scope,
      expected: number,
      snapshot: Snapshot,
      options?: { lockPagePath: boolean },
    ) {
      return (await saveDraftWithPublication(scope, expected, snapshot, options)).revision;
    },
    async publicationReview(scope: Scope, includeLinks = false) {
      const [, selected] = scopeKey(scope);
      const { rows } = await pool.query<{
        scope: string;
        revision: number;
        content: Content | null;
        path: string | null;
      }>(
        `SELECT d.scope,d.live_revision AS revision,h.content,h.path
        FROM cms_entries e JOIN cms_drafts d ON d.entry_id=e.id
        LEFT JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
          AND d.scope IN ('',$5)
        WHERE e.id=$1 AND e.deleted_at IS NULL AND ${configuredModel}
          AND d.live_revision IS NOT NULL AND (d.scope='' OR d.scope=ANY($6::text[]))`,
        [scope.entryId, ...models, selected, config.locales],
      );
      function live(key: string) {
        const row = rows.find((item) => item.scope === key);
        return row?.content
          ? { revision: row.revision, content: row.content, path: row.path }
          : null;
      }
      const locales = config.locales.filter((code) => rows.some((item) => item.scope === code));
      const targets = includeLinks
        ? (
            await pool.query<{ id: string; locale: string }>(
              `SELECT e.id,d.scope AS locale FROM cms_entries e JOIN cms_drafts d ON d.entry_id=e.id
        WHERE d.public_path IS NOT NULL AND d.scope=ANY($1::text[]) AND e.deleted_at IS NULL AND ${configuredModel}`,
              [scope.locale ? [scope.locale] : locales, ...models],
            )
          ).rows
        : [];
      return { translation: selected ? live(selected) : null, shared: live(""), locales, targets };
    },
    publish(
      scope: Scope,
      expected: number,
      refreshToken?: string,
      review?: { sharedRevision: number | null; locales: string[] },
    ) {
      return withLockedDraft(scope, expected, async (client, key, fields, draft, host, kind) => {
        const hostPage = host || kind === "collections";
        await lockRoutes(client);
        if (!draft) throw new Error("Missing draft");
        const imageIds = new Set<string>();
        validateContent(
          fields,
          scope.locale === null ? "shared" : "localized",
          storedFields(fields, draft.content),
          "publish",
          (id) => imageIds.add(id.toLowerCase()),
        );
        let publicPath: string | null = null;
        const ids = Array.from(imageIds);
        if (ids.length) {
          const result = await client.query(
            "SELECT id FROM cms_media WHERE id=ANY($1::uuid[]) AND url='/api/cms/media/'||id::text",
            [ids],
          );
          if (result.rowCount !== ids.length) throw new Error("Unknown or incomplete image upload");
        }
        if (scope.locale !== null) {
          if (!hostPage) {
            await assertRoutesReconciled(client, config);
            if (!draft.path) throw new Error("Missing publication path");
            publicPath = publicationPath(config, {
              entryId: scope.entryId,
              locale: scope.locale,
              path: draft.path,
            });
          }
          const shared = await client.query<{ content: Content; revision: number }>(
            "SELECT h.content,h.revision FROM cms_drafts d JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision) WHERE d.entry_id=$1 AND d.scope=''",
            [scope.entryId],
          );
          if (review && (shared.rows[0]?.revision ?? null) !== review.sharedRevision)
            throw new Error("Shared fields changed. Review the publication again.");
          validateLiveShared(fields, storedFields(fields, shared.rows[0]?.content ?? {}));
        } else if (review) {
          const { rows } = await client.query<{ scope: string }>(
            "SELECT scope FROM cms_drafts WHERE entry_id=$1 AND scope=ANY($2::text[]) AND live_revision IS NOT NULL",
            [scope.entryId, config.locales],
          );
          if (
            rows.length !== review.locales.length ||
            rows.some(({ scope }) => !review.locales.includes(scope))
          )
            throw new Error("Published translations changed. Review the publication again.");
        }
        const revision = expected + 1;
        if (publicPath !== null) {
          await client.query(
            `INSERT INTO cms_route_redirects(source_path,entry_id,scope)
             SELECT public_path,entry_id,scope FROM cms_drafts
             WHERE entry_id=$1 AND scope=$2 AND public_path<>$3
             ON CONFLICT(source_path) DO UPDATE SET entry_id=excluded.entry_id,scope=excluded.scope`,
            [...key, publicPath],
          );
        }
        await client.query(
          "INSERT INTO cms_history(entry_id,scope,revision,content,path) VALUES ($1,$2,$3,$4,$5)",
          [...key, revision, storedFields(fields, draft.content), draft.path],
        );
        await client.query(
          "UPDATE cms_drafts SET revision=$3, live_revision=$3, public_path=$4 WHERE entry_id=$1 AND scope=$2",
          [...key, revision, publicPath],
        );
        if (publicPath !== null)
          await client.query(
            "DELETE FROM cms_route_redirects WHERE cms_path_key(source_path)=cms_path_key($1)",
            [publicPath],
          );
        await queueRefresh(client, key, refreshToken);
        return revision;
      });
    },
    async readPreviewDocument(scope: Scope, liveShared = false) {
      return document(scope, false, liveShared);
    },
    async readPublishedDocument(scope: Scope) {
      return document(scope, true);
    },
    async readPublished(scope: Scope, model?: string): Promise<PublishedSnapshot | null> {
      const row = await document(scope, true);
      return row && (!model || row.kind + "." + row.model === model)
        ? {
            content: row.content,
            path: row.path,
            firstPublishedAt: row.firstPublishedAt,
            publishedAt: row.publishedAt,
          }
        : null;
    },
    async readHostPage<
      M extends NonNullable<C["hostPages"]>[number] & keyof NonNullable<C["pages"]> & string,
    >(
      name: M,
      locale: string,
    ): Promise<ContentValues<Extract<NonNullable<C["pages"]>[M], Fields>> | null> {
      const fields = fieldsFor("pages", name);
      const { rows } = await pool.query<{ id: string }>(
        "SELECT id FROM cms_entries WHERE host_page AND model=$1",
        [name],
      );
      if (!rows[0]) return null;
      const row = await document({ entryId: rows[0].id, locale }, true);
      if (row) validatePublishedFields(fields, row.content);
      return (row?.content as ContentValues<Extract<NonNullable<C["pages"]>[M], Fields>>) ?? null;
    },
    unpublish(scope: Scope, expected: number, refreshToken?: string) {
      if (!scope.locale) throw new Error("Choose a translation to unpublish");
      return withLockedDraft(scope, expected, async (client, key) => {
        await lockRoutes(client);
        await client.query(
          `INSERT INTO cms_route_redirects(source_path,entry_id,scope)
          SELECT public_path,entry_id,scope FROM cms_drafts WHERE entry_id=$1 AND scope=$2 AND public_path IS NOT NULL
          ON CONFLICT(source_path) DO UPDATE SET entry_id=excluded.entry_id,scope=excluded.scope`,
          key,
        );
        const result = await client.query(
          "UPDATE cms_drafts SET revision=revision+1,live_revision=NULL,public_path=NULL WHERE entry_id=$1 AND scope=$2 AND live_revision IS NOT NULL",
          key,
        );
        if (!result.rowCount) throw new Error("Translation is not published");
        await queueRefresh(client, key, refreshToken);
        return expected + 1;
      });
    },
    async history(scope: Scope): Promise<Publication[]> {
      return (
        await pool.query<Publication>(
          'SELECT revision,content,path,published_at AS "publishedAt" FROM cms_history WHERE entry_id=$1 AND scope=$2 ORDER BY revision DESC',
          scopeKey(scope),
        )
      ).rows;
    },
    restoreDraft(
      scope: Scope,
      expected: number,
      publication: number,
      options?: { lockPagePath: boolean },
    ) {
      return withLockedDraft(
        scope,
        expected,
        async (client, key, fields, draft, _hostPage, kind) => {
          const snapshot = (
            await client.query<Snapshot>(
              "SELECT content,path FROM cms_history WHERE entry_id=$1 AND scope=$2 AND revision=$3",
              [...key, publication],
            )
          ).rows[0];
          if (!snapshot) throw new Error("Unknown publication");
          snapshot.content = storedFields(fields, snapshot.content);
          validateContent(
            fields,
            scope.locale === null ? "shared" : "localized",
            snapshot.content,
            "draft",
          );
          await client.query(
            "UPDATE cms_drafts SET content=$3,path=$4,revision=$5 WHERE entry_id=$1 AND scope=$2",
            [
              ...key,
              snapshot.content,
              options?.lockPagePath && kind === "pages" ? (draft?.path ?? null) : snapshot.path,
              expected + 1,
            ],
          );
          return expected + 1;
        },
      );
    },
  };
}
const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const itemId = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
