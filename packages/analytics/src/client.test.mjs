import assert from "node:assert/strict";
import { test } from "node:test";
import { createAnalyticsClient, serverSnapshot } from "@7ovr/analytics/client";

const key = "7ovr-analytics-consent";

function browser({ online = true, consentHeader = null } = {}) {
  const store = new Map();
  const session = new Map();
  const events = new EventTarget();
  const requests = [];
  const held = new Map();
  const chains = new Map();
  let tick = 0;
  const state = {
    online,
    consentHeader,
    consentStatus: 200,
    viewStatus: 204,
    viewHeaders: {},
    failWrites: false,
    enabled: true,
    jarSignals: false,
    fail: new Set(),
  };
  const jar = { id: null, issued: 0 };
  const storage = (map, failing = () => false) => ({
    getItem: (name) => map.get(name) ?? null,
    setItem: (name, value) => {
      if (failing()) throw new DOMException("Quota exceeded", "QuotaExceededError");
      map.set(name, String(value));
    },
    removeItem: (name) => map.delete(name),
  });
  globalThis.localStorage = storage(store, () => state.failWrites);
  globalThis.sessionStorage = storage(session);
  globalThis.window = {
    addEventListener: (...args) => events.addEventListener(...args),
    removeEventListener: (...args) => events.removeEventListener(...args),
  };
  globalThis.document = undefined;
  const locks = {
    request(name, task) {
      const run = (chains.get(name) ?? Promise.resolve()).then(() => task({ name }));
      chains.set(
        name,
        run.catch(() => {}),
      );
      return run;
    },
  };
  Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
  const respond = (url, init, entry) => {
    if (!state.online || state.fail.has(entry.route)) throw new TypeError("offline");
    if (url.endsWith("/consent") && init.method === "POST") {
      if (state.consentStatus !== 200) return new Response(null, { status: state.consentStatus });
      jar.id = state.enabled ? "v" + ++jar.issued : null;
      return Response.json(
        { consent: "granted", expiresAt: Date.now() + 86400000 },
        state.enabled ? {} : { headers: { "x-7ovr-analytics": "paused", "retry-after": "3600" } },
      );
    }
    if (url.endsWith("/consent")) jar.id = null;
    if (url.endsWith("/view")) {
      const signal =
        state.consentHeader ?? (state.jarSignals && !entry.cookie ? "consent-required" : null);
      return new Response(null, {
        status: state.viewStatus,
        headers: { ...(signal && { "x-7ovr-analytics": signal }), ...state.viewHeaders },
      });
    }
    return new Response(null, { status: 204 });
  };
  globalThis.fetch = async (url, init = {}) => {
    const method = init.method ?? "GET";
    const route = method + " " + url.slice(url.lastIndexOf("/"));
    const entry = { url, method, route, body: init.body, init, cookie: jar.id, started: ++tick };
    requests.push(entry);
    const gate = held.get(route);
    if (gate) {
      held.delete(route);
      await gate.promise;
    }
    try {
      return respond(url, init, entry);
    } finally {
      entry.settled = ++tick;
    }
  };
  function hold(route) {
    let release;
    const promise = new Promise((resolve) => (release = resolve));
    held.set(route, { promise });
    return release;
  }
  const fire = (type, properties = {}) =>
    events.dispatchEvent(Object.assign(new Event(type), properties));
  return { store, session, requests, state, fire, hold, jar };
}

const flush = async () => {
  for (let n = 0; n < 5; n++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const home = { path: "/", signature: "a".repeat(22) };
const news = { path: "/news", signature: "b".repeat(22) };
const views = (requests) =>
  requests.filter((r) => r.url.endsWith("/view")).map((r) => JSON.parse(r.body).path);
const consents = (requests) =>
  requests.filter((r) => r.url.endsWith("/consent")).map((r) => r.method);
const saved = (env) => JSON.parse(env.store.get(key) ?? "null");

test("nothing is sent before consent and the decision is stored without an identifier", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  assert.equal(client.getSnapshot(), serverSnapshot);
  const stop = client.start();
  assert.deepEqual(
    { ready: client.getSnapshot().ready, decision: client.getSnapshot().decision },
    { ready: true, decision: null },
  );
  client.track(home);
  client.track(home);
  await flush();
  assert.equal(env.requests.length, 0);
  assert.equal(await client.grant(), true);
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  assert.deepEqual(Object.keys(saved(env)).sort(), [
    "changedAt",
    "decision",
    "expiresAt",
    "version",
  ]);
  assert.equal(saved(env).decision, "granted");
  for (const { init } of env.requests) {
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "same-origin");
  }
  stop();
});

test("strict effects, rerenders and query remounts count once while real navigations count again", async () => {
  const env = browser();
  const client = createAnalyticsClient({ endpoint: "/stats" });
  const stop = client.start();
  await client.grant();
  const strictFirst = client.track({ ...home });
  strictFirst();
  const mounted = client.track({ ...home });
  await flush();
  mounted();
  const remount = client.track({ ...home });
  await flush();
  remount();
  const second = client.track(news);
  await flush();
  second();
  await flush();
  await client.grant();
  await flush();
  const back = client.track(news);
  await flush();
  env.fire("pageshow", { persisted: false });
  env.fire("pageshow", { persisted: true });
  await flush();
  assert.deepEqual(views(env.requests), ["/", "/news", "/news", "/news"]);
  assert.ok(env.requests.every((r) => r.url.startsWith("/stats/")));
  assert.ok(env.requests.filter((r) => r.url.endsWith("/view")).every((r) => r.init.keepalive));
  back();
  env.fire("pageshow", { persisted: true });
  await flush();
  assert.equal(views(env.requests).length, 4);
  stop();
});

test("a page left for an unmarked page is not counted again on grant but counts after returning", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  const left = client.track(home);
  left();
  await flush();
  assert.equal(await client.grant(), true);
  await flush();
  assert.deepEqual(views(env.requests), []);
  const returned = client.track(home);
  await flush();
  returned();
  await flush();
  client.track(home);
  await flush();
  assert.deepEqual(views(env.requests), ["/", "/"]);
});

test("removing an older page leaves the page shown after it tracked", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  const older = client.track(home);
  client.track(news);
  older();
  await flush();
  assert.equal(await client.grant(), true);
  await flush();
  assert.deepEqual(views(env.requests), ["/news"]);
});

test("a rejected grant shows an error and decline still clears an unknown cookie", async () => {
  const env = browser();
  env.state.consentStatus = 503;
  const client = createAnalyticsClient();
  client.start();
  assert.equal(await client.grant(), false);
  assert.equal(client.getSnapshot().failed, true);
  await client.deny();
  await flush();
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
});

test("allowing again while consent is valid only closes the settings", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  client.track(home);
  await client.grant();
  await flush();
  client.reopen();
  const before = env.requests.length;
  assert.equal(await client.grant(), true);
  await flush();
  assert.equal(env.requests.length, before);
  assert.equal(client.getSnapshot().open, false);
  assert.equal(client.getSnapshot().decision, "granted");
});

test("withdrawal stops tracking at once and finishes cleanup when back online", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  const stop = client.start();
  await client.grant();
  client.track(home);
  env.state.online = false;
  await client.deny();
  client.track(news);
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  assert.equal(client.getSnapshot().decision, "denied");
  assert.equal(client.getSnapshot().pending, true);
  const deletes = () => env.requests.filter((r) => r.method === "DELETE").length;
  assert.equal(deletes(), 1);
  env.state.online = true;
  env.fire("online");
  await flush();
  assert.equal(deletes(), 2);
  assert.equal(client.getSnapshot().pending, false);
  await client.grant();
  await flush();
  assert.deepEqual(views(env.requests), ["/", "/news"]);
  stop();
});

test("a pending withdrawal resumes after a reload without other requests", async () => {
  const env = browser();
  env.store.set(
    key,
    JSON.stringify({ decision: "denied", expiresAt: Date.now() + 86400000, pending: true }),
  );
  createAnalyticsClient().start();
  await flush();
  assert.deepEqual(consents(env.requests), ["DELETE"]);
  assert.equal(saved(env).pending, false);
  const quiet = browser();
  quiet.store.set(key, JSON.stringify({ decision: "denied", expiresAt: Date.now() + 86400000 }));
  createAnalyticsClient().start();
  await flush();
  assert.equal(quiet.requests.length, 0);
});

test("declining after losing the stored decision clears the cookie exactly once", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  env.jar.id = "surviving";
  await client.deny();
  await client.deny();
  assert.deepEqual(consents(env.requests), ["DELETE"]);
  assert.equal(env.jar.id, null);
  assert.equal(client.getSnapshot().decision, "denied");
  assert.equal(client.getSnapshot().open, false);
  client.reopen();
  assert.equal(client.getSnapshot().open, true);
  client.close();
  assert.equal(client.getSnapshot().open, false);
});

test("a denial that cannot be stored wins in memory and clears the stale grant", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  client.track(home);
  await client.grant();
  await flush();
  env.state.failWrites = true;
  await client.deny();
  await flush();
  assert.equal(env.store.has(key), false);
  assert.equal(client.getSnapshot().decision, "denied");
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
  const later = client.track(news);
  env.fire("pageshow", { persisted: true });
  await flush();
  later();
  assert.deepEqual(views(env.requests), ["/"]);
  assert.equal(await client.grant(), false);
  assert.equal(client.getSnapshot().failed, true);
  assert.deepEqual(consents(env.requests), ["POST", "DELETE", "POST", "DELETE"]);
  assert.deepEqual(views(env.requests), ["/"]);
});

test("unavailable storage never counts through a memory fallback", async () => {
  const env = browser();
  globalThis.localStorage = {
    getItem() {
      throw new DOMException("Blocked", "SecurityError");
    },
    setItem() {
      throw new DOMException("Blocked", "SecurityError");
    },
    removeItem() {
      throw new DOMException("Blocked", "SecurityError");
    },
  };
  const client = createAnalyticsClient();
  client.start();
  client.track(home);
  assert.equal(await client.grant(), false);
  await flush();
  assert.equal(env.requests.length, 0);
  assert.equal(client.getSnapshot().failed, true);
  assert.equal(client.getSnapshot().decision, null);
  await client.deny();
  assert.equal(client.getSnapshot().decision, "denied");
  assert.deepEqual(consents(env.requests), ["DELETE"]);
});

test("a late grant response after a newer denial never restores consent", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  client.track(home);
  const release = env.hold("POST /consent");
  const granting = client.grant();
  await flush();
  const denying = client.deny();
  assert.equal(client.getSnapshot().decision, "denied");
  assert.equal(client.getSnapshot().pending, true);
  release();
  assert.equal(await granting, false);
  await denying;
  await flush();
  assert.equal(saved(env).decision, "denied");
  assert.equal(saved(env).pending, false);
  assert.equal(client.getSnapshot().failed, false);
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
  assert.deepEqual(views(env.requests), []);
});

test("a late grant response after another tab declines cleans the cookie", async () => {
  const env = browser();
  const tab = createAnalyticsClient();
  const other = createAnalyticsClient();
  tab.start();
  other.start();
  tab.track(home);
  const release = env.hold("POST /consent");
  const granting = tab.grant();
  await flush();
  const denying = other.deny();
  assert.deepEqual(consents(env.requests), ["POST"]);
  release();
  assert.equal(await granting, false);
  await denying;
  await flush();
  assert.equal(saved(env).decision, "denied");
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
  assert.deepEqual(views(env.requests), []);
});

test("a slow withdrawal finishes before a later grant so it cannot delete the new cookie", async () => {
  const env = browser();
  const tab = createAnalyticsClient();
  const other = createAnalyticsClient();
  tab.start();
  other.start();
  await tab.grant();
  const release = env.hold("DELETE /consent");
  const denying = tab.deny();
  await flush();
  const granting = other.grant();
  await flush();
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
  release();
  await denying;
  assert.equal(await granting, true);
  const [, removal, grant] = env.requests.filter((r) => r.url.endsWith("/consent"));
  assert.equal(grant.method, "POST");
  assert.ok(grant.started > removal.settled);
  assert.equal(saved(env).decision, "granted");
});

test("a grant that is superseded while waiting for the consent lock sends nothing", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  const release = env.hold("DELETE /consent");
  const denying = client.deny();
  await flush();
  const granting = client.grant();
  await flush();
  const again = client.deny();
  release();
  await Promise.all([denying, again]);
  assert.equal(await granting, false);
  await flush();
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
  assert.equal(saved(env).decision, "denied");
});

test("other tabs, failed saves and server expiry update the visible state", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  let changes = 0;
  client.subscribe(() => changes++);
  env.store.set(key, JSON.stringify({ decision: "denied", expiresAt: Date.now() + 1000 }));
  env.fire("storage", { key });
  assert.equal(client.getSnapshot().decision, "denied");
  assert.ok(changes > 0);
  env.state.online = false;
  assert.equal(await client.grant(), false);
  assert.equal(client.getSnapshot().failed, true);
  assert.equal(client.getSnapshot().decision, "denied");
  env.state.online = true;
  env.state.consentHeader = "consent-required";
  await client.grant();
  client.track(home);
  await flush();
  assert.equal(client.getSnapshot().decision, null);
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() - 1 }),
  );
  env.fire("storage", { key: null });
  assert.equal(client.getSnapshot().decision, null);
  env.store.set(key, "{not json");
  env.fire("storage", { key });
  assert.equal(client.getSnapshot().decision, null);
});

test("an offline first Allow stays undecided while cleanup waits for connectivity", async () => {
  const env = browser({ online: false });
  const client = createAnalyticsClient();
  client.start();
  assert.equal(await client.grant(), false);
  assert.equal(client.getSnapshot().decision, null);
  assert.equal(client.getSnapshot().failed, true);
  assert.ok(saved(env).pending);
  env.state.online = true;
  env.fire("online");
  await flush();
  assert.equal(saved(env).pending, false);
  assert.equal(await client.grant(), true);
  assert.equal(client.getSnapshot().decision, "granted");
});

test("a denial while storage is blocked survives a reload and retries an offline deletion", async () => {
  const env = browser();
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  const original = globalThis.localStorage;
  const blocked = () => {
    throw new DOMException("Blocked", "SecurityError");
  };
  globalThis.localStorage = { getItem: blocked, setItem: blocked, removeItem: blocked };
  env.state.online = false;
  await client.deny();
  assert.equal(client.getSnapshot().pending, true);
  globalThis.localStorage = original;
  env.state.online = true;
  const next = createAnalyticsClient();
  next.track(home);
  next.start();
  await flush();
  assert.equal(next.getSnapshot().decision, "denied");
  assert.equal(env.jar.id, null);
  assert.deepEqual(views(env.requests), []);
  assert.deepEqual(consents(env.requests), ["POST", "DELETE", "DELETE"]);
});

test("a late consent-required view cannot erase a regrant with an identical expiry", async (t) => {
  const env = browser();
  t.mock.method(Date, "now", () => 1800000000000);
  env.state.jarSignals = true;
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  const first = saved(env);
  env.jar.id = null;
  const finish = env.hold("POST /view");
  client.track(home);
  await client.deny();
  assert.equal(await client.grant(), true);
  assert.equal(saved(env).expiresAt, first.expiresAt);
  finish();
  await flush();
  assert.equal(saved(env).decision, "granted");
  assert.equal(env.jar.id, "v2");
});

test("without Web Locks a second tab waits for the first tab's withdrawal", async () => {
  const env = browser();
  delete navigator.locks;
  const first = createAnalyticsClient(),
    other = createAnalyticsClient();
  first.start();
  other.start();
  await first.grant();
  const finish = env.hold("DELETE /consent");
  const denial = first.deny();
  await new Promise((resolve) => setTimeout(resolve, 70));
  const grant = other.grant();
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.deepEqual(consents(env.requests), ["POST", "DELETE"]);
  finish();
  await denial;
  assert.equal(await grant, true);
  assert.deepEqual(consents(env.requests), ["POST", "DELETE", "POST"]);
  assert.equal(env.jar.id, "v2");
  assert.equal(env.store.has(key + ":busy"), false);
});

test("a stale consent-required answer does not clear a newer grant", async () => {
  const env = browser({ consentHeader: "consent-required" });
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  const release = env.hold("POST /view");
  client.track(home);
  await flush();
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() + 5000 }),
  );
  release();
  await flush();
  assert.equal(client.getSnapshot().decision, "granted");
});

test("a paused or failing collector stops views until its retry time", async () => {
  const env = browser();
  env.state.viewHeaders = { "x-7ovr-analytics": "paused", "retry-after": "60" };
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  client.track(home)();
  await flush();
  client.track(news)();
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  const until = Number(env.session.get(key + ":paused"));
  assert.ok(until > Date.now() + 55000 && until <= Date.now() + 60000);
  const next = createAnalyticsClient();
  next.start();
  next.track(news);
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  env.session.clear();
  env.state.viewHeaders = {};
  env.state.viewStatus = 503;
  const failing = createAnalyticsClient();
  failing.start();
  failing.track(home)();
  await flush();
  failing.track(news);
  await flush();
  assert.deepEqual(views(env.requests), ["/", "/"]);
  assert.ok(Number(env.session.get(key + ":paused")) >= Date.now() + 299000);
});

test("prerendered pages wait until they are shown and count only the page still displayed", async () => {
  const env = browser();
  const listeners = new EventTarget();
  globalThis.document = {
    prerendering: true,
    addEventListener: (...args) => listeners.addEventListener(...args),
    removeEventListener: (...args) => listeners.removeEventListener(...args),
  };
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  const stale = client.track(home);
  stale();
  client.track(news);
  await flush();
  assert.deepEqual(views(env.requests), []);
  globalThis.document.prerendering = false;
  listeners.dispatchEvent(new Event("prerenderingchange"));
  await flush();
  assert.deepEqual(views(env.requests), ["/news"]);
  const gone = browser();
  globalThis.document = {
    prerendering: true,
    addEventListener: (...args) => listeners.addEventListener(...args),
    removeEventListener: (...args) => listeners.removeEventListener(...args),
  };
  const unmounted = createAnalyticsClient();
  unmounted.start();
  await unmounted.grant();
  unmounted.track(home)();
  await flush();
  globalThis.document.prerendering = false;
  listeners.dispatchEvent(new Event("prerenderingchange"));
  await flush();
  assert.deepEqual(views(gone.requests), []);
});

test("hidden tabs count only the visible page and recheck consent before sending", async () => {
  const env = browser();
  const tab = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  globalThis.document = tab;
  const visible = () => {
    tab.visibilityState = "visible";
    tab.dispatchEvent(new Event("visibilitychange"));
  };
  const client = createAnalyticsClient();
  const stop = client.start();
  await client.grant();
  client.track(home)();
  client.track(news);
  assert.deepEqual(views(env.requests), []);
  visible();
  visible();
  assert.deepEqual(views(env.requests), ["/news"]);
  tab.visibilityState = "hidden";
  env.fire("pageshow", { persisted: true });
  assert.deepEqual(views(env.requests), ["/news"]);
  visible();
  assert.deepEqual(views(env.requests), ["/news", "/news"]);
  tab.visibilityState = "hidden";
  client.track(home);
  env.store.delete(key);
  visible();
  assert.deepEqual(views(env.requests), ["/news", "/news"]);
  tab.visibilityState = "hidden";
  await client.grant();
  stop();
  visible();
  assert.deepEqual(views(env.requests), ["/news", "/news"]);
});

const sent = (requests) =>
  requests
    .filter((r) => r.url.endsWith("/view"))
    .map((r) => JSON.parse(r.body).path + "@" + r.cookie);

function hiddenTab() {
  const tab = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  globalThis.document = tab;
  return {
    show() {
      tab.visibilityState = "visible";
      tab.dispatchEvent(new Event("visibilitychange"));
    },
    hide() {
      tab.visibilityState = "hidden";
      tab.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

test("a late grant that loses to another tab's denial keeps its cookie cleanup until it succeeds", async () => {
  const env = browser();
  const tab = createAnalyticsClient();
  const other = createAnalyticsClient();
  tab.start();
  other.start();
  tab.track(home);
  const release = env.hold("POST /consent");
  const granting = tab.grant();
  await flush();
  const denying = other.deny();
  assert.equal(saved(env).pending, true);
  env.state.fail.add("DELETE /consent");
  release();
  assert.equal(await granting, false);
  await denying;
  await flush();
  assert.equal(env.jar.id, "v1");
  assert.equal(saved(env).pending, true);
  assert.equal(tab.getSnapshot().pending, true);
  env.fire("online");
  await flush();
  assert.equal(env.jar.id, "v1");
  env.state.fail.clear();
  createAnalyticsClient().start();
  await flush();
  assert.equal(env.jar.id, null);
  assert.equal(saved(env).pending, false);
  assert.equal(saved(env).decision, "denied");
  assert.deepEqual(consents(env.requests), [
    "POST",
    "DELETE",
    "DELETE",
    "DELETE",
    "DELETE",
    "DELETE",
  ]);
  assert.deepEqual(views(env.requests), []);
});

test("no identifier survives a failed withdrawal, a grant while collection is off and re-enabling", async () => {
  const env = browser();
  env.state.jarSignals = true;
  const client = createAnalyticsClient();
  client.start();
  client.track(home);
  assert.equal(await client.grant(), true);
  await flush();
  env.state.fail.add("DELETE /consent");
  await client.deny();
  assert.equal(env.jar.id, "v1");
  assert.equal(saved(env).pending, true);
  env.state.enabled = false;
  assert.equal(await client.grant(), false);
  assert.equal(client.getSnapshot().failed, true);
  assert.equal(saved(env).decision, "denied");
  assert.equal(saved(env).pending, true);
  assert.deepEqual(consents(env.requests), ["POST", "DELETE", "DELETE"]);
  env.state.fail.clear();
  assert.equal(await client.grant(), false);
  assert.equal(env.jar.id, null);
  assert.equal(saved(env).decision, "denied");
  const [, , , removal, inactive] = env.requests.filter((r) => r.url.endsWith("/consent"));
  assert.ok(removal.method === "DELETE" && inactive.method === "POST");
  assert.ok(inactive.started > removal.settled);
  client.track(news);
  await flush();
  assert.deepEqual(sent(env.requests), ["/@v1"]);
  env.state.enabled = true;
  env.session.clear();
  const reloaded = createAnalyticsClient();
  reloaded.start();
  reloaded.track(news);
  await flush();
  assert.equal(reloaded.getSnapshot().decision, "denied");
  assert.equal(saved(env).pending, false);
  assert.equal(await reloaded.grant(), true);
  await flush();
  assert.deepEqual(sent(env.requests), ["/@v1", "/news@v2"]);
});

test("a pending cleanup cannot erase a later valid grant", async () => {
  const env = browser();
  const tab = createAnalyticsClient();
  const other = createAnalyticsClient();
  tab.start();
  other.start();
  await tab.grant();
  env.state.fail.add("DELETE /consent");
  await tab.deny();
  assert.equal(saved(env).pending, true);
  env.state.fail.clear();
  assert.equal(await other.grant(), true);
  assert.equal(env.jar.id, "v2");
  env.fire("online");
  env.fire("storage", { key });
  createAnalyticsClient().start();
  await flush();
  assert.equal(env.jar.id, "v2");
  assert.equal(saved(env).decision, "granted");
  assert.deepEqual(consents(env.requests), ["POST", "DELETE", "DELETE", "POST"]);
});

test("a stored pause applies to a page tracked before start, as React runs child effects first", async () => {
  const env = browser();
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() + 86400000 }),
  );
  env.session.set(key + ":paused", String(Date.now() + 60000));
  const client = createAnalyticsClient();
  client.track(home);
  client.start();
  await flush();
  assert.deepEqual(views(env.requests), []);
  env.session.set(key + ":paused", String(Date.now() - 1));
  const resumed = createAnalyticsClient();
  resumed.track(news);
  resumed.start();
  await flush();
  assert.deepEqual(views(env.requests), ["/news"]);
});

test("a hidden tab counts its current page once after another tab grants", async () => {
  const env = browser();
  const tab = hiddenTab();
  const background = createAnalyticsClient();
  background.start();
  background.track(news)();
  background.track(home);
  const foreground = createAnalyticsClient();
  foreground.start();
  assert.equal(await foreground.grant(), true);
  env.fire("storage", { key });
  await flush();
  assert.deepEqual(views(env.requests), []);
  tab.show();
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  tab.hide();
  tab.show();
  env.fire("storage", { key });
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  assert.equal(background.getSnapshot().decision, "granted");
});

test("a hidden tab that missed the grant event rechecks consent when shown", async () => {
  const env = browser();
  const tab = hiddenTab();
  const client = createAnalyticsClient();
  client.start();
  client.track(home);
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() + 86400000 }),
  );
  tab.show();
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  assert.equal(client.getSnapshot().decision, "granted");
});

test("denial or expiry while hidden stops the deferred view and refreshes stale consent", async () => {
  const env = browser();
  const tab = hiddenTab();
  const client = createAnalyticsClient();
  client.start();
  await client.grant();
  client.track(home);
  env.store.set(key, JSON.stringify({ decision: "denied", expiresAt: Date.now() + 86400000 }));
  tab.show();
  await flush();
  assert.deepEqual(views(env.requests), []);
  assert.equal(client.getSnapshot().decision, "denied");
  tab.hide();
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() - 1 }),
  );
  tab.show();
  await flush();
  assert.deepEqual(views(env.requests), []);
  assert.equal(client.getSnapshot().decision, null);
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() + 86400000 }),
  );
  env.fire("storage", { key });
  await flush();
  assert.deepEqual(views(env.requests), ["/"]);
  env.store.set(
    key,
    JSON.stringify({ decision: "granted", version: 1, expiresAt: Date.now() - 1 }),
  );
  client.track(news);
  await flush();
  assert.equal(client.getSnapshot().decision, null);
  assert.deepEqual(views(env.requests), ["/"]);
});

test("a new notice requires fresh permission but preserves refusals", async () => {
  const env = browser();
  const original = createAnalyticsClient();
  await original.grant();
  const updated = createAnalyticsClient({ consentVersion: 2 });
  updated.start();
  updated.track(news);
  assert.equal(updated.getSnapshot().decision, null);
  assert.deepEqual(sent(env.requests), []);
  await updated.grant();
  assert.equal(saved(env).version, 2);
  assert.equal(
    JSON.parse(env.requests.findLast((r) => r.url.endsWith("/consent")).body).version,
    2,
  );
  await updated.deny();
  const newer = createAnalyticsClient({ consentVersion: 3 });
  newer.start();
  assert.equal(newer.getSnapshot().decision, "denied");
});
