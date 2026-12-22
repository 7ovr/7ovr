import { test } from "node:test";
import assert from "node:assert/strict";
import { resend } from "@7ovr/crm/resend";

test("Resend keeps the message and idempotency key and distinguishes retryable responses", async (t) => {
  const message = {
    from: "a@example.org",
    to: "o@example.org",
    subject: "hi",
    text: "body",
    html: "<p>body</p>",
  };
  const send = resend("fake");
  let response;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers["Idempotency-Key"], "fixed");
    assert.equal(init.headers.Authorization, "Bearer fake");
    assert.deepEqual(JSON.parse(init.body), message);
    return response;
  });
  const call = (status, body) => {
    response = Response.json(body, { status, headers: { "retry-after": "10" } });
    return send(message, { idempotencyKey: "fixed", signal: AbortSignal.timeout(1000) });
  };
  assert.deepEqual(await call(200, { id: "ok" }), { status: "accepted", id: "ok" });
  for (const [code, name] of [
    [500, "error"],
    [409, "concurrent_idempotent_requests"],
    [429, "rate_limit_exceeded"],
  ])
    assert.deepEqual(await call(code, { name }), { status: "retry", retryAfterMs: 10000 });
  assert.deepEqual(
    await call(403, {
      name: "validation_error",
      message: "The private.test domain is not verified.",
    }),
    { status: "failed", category: "sender" },
  );
  for (const [code, name, category] of [
    [401, "error", "credentials"],
    [403, "invalid_api_key", "credentials"],
    [403, "restricted_api_key", "credentials"],
    [403, "email_above_quota", "quota"],
    [422, "validation_error", "rejected"],
    [409, "invalid_idempotent_request", "uncertain"],
    [429, "daily_quota_exceeded", "quota"],
    [429, "monthly_quota_exceeded", "quota"],
  ])
    assert.deepEqual(await call(code, { name }), { status: "failed", category });
});
