import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCollector,
  fullCheckMs,
  maxBackoffMs,
  storageCheckMs,
  storageState,
} from "../dist/collector.js";

const day = "2026-01-02";
const measured =
  (used, allocated = used) =>
  async () => ({ used, allocated });

test("database failures back off exponentially and record gaps once", async () => {
  const collector = createCollector({ budgetBytes: 100, warn: () => {}, clock: () => 0 });
  collector.failed(0, "2026-01-01");
  assert.equal(await collector.admit(999, day, measured(1)), "unavailable");
  collector.failed(1000, "2026-01-01");
  assert.equal(await collector.admit(2999, day, measured(1)), "unavailable");
  for (let n = 0; n < 40; n++) collector.failed(0, "2026-01-01");
  assert.equal(await collector.admit(maxBackoffMs - 1, day, measured(1)), "unavailable");
  assert.equal(collector.retryAfterMs(0), maxBackoffMs);
  assert.deepEqual(collector.takeGaps(), [["2026-01-01", "unavailable"]]);
  collector.succeeded();
  assert.equal(await collector.admit(maxBackoffMs, day, measured(1)), undefined);
});

test("a cold collector waits for one shared storage check before any write", async () => {
  const collector = createCollector({ budgetBytes: 100, warn: () => {}, clock: () => 0 });
  let calls = 0;
  let finish;
  const measure = (gaps, checkedDay) => {
    calls++;
    assert.equal(checkedDay, day);
    return new Promise((resolve) => (finish = () => resolve({ used: 120, allocated: 120 })));
  };
  const admitted = [collector.admit(0, day, measure), collector.admit(0, day, measure)];
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(calls, 1);
  finish();
  assert.deepEqual(await Promise.all(admitted), ["storage", "storage"]);
  assert.equal(collector.state, "full");
});

test("a failed cold check pauses writes instead of letting them through", async () => {
  const collector = createCollector({ budgetBytes: 100, warn: () => {}, clock: () => 0 });
  const offline = async () => {
    throw new Error("offline");
  };
  assert.equal(await collector.admit(0, day, offline), "unavailable");
  assert.deepEqual(collector.takeGaps(), [[day, "unavailable"]]);
  assert.equal(collector.state, undefined);
});

test("storage checks warn near the budget, pause when full and resume after pruning", async () => {
  assert.equal(storageState(79, 100), "ok");
  assert.equal(storageState(80, 100), "warning");
  assert.equal(storageState(100, 100), "full");
  const warnings = [];
  const flushed = [];
  const collector = createCollector({
    budgetBytes: 100,
    warn: (m) => warnings.push(m),
    clock: () => 0,
  });
  collector.noteGap("2026-01-01", "overloaded");
  assert.equal(
    await collector.admit(0, day, async (gaps) => {
      flushed.push(...gaps);
      return { used: 85, allocated: 85 };
    }),
    undefined,
  );
  assert.deepEqual(flushed, [["2026-01-01", "overloaded"]]);
  assert.equal(collector.state, "warning");
  assert.match(warnings[0], /about 0\.0 MB of the 0\.0 MB budget/);
  let background = 0;
  assert.equal(
    await collector.admit(storageCheckMs.warning - 1, day, async () => {
      background++;
      return { used: 85, allocated: 85 };
    }),
    undefined,
  );
  assert.equal(background, 0);
  assert.equal(
    await collector.admit(storageCheckMs.warning, day, measured(120)),
    "storage",
    "the periodic check blocks the view that detects a full budget",
  );
  assert.equal(collector.state, "full");
  assert.match(warnings[1], /paused collection/);
  const full = storageCheckMs.warning;
  assert.equal(await collector.admit(full + 1, day, measured(120)), "storage");
  assert.equal(collector.retryAfterMs(full), fullCheckMs);
  assert.equal(await collector.admit(full + fullCheckMs, day, measured(40, 130)), undefined);
  assert.equal(collector.state, "ok");
  assert.match(warnings[2], /back under the budget/);
  assert.equal(warnings.length, 3);
});

test("full checks back off to an hour and a report can resume collection early", async () => {
  const collector = createCollector({ budgetBytes: 100, warn: () => {}, clock: () => 0 });
  let now = 0;
  const intervals = [];
  for (let n = 0; n < 5; n++) {
    await collector.admit(now, day, measured(100));
    const wait = collector.retryAfterMs(now);
    intervals.push(wait / 60000);
    now += wait;
  }
  assert.deepEqual(intervals, [10, 20, 40, 60, 60]);
  collector.observe({ used: 10, allocated: 200 }, now);
  assert.equal(await collector.admit(now + 1, day, measured(100)), undefined);
});

test("pending gaps stay bounded", () => {
  const collector = createCollector({ budgetBytes: 100, warn: () => {}, clock: () => 0 });
  for (let n = 1; n <= 40; n++)
    collector.noteGap(`2026-01-${String(n).padStart(2, "0")}`, "overloaded");
  assert.equal(collector.takeGaps().length, 16);
});

test("a slow failed check starts its backoff when the check completes", async () => {
  let time = 0;
  const collector = createCollector({ budgetBytes: 100, warn: () => {}, clock: () => time });
  const slow = async () => {
    time = 2000;
    throw new Error("timeout");
  };
  assert.equal(await collector.admit(0, day, slow), "unavailable");
  assert.equal(collector.retryAfterMs(0), 3000);
  let checks = 0;
  const counted = async () => {
    checks++;
    return { used: 1, allocated: 1 };
  };
  assert.equal(await collector.admit(2999, day, counted), "unavailable");
  assert.equal(checks, 0);
  time = 3000;
  assert.equal(await collector.admit(3000, day, counted), undefined);
  assert.equal(checks, 1);
});
