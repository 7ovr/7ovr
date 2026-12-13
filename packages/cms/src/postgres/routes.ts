import type { Pool, PoolClient } from "pg";
import { createRouteIndex } from "@/routing";
import { validatePublishedFields, type SiteConfig } from "@/schema";
import { transaction } from "@/postgres/connection";

export async function lockRoutes(client: PoolClient) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('7ovr/cms:routes'))");
}

export function reconcileRoutes(pool: Pool, config: SiteConfig, apply = false) {
  return transaction(pool, async (client) => {
    await lockRoutes(client);
    const { rows } = await client.query<{
      entryId: string;
      locale: string;
      kind: "pages" | "posts";
      hostPage: boolean;
      model: string;
      path: string | null;
      previous: string | null;
      content: Record<string, unknown>;
    }>(`SELECT e.id AS "entryId",e.kind,e.model,e.host_page AS "hostPage",d.scope AS locale,h.path,d.public_path AS previous,
      coalesce(s.content,'{}'::jsonb) || h.content AS content FROM cms_entries e
      JOIN cms_drafts d ON d.entry_id=e.id
      JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
      LEFT JOIN cms_drafts sd ON sd.entry_id=e.id AND sd.scope=''
      LEFT JOIN cms_history s ON (s.entry_id,s.scope,s.revision)=(sd.entry_id,sd.scope,sd.live_revision)
      WHERE d.scope<>'' ORDER BY e.id,d.scope`);
    const changes = [];
    const owners = new Map<string, string>();
    const identity = (path: string) => decodeURIComponent(path).toLowerCase().normalize("NFC");
    for (const row of rows) {
      const fields = config[row.kind]?.[row.model];
      let next: string | null = null;
      const hostPage = row.kind === "pages" && Boolean(config.hostPages?.includes(row.model));
      if (fields && hostPage === row.hostPage && config.locales.includes(row.locale)) {
        try {
          validatePublishedFields(fields, row.content);
          if (!row.hostPage) {
            if (!row.path) throw new Error("Missing published path");
            next = createRouteIndex(config, [{ ...row, path: row.path }]).paths[0];
            const owner = owners.get(identity(next));
            if (owner) throw new Error("Public path collision at " + next + " with " + owner);
            owners.set(identity(next), row.entryId + "/" + row.locale);
          }
        } catch (error) {
          throw new Error(
            `${row.kind}.${row.model} ${row.entryId}/${row.locale}: ${(error as Error).message}. Update the configuration or correct and publish the entry before retrying.`,
          );
        }
      }
      if (next !== row.previous)
        changes.push({ entryId: row.entryId, locale: row.locale, previous: row.previous, next });
    }
    const report = changes.map((change) => {
      const reusedBy = change.previous ? owners.get(identity(change.previous)) : undefined;
      return reusedBy && reusedBy !== change.entryId + "/" + change.locale
        ? { ...change, reusedBy }
        : change;
    });
    if (apply && changes.length) {
      for (const change of changes) {
        const key = [change.entryId, change.locale];
        await client.query(
          "UPDATE cms_drafts SET public_path=NULL WHERE entry_id=$1 AND scope=$2",
          key,
        );
        if (change.previous && !owners.has(identity(change.previous)))
          await client.query(
            `INSERT INTO cms_route_redirects(source_path,entry_id,scope) VALUES ($3,$1,$2)
          ON CONFLICT(source_path) DO UPDATE SET entry_id=excluded.entry_id,scope=excluded.scope`,
            [...key, change.previous],
          );
      }
      for (const change of changes) {
        if (!change.next) continue;
        await client.query("UPDATE cms_drafts SET public_path=$3 WHERE entry_id=$1 AND scope=$2", [
          change.entryId,
          change.locale,
          change.next,
        ]);
        await client.query(
          "DELETE FROM cms_route_redirects WHERE cms_path_key(source_path)=cms_path_key($1)",
          [change.next],
        );
      }
    }
    return report;
  });
}

export async function assertRoutesReconciled(client: PoolClient, config: SiteConfig) {
  const { rows } = await client.query<{
    entryId: string;
    locale: string;
    kind: "pages" | "posts";
    model: string;
    path: string;
    previous: string | null;
  }>(
    `SELECT e.id AS "entryId",d.scope AS locale,e.kind,e.model,h.path,d.public_path AS previous
     FROM cms_drafts d JOIN cms_entries e ON e.id=d.entry_id
     JOIN cms_history h ON (h.entry_id,h.scope,h.revision)=(d.entry_id,d.scope,d.live_revision)
     WHERE d.scope<>'' AND NOT e.host_page`,
  );
  for (const row of rows) {
    const active =
      config.locales.includes(row.locale) &&
      Object.hasOwn(config[row.kind] ?? {}, row.model) &&
      !(row.kind === "pages" && config.hostPages?.includes(row.model));
    const next = active ? createRouteIndex(config, [row]).paths[0] : null;
    if (next !== row.previous)
      throw new Error(
        "Published paths differ from this site configuration. Run cms-routes <config-file> then cms-routes <config-file> --apply before publishing.",
      );
  }
}
