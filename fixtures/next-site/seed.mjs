import { openStore } from "@7ovr/cms/postgres";
import { site } from "./site.mjs";
import { connect } from "@7ovr/core/postgres";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL for an empty example database.");
const pool = connect(process.env.DATABASE_URL);
try {
  const { rowCount } = await pool.query("SELECT 1 FROM cms_entries LIMIT 1");
  if (rowCount) throw new Error("Use an empty example database.");
  const store = openStore(site, pool);
  const entryId = await store.createEntry("pages", "home");
  for (const [locale, title] of [
    ["pl", "Witamy"],
    ["en", "Welcome"],
  ]) {
    const scope = { entryId, locale };
    const revision = await store.saveDraft(scope, 0, { content: { title }, path: "/" });
    await store.publish(scope, revision);
  }
} finally {
  await pool.end();
}
