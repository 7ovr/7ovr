import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { connect, transaction } from "@/postgres/connection";

const migrations = ["001-initial.sql", "002-trash-media.sql", "003-pending-refreshes.sql"];

export async function migrate(url: string): Promise<void> {
  const pool = connect(url);
  try {
    await transaction(pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('7ovr/cms:migrations'))");
      await client.query("CREATE TABLE IF NOT EXISTS cms_migrations (name text PRIMARY KEY)");
      const { rows } = await client.query<{ name: string }>(
        "SELECT name FROM cms_migrations ORDER BY name",
      );
      if (rows.length > migrations.length) throw new Error("Unknown CMS migration");
      for (const [index, name] of migrations.entries()) {
        const sql = (
          await readFile(new URL("../../migrations/" + name, import.meta.url), "utf8")
        ).replaceAll("\r\n", "\n");
        const fingerprint = name + ":" + createHash("sha256").update(sql).digest("hex");
        if (rows[index]?.name === fingerprint) continue;
        if (rows[index]) throw new Error("The applied CMS migration differs from " + name);
        await client.query(sql);
        await client.query("INSERT INTO cms_migrations(name) VALUES ($1)", [fingerprint]);
      }
    });
  } finally {
    await pool.end();
  }
}
