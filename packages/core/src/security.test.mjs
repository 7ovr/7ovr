import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AccessError,
  BodyTooLargeError,
  BodyTimeoutError,
  createOriginGuard,
  createRequestGate,
  normalizeClientAddress,
  rateLimitAddress,
  privateJson,
  vercelClientAddress,
  readBody,
} from "@7ovr/core/security";

const origin = "https://admin.example.test";

test("rate limit buckets respect trusted IPv4 addresses and IPv6 network boundaries", () => {
  const request = new Request(origin);
  const key = (address) => rateLimitAddress(request, () => address);
  assert.equal(key("::ffff:192.0.2.1"), "192.0.2.1");
  assert.notEqual(key("192.0.2.1"), key("192.0.2.2"));
  assert.equal(key("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(key("2001:db8::1"), key("2001:db8:0:0:abcd:ef12:3456:7890"));
  assert.equal(key("::1"), key("::192.0.2.1"));
  assert.notEqual(key("2001:db8::1"), key("2001:db8:0:1::1"));
  assert.throws(() => key("invalid"), /trusted client/);
  assert.equal(key(undefined), undefined);
});

test("admin origins require canonical HTTPS or loopback HTTP", () => {
  for (const url of [origin, "http://localhost:3000", "http://[::1]", "http://127.0.0.1"]) {
    const guard = createOriginGuard(url);
    guard(new Request(url));
    guard(new Request(url, { method: "POST", headers: { origin: url } }));
  }
  for (const url of [
    "http://admin.example.test",
    origin + "/",
    origin + "/admin",
    "https://user@admin.example.test",
    "file:///temp",
  ])
    assert.throws(() => createOriginGuard(url));
});

test("admin requests must match the configured URL, host and mutation origin", () => {
  const guard = createOriginGuard(origin);
  for (const request of [
    new Request("https://other.example.test"),
    new Request(origin, { headers: { host: "other.example.test" } }),
    new Request(origin, { method: "POST" }),
    new Request(origin, { method: "POST", headers: { origin: "https://other.example.test" } }),
  ])
    assert.throws(
      () => guard(request),
      (error) => error instanceof AccessError && error.status === 403,
    );
});

test("the byte limit also applies to streamed bodies with an understated size", async () => {
  assert.equal(
    (await readBody(new Request(origin, { method: "POST", body: "abcd" }), 4)).toString(),
    "abcd",
  );
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2));
      controller.enqueue(new Uint8Array(3));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = new Request(origin, {
    method: "POST",
    headers: { "content-length": "1" },
    body,
    duplex: "half",
  });
  await assert.rejects(readBody(request, 4), BodyTooLargeError);
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
  await assert.rejects(readBody(new Request(origin), NaN), RangeError);
});

test("client counters use one address for equivalent IP representations", () => {
  for (const address of ["192.0.2.1", "::ffff:192.0.2.1", "::FFFF:c000:201"])
    assert.equal(normalizeClientAddress(address), "192.0.2.1");
  assert.equal(normalizeClientAddress("2001:0DB8:0:0:0:0:0:1"), "2001:db8::1");
  assert.equal(normalizeClientAddress("2001:db8::1"), "2001:db8::1");
  for (const value of [undefined, "", "unknown", "192.0.2.1, 192.0.2.2"])
    assert.equal(normalizeClientAddress(value), undefined);
});

test("client address fallback only uses the Vercel header on Vercel", () => {
  const prev = process.env.VERCEL;
  try {
    const headers = new Headers({
      "x-vercel-forwarded-for": " ::ffff:192.0.2.1, 198.51.100.1",
      "x-forwarded-for": "192.0.2.33",
    });
    delete process.env.VERCEL;
    assert.equal(vercelClientAddress(headers), undefined);
    process.env.VERCEL = "1";
    assert.equal(vercelClientAddress(headers), "192.0.2.1");
    headers.delete("x-vercel-forwarded-for");
    assert.equal(vercelClientAddress(headers), undefined);
  } finally {
    if (prev === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prev;
  }
});
test("private JSON never caches responses and only throttled responses carry retry timing", async () => {
  for (const status of [200, 401, 409, 429]) {
    const response = privateJson({ status }, status);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("retry-after"), status === 429 ? "60" : null);
    assert.deepEqual(await response.json(), { status });
  }
});

test("host admission fails closed and in-flight work is bounded and released", async () => {
  const request = new Request(origin);
  const denied = () => assert.fail("should not start");
  assert.throws(() => createRequestGate("login", { concurrentLogins: 0 }));
  for (const allow of [() => false, () => undefined, () => 1]) {
    const response = await createRequestGate("login", { allow })(request, denied);
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("retry-after"), "60");
  }
  const unavailable = await createRequestGate("login", {
    allow() {
      throw Error("offline");
    },
  })(request, denied);
  assert.equal(unavailable.status, 503);
  const gate = createRequestGate("submission", { concurrentSubmissions: 1 });
  let release;
  const first = gate(
    request,
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  assert.equal((await gate(request, denied)).status, 429);
  release(new Response(null));
  await first;
  await assert.rejects(
    gate(request, async () => {
      throw new Error("failed");
    }),
  );
  assert.equal((await gate(request, async () => new Response(null))).status, 200);
});

test("stalled streams are cancelled and never accepted as partial bodies", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1]));
    },
    cancel() {
      cancelled = true;
    },
  });
  const request = new Request(origin, { method: "POST", body, duplex: "half" });
  await assert.rejects(readBody(request, 128, 20), BodyTimeoutError);
  assert.ok(cancelled);
  assert.equal(body.locked, false);
});
