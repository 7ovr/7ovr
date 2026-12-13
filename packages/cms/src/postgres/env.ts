import { existsSync } from "node:fs";

export function databaseUrl() {
  for (const file of [".env.local", ".env"]) {
    if (!process.env.DATABASE_URL && existsSync(file)) process.loadEnvFile(file);
  }
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before running this command");
  return process.env.DATABASE_URL;
}
