import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AccessError,
  BodyTooLargeError,
  createOriginGuard,
  normalizeClientAddress,
  readBody,
} from "@7ovr/core/security";

const origin = "https://admin.example.test";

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
