import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describePruneSettings,
  missingPruneSettings,
  parsePruneArgs,
  prune,
  pruneSettings,
} from "../dist/prune.js";

test("retention cleanup previews by default and validates flags", () => {
  assert.deepEqual(parsePruneArgs([]), { apply: false, limit: 1000, batches: 100 });
  assert.deepEqual(
    parsePruneArgs([
      "--apply",
      "--limit",
      "50",
      "--batches",
      "3",
      "--retention-days",
      "730",
      "--time-zone",
      "Europe/Warsaw",
    ]),
    { apply: true, limit: 50, batches: 3, retentionDays: 730, timeZone: "Europe/Warsaw" },
  );
  for (const args of [
    ["--force"],
    ["--limit"],
    ["--limit", "0"],
    ["--limit", "1.5"],
    ["--apply", "--apply"],
    ["--limit", "5", "--limit", "6"],
    ["--retention-days", "3651"],
    ["--time-zone"],
    ["--time-zone", "--apply"],
  ])
    assert.throws(() => parsePruneArgs(args), /Usage/);
});

test("applying cleanup refuses silent defaults and names the effective settings", () => {
  const apply = parsePruneArgs(["--apply"]);
  assert.throws(() => pruneSettings(apply, {}), { message: missingPruneSettings });
  assert.throws(() => pruneSettings(apply, { ANALYTICS_RETENTION_DAYS: "400" }), /--time-zone/);
  assert.throws(() => pruneSettings(apply, { ANALYTICS_TIME_ZONE: "UTC" }), /--retention-days/);
  assert.throws(
    () => pruneSettings(apply, { ANALYTICS_RETENTION_DAYS: "", ANALYTICS_TIME_ZONE: "UTC" }),
    /retention period/,
  );
  const fromEnvironment = pruneSettings(apply, {
    ANALYTICS_RETENTION_DAYS: "400",
    ANALYTICS_TIME_ZONE: "Europe/Warsaw",
  });
  assert.deepEqual(fromEnvironment, {
    options: {},
    sources: { retentionDays: "ANALYTICS_RETENTION_DAYS", timeZone: "ANALYTICS_TIME_ZONE" },
  });
  assert.equal(
    describePruneSettings(
      { retentionDays: 400, timeZone: "Europe/Warsaw" },
      fromEnvironment.sources,
    ),
    "Retention: 400 days (ANALYTICS_RETENTION_DAYS). Time zone: Europe/Warsaw (ANALYTICS_TIME_ZONE).",
  );
  const flags = pruneSettings(
    parsePruneArgs(["--apply", "--retention-days", "90", "--time-zone", "UTC"]),
    { ANALYTICS_RETENTION_DAYS: "400" },
  );
  assert.deepEqual(flags.options, { retentionDays: 90, timeZone: "UTC" });
  assert.deepEqual(flags.sources, { retentionDays: "--retention-days", timeZone: "--time-zone" });
  const preview = pruneSettings(parsePruneArgs([]), {});
  assert.deepEqual(preview.options, {});
  assert.match(
    describePruneSettings({ retentionDays: 365, timeZone: "UTC" }, preview.sources),
    /365 days \(default\).*UTC \(default\).*may differ/,
  );
});

function fakePurge(batches, calls = []) {
  return async (policy) => {
    calls.push(policy);
    if (!policy.apply)
      return {
        cutoff: "2025-01-01",
        matched: 10,
        deleted: 0,
        gaps: 0,
        paths: 0,
        more: true,
        remaining: true,
      };
    const { deleted, more = false, remaining = more, analyzed = false } = batches.shift();
    return {
      cutoff: "2025-01-01",
      matched: deleted,
      deleted,
      gaps: 0,
      paths: 1,
      more,
      remaining,
      analyzed,
    };
  };
}

test("applying cleanup stops after the last batch or the batch limit", async () => {
  const calls = [];
  const log = [];
  const batches = [
    { deleted: 10, more: true },
    { deleted: 10, more: true },
    { deleted: 4, analyzed: true },
  ];
  const purge = fakePurge(batches, calls);
  assert.deepEqual(
    await prune(purge, { apply: false, limit: 10, batches: 5 }, (m) => log.push(m)),
    {
      deleted: 0,
      paths: 0,
      more: true,
    },
  );
  assert.match(log[0], /10\+ daily rows before 2025-01-01/);
  assert.deepEqual(await prune(purge, { apply: true, limit: 10, batches: 5 }, (m) => log.push(m)), {
    deleted: 24,
    paths: 3,
    more: false,
  });
  assert.equal(
    log.at(-1),
    "Deleted 24 daily rows before 2025-01-01 and 3 unused paths. Table statistics were refreshed.",
  );
  batches.push({ deleted: 10, more: true }, { deleted: 10, more: true });
  assert.deepEqual(await prune(purge, { apply: true, limit: 10, batches: 2 }, (m) => log.push(m)), {
    deleted: 20,
    paths: 2,
    more: true,
  });
  assert.match(log.at(-1), /More expired rows remain/);
  assert.equal(calls.filter((c) => c.apply).length, 5);
});

test("an exact final batch completes and locked rows stop the run without spinning", async () => {
  const log = [];
  const exact = fakePurge([{ deleted: 10, more: false }]);
  assert.deepEqual(await prune(exact, { apply: true, limit: 10, batches: 1 }, (m) => log.push(m)), {
    deleted: 10,
    paths: 1,
    more: false,
  });
  const calls = [];
  const locked = fakePurge([{ deleted: 3, more: false, remaining: true }], calls);
  assert.deepEqual(
    await prune(locked, { apply: true, limit: 10, batches: 50 }, (m) => log.push(m)),
    {
      deleted: 3,
      paths: 1,
      more: true,
    },
  );
  assert.equal(calls.length, 1);
  assert.match(log.at(-1), /locked by another transaction/);
});
