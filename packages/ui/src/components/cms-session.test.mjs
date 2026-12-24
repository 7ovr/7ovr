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

test("sign-out only reaches the matching owner and preserves independent CMS recovery", async (t) => {
  const { notifySignOut, onSignOut } = await import("@7ovr/ui/cms-session");
  const { promise, resolve } = Promise.withResolvers();
  let unrelated = 0;
  sessionStorage.setItem(recoverySlot, "copy");
  t.after(() => sessionStorage.removeItem(recoverySlot));
  t.after(onSignOut("cms", () => unrelated++));
  t.after(onSignOut("analytics", () => unrelated++));
  t.after(onSignOut("crm", resolve));
  notifySignOut("crm");
  await promise;
  assert.equal(unrelated, 0);
  assert.equal(sessionStorage.getItem(recoverySlot), "copy");
});

test("returning tabs notice a missed storage broadcast exactly once", async (t) => {
  const { onSignOut } = await import("@7ovr/ui/cms-session");
  const target = new EventTarget();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => data.get(key) ?? null },
  });
  globalThis.window = target;
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  t.after(() => {
    delete globalThis.window;
    delete globalThis.document;
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  let calls = 0;
  let checks = 0;
  const stop = onSignOut(
    "analytics",
    () => calls++,
    async () => {
      checks++;
      return true;
    },
  );
  try {
    data.set("7ovr:analytics:sign-out", "new");
    target.dispatchEvent(new Event("focus"));
    assert.equal(calls, 0);
    document.visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    target.dispatchEvent(new Event("focus"));
    assert.equal(calls, 1);
    data.clear();
    target.dispatchEvent(new Event("focus"));
    await Promise.resolve();
    document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(checks, 1);
    document.hasFocus = () => true;
    target.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    target.dispatchEvent(new Event("focus"));
    assert.equal(checks, 1);
    document.hasFocus = () => false;
    target.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    target.dispatchEvent(new Event("focus"));
    assert.equal(checks, 2);
    document.visibilityState = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    document.visibilityState = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    target.dispatchEvent(new Event("focus"));
    assert.equal(checks, 3);
    const frame = new EventTarget();
    document.activeElement = Object.assign(new EventTarget(), {
      tagName: "IFRAME",
      contentDocument: { defaultView: frame },
    });
    document.hasFocus = () => true;
    target.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    frame.dispatchEvent(new Event("focus"));
    assert.equal(checks, 3);
    const replacement = new EventTarget();
    document.activeElement.contentDocument = { defaultView: replacement };
    document.activeElement.dispatchEvent(new Event("load"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    document.hasFocus = () => false;
    frame.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    replacement.dispatchEvent(new Event("focus"));
    assert.equal(checks, 3);
    replacement.dispatchEvent(new Event("blur"));
    await new Promise((resolve) => setTimeout(resolve, 5));
    document.hasFocus = () => true;
    target.dispatchEvent(new Event("focus"));
    assert.equal(checks, 4);
    assert.equal(calls, 1);
  } finally {
    stop();
  }
});
