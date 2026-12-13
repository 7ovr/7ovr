#!/usr/bin/env node
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { databaseUrl } from "@/postgres/env";
import { openStore } from "@/postgres/index";

const [file, option, ...rest] = process.argv.slice(2);
if (!file || file.startsWith("-") || (option && option !== "--apply") || rest.length)
  throw new Error("Usage: cms-routes <config-file> [--apply]");
const url = databaseUrl();
const module = await import(pathToFileURL(resolve(file)).href);
const store = openStore(module.site ?? module.default ?? module.cms?.config, url);
try {
  const changes = await store.reconcileRoutes(option === "--apply");
  console.log(JSON.stringify({ applied: option === "--apply", changes }, null, 2));
} finally {
  await store.close();
}
