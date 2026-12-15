import type { RetentionCleanup, RetentionResult } from "@/postgres";

export const pruneUsage =
  "Usage: analytics-prune [--apply] [--retention-days <days>] [--time-zone <IANA zone>] [--limit <rows per batch>] [--batches <maximum batches>]";

export const missingPruneSettings =
  "analytics-prune --apply needs the retention period and time zone the site uses. Pass --retention-days and --time-zone, or set ANALYTICS_RETENTION_DAYS and ANALYTICS_TIME_ZONE. Options passed to createAnalytics in code are not visible to this command. To prune with the site's own configuration, call analytics.purgeExpired from a scheduled route.";

export interface PruneOptions {
  apply: boolean;
  limit: number;
  batches: number;
  retentionDays?: number;
  timeZone?: string;
}

const numericFlags = {
  "--limit": ["limit", 10000],
  "--batches": ["batches", 10000],
  "--retention-days": ["retentionDays", 3650],
} as const;

export function parsePruneArgs(args: readonly string[]) {
  const options: PruneOptions = { apply: false, limit: 1000, batches: 100 };
  const seen = new Set<string>();
  for (let index = 0; index < args.length; index++) {
    const flag = args[index] ?? "";
    if (seen.has(flag)) throw new Error(pruneUsage);
    seen.add(flag);
    if (flag === "--apply") {
      options.apply = true;
      continue;
    }
    const raw = args[++index];
    if (flag === "--time-zone") {
      if (!raw || raw.startsWith("--")) throw new Error(pruneUsage);
      options.timeZone = raw;
      continue;
    }
    if (!Object.hasOwn(numericFlags, flag)) throw new Error(pruneUsage);
    const [name, max] = numericFlags[flag as keyof typeof numericFlags];
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw new Error(pruneUsage);
    options[name] = value;
  }
  return options;
}

export interface PruneSettings {
  options: { retentionDays?: number; timeZone?: string };
  sources: { retentionDays: string; timeZone: string };
}

export function pruneSettings(
  options: PruneOptions,
  env: Readonly<Record<string, string | undefined>>,
): PruneSettings {
  const source = (flag: string, value: unknown, variable: string) =>
    value !== undefined ? flag : env[variable] ? variable : "default";
  const sources = {
    retentionDays: source("--retention-days", options.retentionDays, "ANALYTICS_RETENTION_DAYS"),
    timeZone: source("--time-zone", options.timeZone, "ANALYTICS_TIME_ZONE"),
  };
  if (options.apply && (sources.retentionDays === "default" || sources.timeZone === "default"))
    throw new Error(missingPruneSettings);
  return {
    options: {
      ...(options.retentionDays !== undefined && { retentionDays: options.retentionDays }),
      ...(options.timeZone !== undefined && { timeZone: options.timeZone }),
    },
    sources,
  };
}

export function describePruneSettings(
  effective: { retentionDays: number; timeZone: string },
  sources: PruneSettings["sources"],
) {
  const unset =
    sources.retentionDays === "default" || sources.timeZone === "default"
      ? " Defaults may differ from the site's createAnalytics options."
      : "";
  return `Retention: ${effective.retentionDays} days (${sources.retentionDays}). Time zone: ${effective.timeZone} (${sources.timeZone}).${unset}`;
}

export async function prune(
  purge: (policy: RetentionCleanup) => Promise<RetentionResult & { analyzed?: boolean }>,
  options: PruneOptions,
  log: (message: string) => void,
) {
  if (!options.apply) {
    const preview = await purge({ limit: options.limit });
    log(
      `Preview: ${preview.matched}${preview.more ? "+" : ""} daily rows before ${preview.cutoff} would be deleted. Add --apply to delete them.`,
    );
    return { deleted: 0, paths: 0, more: preview.more };
  }
  let deleted = 0;
  let paths = 0;
  let cutoff = "";
  for (let batch = 1; batch <= options.batches; batch++) {
    const result = await purge({ limit: options.limit, apply: true });
    deleted += result.deleted;
    paths += result.paths;
    cutoff = result.cutoff;
    if (result.more) continue;
    const summary = `Deleted ${deleted} daily rows before ${cutoff} and ${paths} unused paths.`;
    const statistics = result.analyzed ? " Table statistics were refreshed." : "";
    if (result.remaining) {
      log(
        `${summary}${statistics} Other expired rows are locked by another transaction; run the command again later.`,
      );
      return { deleted, paths, more: true };
    }
    log(summary + statistics);
    return { deleted, paths, more: false };
  }
  log(
    `Deleted ${deleted} daily rows before ${cutoff} and ${paths} unused paths. More expired rows remain; run the command again.`,
  );
  return { deleted, paths, more: true };
}
