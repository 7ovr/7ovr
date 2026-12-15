import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorkLimit } from "../dist/work.js";

test("database work shares one instance limit and reports use at most half of it", async () => {
  const run = createWorkLimit(4);
  let release;
  const blocked = new Promise((resolve) => (release = resolve));
  const busy = () => "busy";
  const started = [
    run("report", () => blocked, busy),
    run("report", () => blocked, busy),
    run("report", () => blocked, busy),
    run("view", () => blocked, busy),
    run("view", () => blocked, busy),
    run("view", () => blocked, busy),
  ];
  release("done");
  assert.deepEqual(await Promise.all(started), ["done", "done", "busy", "done", "done", "busy"]);
  assert.equal(await run("report", async () => "again", busy), "again");
  await assert.rejects(
    run(
      "view",
      async () => {
        throw new Error("failed");
      },
      busy,
    ),
  );
  assert.equal(await run("view", async () => "free", busy), "free");
  assert.equal(await createWorkLimit(1)("report", async () => "one", busy), "one");
  assert.throws(() => createWorkLimit(0), RangeError);
});

test("held work keeps its slot after the response until it settles", async () => {
  const run = createWorkLimit(2);
  const busy = () => "busy";
  let fail;
  const outstanding = new Promise((_, reject) => (fail = reject));
  assert.equal(
    await run(
      "report",
      async (hold) => {
        hold(outstanding);
        return "answered";
      },
      busy,
    ),
    "answered",
  );
  assert.equal(await run("report", async () => "second", busy), "busy");
  assert.equal(await run("view", async () => "view", busy), "view");
  fail(new Error("late"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await run("report", async () => "free", busy), "free");
});
