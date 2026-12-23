import assert from "node:assert/strict";
import test from "node:test";
import { notifyCmsSignOut, onCmsSignOut, recoverySlot } from "@7ovr/ui/cms-session";

test("shared sign-out clears only recovery and tells other CMS tabs to reset", async (t) => {
  const removed = [];
  t.mock.method(Object.getPrototypeOf(sessionStorage), "removeItem", (key) => removed.push(key));
  const { promise, resolve } = Promise.withResolvers();
  const stop = onCmsSignOut(resolve);
  t.after(stop);
  notifyCmsSignOut();
  assert.deepEqual(removed, [recoverySlot]);
  await promise;
  assert.deepEqual(removed, [recoverySlot, recoverySlot]);
});

test("sign-out still broadcasts if storage is blocked", async (t) => {
  t.mock.method(Object.getPrototypeOf(sessionStorage), "removeItem", () => {
    throw new Error("blocked");
  });
  const { promise, resolve } = Promise.withResolvers();
  const stop = onCmsSignOut(resolve);
  t.after(stop);
  notifyCmsSignOut();
  await promise;
});
