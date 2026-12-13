#!/usr/bin/env node
import { existsSync } from "node:fs";
import { migrate } from "@/postgres";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--shared-auth"))
  throw new Error("Usage: crm-migrate [--shared-auth]");
for (const file of [".env.local", ".env"]) {
  if (!process.env.DATABASE_URL && existsSync(file)) process.loadEnvFile(file);
}
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before running this command");
await migrate(process.env.DATABASE_URL, { sharedAuth: args.includes("--shared-auth") });
console.log("CRM database is up to date.");
