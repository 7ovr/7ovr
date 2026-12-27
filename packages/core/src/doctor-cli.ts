#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { parseEnv, parseArgs } from "node:util";
import {
  configuration,
  detect,
  example,
  inspectDatabase,
  includeOwner,
  inspectSite,
  nextGuidance,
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
  let selected = args.length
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
  if (!independent) selected = includeOwner(selected, detect());
  let site: unknown;
  if (values.site) {
    try {
      site = JSON.parse(readFileSync(values.site, "utf8"));
    } catch {
      console.error("Cannot read --site. Provide a readable JSON file.");
      process.exitCode = 2;
      return;
    }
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
  if (["js", "ts", "mjs", "mts"].some((extension) => existsSync("next.config." + extension)))
    for (const tip of nextGuidance(selected)) console.log(tip);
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
      await inspectSite(site, routes);
    } catch (error) {
      const detail =
        error instanceof Error &&
        /^(Published paths differ|Update the CMS|Public path collision|Reserved locale prefix|Unknown route locale|Duplicate published translation|Path collides with locale prefix|Invalid |Expected |Configure |Default locale)/.test(
          error.message,
        )
          ? error.message.replace(/\p{Cc}/gu, " ").slice(0, 180)
          : "Check the site configuration and route definitions.";
      issues.push("CMS site check failed. " + detail);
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
