#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { parseEnv, parseArgs } from "node:util";
import {
  configuration,
  detect,
  example,
  inspectDatabase,
  inspectSite,
  packages,
  products,
} from "@/doctor";

const usage =
  "7ovr doctor [cms crm analytics] [--independent] [--database] [--site site.json]\n7ovr example cms [crm analytics] [--independent]";
async function main() {
  const {
    values,
    positionals: [action, ...args],
  } = parseArgs({
    allowPositionals: true,
    options: {
      database: { type: "boolean" },
      independent: { type: "boolean" },
      site: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  const selected = args.length
    ? products.filter((p) => args.includes(p))
    : action === "doctor"
      ? detect()
      : [];
  if (
    !selected.length ||
    (args.length && args.length !== selected.length) ||
    !["doctor", "example"].includes(action ?? "") ||
    (values.site !== undefined && (!values.site || !selected.includes("cms"))) ||
    (action === "example" && (values.database || values.site))
  ) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const independent = !!values.independent;
  if (action === "example") {
    console.log(example(selected, independent));
    return;
  }
  const env: NodeJS.ProcessEnv = {};
  for (const file of [".env", ".env.local"])
    if (existsSync(file)) Object.assign(env, parseEnv(readFileSync(file, "utf8")));
  Object.assign(env, process.env);
  const issues = [...packages(selected), ...configuration(selected, independent, env)];
  console.log(
    "Checking " +
      selected.join(", ") +
      " with " +
      (independent ? "separate sign-ins" : selected[0] + " sign-in") +
      ".",
  );
  if (
    selected.includes("cms") &&
    !env.CMS_LOCAL_MEDIA_DIRECTORY &&
    !(env.CMS_PRIVATE_BLOB_TOKEN ?? env.BLOB_READ_WRITE_TOKEN)
  )
    console.log("Image uploads require CMS_LOCAL_MEDIA_DIRECTORY or CMS_PRIVATE_BLOB_TOKEN.");
  let routes: Awaited<ReturnType<typeof inspectDatabase>>["routes"] = [];
  if (values.database) {
    if (env.DATABASE_URL && !issues.some((issue) => issue.startsWith("Set DATABASE_URL"))) {
      try {
        const result = await inspectDatabase(
          env.DATABASE_URL,
          selected,
          independent,
          !!values.site,
        );
        issues.push(...result.issues);
        routes = result.routes;
      } catch {
        issues.push(
          "Cannot read migration history. Check DATABASE_URL, access and table permissions.",
        );
      }
    }
  } else console.log("Database skipped. Use --database for a read-only migration check.");
  if (values.site) {
    try {
      await inspectSite(values.site, routes);
    } catch {
      issues.push(
        "Check the CMS site JSON for invalid fields, unknown locales, duplicate or reserved routes.",
      );
    }
  }
  for (const issue of issues) console.error(issue);
  if (issues.length) process.exitCode = 1;
  else console.log("All requested checks passed.");
}
try {
  await main();
} catch {
  console.error("Could not read the options, environment or installed packages.\n" + usage);
  process.exitCode = 2;
}
