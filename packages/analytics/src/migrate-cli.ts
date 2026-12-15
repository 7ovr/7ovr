#!/usr/bin/env node
import { databaseUrl } from "@7ovr/core/cli";
import { migrate } from "@/postgres";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--shared-auth"))
  throw new Error("Usage: analytics-migrate [--shared-auth]");
await migrate(databaseUrl(), { sharedAuth: args.includes("--shared-auth"), progress: console.log });
console.log("Analytics database is up to date.");
