#!/usr/bin/env node
import { migrate } from "@/postgres/migrate";
import { databaseUrl } from "@7ovr/core/cli";

await migrate(databaseUrl(), console.log);
console.log("CMS database is up to date.");
