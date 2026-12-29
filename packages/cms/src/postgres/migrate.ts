import { readFile } from "node:fs/promises";
import { openDatabase, runMigrations, type Pool } from "@7ovr/core/postgres";

const migrations = ["001-initial.sql", "002-trash-media.sql", "003-pending-refreshes.sql"];

export async function migrate(
  source: string | Pool,
  progress?: (message: string) => void,
): Promise<void> {
  const { pool, close } = openDatabase(source);
  try {
    const files = await Promise.all(
      migrations.map(async (name) => ({
        name,
        sql: await readFile(new URL("../../migrations/" + name, import.meta.url), "utf8"),
      })),
    );
    await runMigrations(pool, "cms", files);
    // Keep additive indexes out of the legacy CMS ledger so rollback still works.
    await runMigrations(
      pool,
      "cms_media",
      [
        {
          name: "001-live-images.sql",
          sql: "",
          online: {
            previousDigest: "c11539e72444f70d2fbe9d8e44b676b82f76f3f0f1f73549c5df62a2e7bd1136",
            indexes: [
              `CREATE INDEX cms_history_image_ids ON cms_history USING gin
        ((lower(jsonb_path_query_array(content, 'lax $.**.id')::text)::jsonb) jsonb_path_ops)`,
            ],
          },
        },
        {
          name: "002-private-transfers.sql",
          sql: `CREATE TABLE cms_media_transfers(
        id uuid PRIMARY KEY REFERENCES cms_media(id), digest text NOT NULL, source_etag text NOT NULL,
        source_host text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
      )`,
        },
        {
          name: "003-responsive-images.sql",
          sql: "ALTER TABLE cms_media ADD COLUMN variant_widths smallint[] NOT NULL DEFAULT '{}'",
        },
      ],
      progress,
    );
    await runMigrations(
      pool,
      "cms_library",
      [
        {
          name: "001-fingerprints.sql",
          sql: `
      CREATE TABLE cms_image_fingerprints (
        id uuid PRIMARY KEY REFERENCES cms_media(id) ON DELETE CASCADE,
        digest bytea NOT NULL
      );
      CREATE INDEX cms_image_digest ON cms_image_fingerprints(digest);
    `,
        },
      ],
      progress,
    );
    await runMigrations(
      pool,
      "cms_collections",
      [
        {
          name: "001-items.sql",
          sql: `
      DO $$
      DECLARE original text; names text[];
      BEGIN
        FOREACH original IN ARRAY ARRAY[
          'CHECKkind=ANYARRAY[''pages''::text,''posts''::text]',
          'CHECKdeleted_atISNULLORkind=''posts''::text'
        ] LOOP
          SELECT array_agg(conname) INTO names FROM pg_constraint
          WHERE conrelid = 'cms_entries'::regclass AND contype = 'c'
            AND regexp_replace(pg_get_constraintdef(oid), '[\\s()]', '', 'g') = original;
          IF coalesce(array_length(names, 1), 0) <> 1 THEN
            RAISE EXCEPTION 'Unexpected checks on cms_entries. Restore the original kind and trash checks before migrating.';
          END IF;
          EXECUTE format('ALTER TABLE cms_entries DROP CONSTRAINT %I', names[1]);
        END LOOP;
      END $$;
      ALTER TABLE cms_entries ADD CONSTRAINT cms_entries_kind_check
        CHECK (kind IN ('pages', 'posts', 'collections'));
      ALTER TABLE cms_entries ADD CONSTRAINT cms_entries_trash_check
        CHECK (deleted_at IS NULL OR kind IN ('posts', 'collections'));
      ALTER TABLE cms_entries ADD COLUMN position integer;
      CREATE INDEX cms_entries_collection_order ON cms_entries(model, position)
        WHERE kind = 'collections';
    `,
        },
      ],
      progress,
    );
  } finally {
    await close();
  }
}
