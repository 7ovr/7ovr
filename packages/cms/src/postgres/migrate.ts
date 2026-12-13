import { readFile } from "node:fs/promises";
import { openDatabase, runMigrations, type Pool } from "@7ovr/core/postgres";

const migrations = ["001-initial.sql", "002-trash-media.sql", "003-pending-refreshes.sql"];

export async function migrate(source: string | Pool): Promise<void> {
  const { pool, close } = openDatabase(source);
  try {
    const files = await Promise.all(
      migrations.map(async (name) => ({
        name,
        sql: await readFile(new URL("../../migrations/" + name, import.meta.url), "utf8"),
      })),
    );
    await runMigrations(pool, "cms", files);
  } finally {
    await close();
  }
}
