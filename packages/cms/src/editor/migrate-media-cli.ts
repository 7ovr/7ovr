#!/usr/bin/env node
import { databaseUrl } from "@7ovr/core/cli";
import { connect } from "@7ovr/core/postgres";
import { parseArgs } from "node:util";
import { blobTransfer, transferMedia } from "@/editor/migrate-media";

const { values } = parseArgs({
  options: {
    apply: { type: "boolean" },
    "retire-public": { type: "boolean" },
    limit: { type: "string", default: "25" },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(
    "Usage: cms-migrate-media [--retire-public] [--limit 1..1000] [--apply]\nPreview only unless --apply is passed. Retirement permanently deletes verified public originals.",
  );
  process.exit(0);
}
const pool = connect(databaseUrl());
const retire = values["retire-public"] === true;
const action = retire ? "retire public originals" : "copy to private storage";
try {
  const result = await transferMedia(pool, {
    retire,
    limit: Number(values.limit),
    ...(values.apply
      ? {
          storage: blobTransfer(
            process.env.CMS_LEGACY_BLOB_TOKEN ?? "",
            process.env.CMS_PRIVATE_BLOB_TOKEN ?? "",
          ),
        }
      : {}),
    progress: (count) => console.log("Verified and completed", count),
  });
  console.log(
    values.apply ? "Applied" : "Preview",
    action,
    "— matched",
    result.matched,
    "in this batch.",
  );
  if (result.matched)
    console.log(
      values.apply
        ? "Repeat until no eligible objects remain."
        : "No objects changed. Pass --apply to execute this batch.",
    );
} catch (error) {
  // Never print storage SDK errors, which may contain URLs or credentials.
  const reason =
    error instanceof Error && error.constructor === Error && /^[A-Za-z ]+$/.test(error.message)
      ? error.message
      : "Check database access, migrations, tokens and object metadata";
  console.error("Media migration stopped.", reason + ". Rerun to resume.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
