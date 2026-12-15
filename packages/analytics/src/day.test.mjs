import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  daySpan,
  isDay,
  localDay,
  resolveRange,
  retentionCutoff,
  validateTimeZone,
} from "../dist/day.js";

test("server days follow the configured IANA time zone", () => {
  const instant = new Date("2026-03-29T23:30:00Z");
  assert.equal(localDay(instant, "UTC"), "2026-03-29");
  assert.equal(localDay(instant, "Europe/Warsaw"), "2026-03-30");
  assert.equal(localDay(instant, "America/Los_Angeles"), "2026-03-29");
  assert.equal(localDay(new Date("2026-12-31T10:30:00Z"), "Pacific/Kiritimati"), "2027-01-01");
  assert.equal(validateTimeZone("Europe/Warsaw"), "Europe/Warsaw");
  assert.throws(() => validateTimeZone("Mars/Olympus"), RangeError);
});

test("ranges are inclusive and presets end today", () => {
  const retained = "2025-04-01";
  assert.deepEqual(resolveRange({ preset: "30d" }, "2026-03-31", retained), {
    from: "2026-03-02",
    to: "2026-03-31",
    preset: "30d",
    clamped: false,
  });
  assert.deepEqual(resolveRange({ preset: "7d" }, "2026-03-01", retained), {
    from: "2026-02-23",
    to: "2026-03-01",
    preset: "7d",
    clamped: false,
  });
  assert.deepEqual(resolveRange({ preset: "today" }, "2026-03-01", retained), {
    from: "2026-03-01",
    to: "2026-03-01",
    preset: "today",
    clamped: false,
  });
  assert.deepEqual(resolveRange({ preset: "yesterday" }, "2026-03-01", retained), {
    from: "2026-02-28",
    to: "2026-02-28",
    preset: "yesterday",
    clamped: false,
  });
  assert.equal(daySpan("2024-02-28", "2024-03-01"), 3);
  assert.equal(addDays("2026-10-25", 1), "2026-10-26");
  assert.throws(() =>
    resolveRange({ from: "2026-03-02", to: "2026-03-01" }, "2026-03-31", retained),
  );
  assert.throws(() =>
    resolveRange({ from: "2000-01-01", to: "2026-03-01" }, "2026-03-31", "2000-01-01"),
  );
  assert.equal(retentionCutoff("2026-12-31", 365), "2026-01-01");
  for (const value of ["2026-02-29", "2026-13-01", "26-01-01", "1999-12-31", 20260101])
    assert.equal(isDay(value), false);
  assert.equal(isDay("2028-02-29"), true);
});

test("ranges stay inside retained history and never reach the future", () => {
  const today = "2026-03-31";
  const retained = retentionCutoff(today, 30);
  assert.equal(retained, "2026-03-02");
  assert.deepEqual(resolveRange({ preset: "365d" }, today, retained), {
    from: retained,
    to: today,
    preset: "365d",
    clamped: true,
  });
  assert.deepEqual(resolveRange({ from: "2026-01-01", to: "2026-03-05" }, today, retained), {
    from: retained,
    to: "2026-03-05",
    preset: null,
    clamped: true,
  });
  for (const range of [
    { from: "2026-03-30", to: "2026-04-01" },
    { from: "2026-01-01", to: "2026-03-01" },
  ])
    assert.throws(() => resolveRange(range, today, retained), RangeError);
  assert.throws(() => resolveRange({ preset: "yesterday" }, today, today), RangeError);
  assert.equal(resolveRange({ preset: "today" }, today, today).from, today);
});
