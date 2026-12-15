#!/usr/bin/env node
import { existsSync } from "node:fs";
import { databaseUrl } from "@7ovr/core/cli";
import { createAnalytics } from "@/index";
import { describePruneSettings, parsePruneArgs, prune, pruneSettings } from "@/prune";

for (const file of [".env.local", ".env"]) if (existsSync(file)) process.loadEnvFile(file);
const options = parsePruneArgs(process.argv.slice(2));
const settings = pruneSettings(options, process.env);
const analytics = createAnalytics({ databaseUrl: databaseUrl(), ...settings.options });
try {
  console.log(describePruneSettings(analytics.settings(), settings.sources));
  const { more } = await prune(analytics.purgeExpired, options, console.log);
  if (more && options.apply) process.exitCode = 2;
} finally {
  await analytics.close();
}
