import assert from "node:assert/strict";
import { test } from "node:test";
import { verifiedTls } from "../../dist/postgres-socket.js";

test("hosted databases require certificate and hostname verification", (t) => {
  for (const ssl of [true, {}, { ca: "trusted" }, { rejectUnauthorized: true }])
    assert.equal(verifiedTls(ssl), true);
  for (const ssl of [
    undefined,
    false,
    "no-verify",
    { rejectUnauthorized: false },
    { checkServerIdentity() {} },
  ])
    assert.equal(verifiedTls(ssl), false);
  const previous = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = previous;
  });
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  assert.equal(verifiedTls(true), false);
});
