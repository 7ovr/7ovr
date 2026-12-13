import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { connect } from "@7ovr/core/postgres";
import { hashAdminPassword } from "@7ovr/core/auth";
import { AccessError } from "@7ovr/core/security";
import { createCrm, defineForms, migrate } from "@7ovr/crm";

const database = process.env.CMS_TEST_DATABASE_URL;
const origin = "https://example.test";
const forms = defineForms({
  contact: {
    label: "Contact",
    fields: {
      email: { type: "email", label: "Email", required: true },
      message: { type: "textarea", label: "Message", required: true, maxLength: 80 },
    },
  },
  newsletter: {
    label: "Newsletter",
    fields: {
      email: { type: "email", label: "Email", required: true },
      consent: { type: "consent", label: "Email me the monthly newsletter", required: true },
    },
  },
});
const email = "reader@example.test";
const payload = { email, message: " <b>Plain text</b>\nSecond line " };
function post(input, options = {}) {
  return new Request(origin + (options.path ?? "/contact"), {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...options.headers,
    },
    body: typeof input === "string" ? input : JSON.stringify(input),
  });
}
async function isolated(t, sharedAuth) {
  const schema = "crm_test_" + randomBytes(12).toString("hex");
  const owner = connect(database);
  const url = new URL(database);
  url.searchParams.set("options", "-c search_path=" + schema);
  const pool = connect(url.href);
  t.after(async () => {
    await pool.end();
    try {
      await owner.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    } finally {
      await owner.end();
    }
  });
  await owner.query("CREATE SCHEMA " + schema);
  await Promise.all([migrate(pool, { sharedAuth }), migrate(pool, { sharedAuth })]);
  return { pool, origin, secret: randomBytes(32).toString("hex") };
}

test(
  "a standalone inbox validates visitors, captures explicit consent and protects all admin operations",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, false);
    const password = randomUUID();
    const crm = createCrm(forms, { ...options, passwordHash: await hashAdminPassword(password) });
    const contact = crm.submit("contact");
    const newsletter = crm.submit("newsletter", { successPath: "/thanks" });
    for (const input of [
      {},
      { email: "bad", message: "test" },
      { ...payload, email: "a@b.test\nBcc: other" },
      { ...payload, message: "text\0" },
      { ...payload, message: ["hi"] },
      { ...payload, message: "x".repeat(81) },
      { ...payload, admin: true },
      { ...payload, ["__proto__"]: true },
    ]) {
      assert.equal((await contact(post(input))).status, 422);
    }
    const invalid = await contact(post({ email: "no", message: "x".repeat(81) }));
    assert.deepEqual(await invalid.json(), {
      error: "invalid_submission",
      fields: ["email", "message"],
      fieldErrors: { email: "invalid_email", message: "too_long" },
    });
    assert.deepEqual((await (await newsletter(post({}))).json()).fieldErrors, {
      email: "required",
      consent: "consent_required",
    });
    const encoded = { headers: { "content-type": "application/x-www-form-urlencoded" } };
    assert.equal((await contact(post("message=first&message=second", encoded))).status, 400);
    assert.equal((await contact(post("{"))).status, 400);
    assert.equal(
      (await contact(post(payload, { headers: { "content-type": "text/plain" } }))).status,
      415,
    );
    assert.equal((await contact(post("x".repeat(32769)))).status, 413);
    assert.equal((await contact(post({ ...payload, _website: "bot" }))).status, 202);
    for (const consent of [false, null, undefined, "false", "true", "on", 1])
      assert.equal((await newsletter(post({ email, consent }))).status, 422);
    const response = await newsletter(
      post(new URLSearchParams({ email, consent: "on" }).toString(), encoded),
    );
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), origin + "/thanks");
    const enhanced = await newsletter(
      post({ email, consent: true }, { headers: { accept: "application/json" } }),
    );
    assert.equal(enhanced.status, 202);
    assert.deepEqual(await enhanced.json(), { accepted: true });
    const sent = await Promise.all([
      contact(post(payload)),
      contact(post(payload)),
      contact(post(payload)),
    ]);
    for (const result of sent) assert.deepEqual(await result.json(), { accepted: true });
    assert.equal((await crm.adminHandler(new Request(origin))).status, 401);
    assert.equal(
      (await crm.adminHandler(post({ action: "delete", id: randomUUID() }))).status,
      401,
    );
    const login = await crm.authHandler(post({ password }, { path: "/api/crm/auth/password" }));
    assert.equal(login.status, 200);
    const cookie = login.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; ");
    const get = (query = "") =>
      crm.adminHandler(new Request(origin + "/api/crm/inbox" + query, { headers: { cookie } }));
    const change = (action, id) => crm.adminHandler(post({ action, id }, { headers: { cookie } }));
    assert.equal((await crm.adminHandler(new Request(origin + "?view=unread"))).status, 401);
    assert.deepEqual(await (await get("?view=unread")).json(), { unread: 2 });
    const search = (query, filter = "") =>
      crm.adminHandler(
        post({ action: "search", query }, { path: "/api/crm/inbox" + filter, headers: { cookie } }),
      );
    for (const query of ["", "a".repeat(121), "a\0b", 1, null])
      assert.equal((await search(query)).status, 400);
    assert.equal(
      (await crm.adminHandler(post({ action: "search", query: "message" }))).status,
      401,
    );
    assert.equal((await (await search("PLAIN TEXT")).json()).items.length, 1);
    assert.equal((await (await search(email, "?form=newsletter")).json()).items.length, 1);
    for (const query of ["%", "_", "message", "'"])
      assert.equal((await (await search(query)).json()).items.length, 0);
    const page = await get();
    assert.match(page.headers.get("cache-control"), /no-store/);
    const { items, unread } = await page.json();
    assert.equal(items.length, 2);
    assert.equal(unread, 2);
    const subscription = items.find((item) => item.form === "newsletter");
    const detail = await (await get("?id=" + subscription.id)).json();
    assert.deepEqual(detail.answers[1], {
      name: "consent",
      label: "Email me the monthly newsletter",
      value: true,
    });
    assert.ok(Date.parse(detail.createdAt));
    const { id } = items.find((item) => item.form === "contact");
    assert.equal((await (await get("?id=" + id)).json()).answers[1].value, payload.message.trim());
    assert.equal((await get("?before=invalid")).status, 400);
    assert.equal((await change("unknown", id)).status, 400);
    assert.equal(
      (
        await crm.adminHandler(
          post({ id, action: "delete" }, { headers: { cookie, origin: "https://other.test" } }),
        )
      ).status,
      403,
    );
    for (const action of ["read", "unread", "archive"]) {
      assert.equal((await change(action, id)).status, 200);
      assert.equal(
        (await (await get("?folder=unread")).json()).items.length,
        action === "unread" ? 2 : 1,
      );
    }
    assert.equal((await (await get("?folder=archived&form=contact")).json()).items[0].id, id);
    assert.deepEqual(await (await get("?view=unread")).json(), { unread: 1 });
    assert.equal((await (await search("plain", "?folder=archived")).json()).items[0].id, id);
    assert.equal((await change("restore", id)).status, 200);
    assert.equal((await change("delete", id)).status, 200);
    assert.equal((await get("?id=" + id)).status, 404);
    await crm.close();
  },
);

test(
  "shared mode has no local login, enforces persistent limits and pages tied timestamps",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const { pool } = options;
    assert.equal(
      (await pool.query("SELECT to_regclass('crm_session') AS sessions")).rows[0].sessions,
      null,
    );
    const authorizeAdmin = async (request) => {
      if (request.headers.get("cookie") !== "verified") throw new AccessError(401);
    };
    const config = { ...options, authorizeAdmin, clientAddress: () => "192.0.2.3" };
    const crm = createCrm(forms, config);
    assert.equal((await crm.authHandler(post({}))).status, 404);
    assert.equal((await crm.adminHandler(new Request(origin))).status, 401);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        createCrm(forms, config).submit("contact")(post({ ...payload, message: String(i) })),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [202, 202, 202, 202, 202, 429]);
    assert.ok(results.find((r) => r.status === 429).headers.has("retry-after"));
    assert.ok(
      !(await pool.query("SELECT key FROM crm_limits")).rows.some((r) =>
        r.key.includes("192.0.2.3"),
      ),
    );
    await pool.query("UPDATE crm_limits SET expires_at=now()");
    assert.equal((await crm.submit("contact")(post(payload))).status, 202);
    await pool.query("UPDATE crm_limits SET attempts=60 WHERE key='site'");
    assert.equal((await crm.submit("contact")(post(payload))).status, 429);
    await pool.query(
      "INSERT INTO crm_submissions(form,label,answers,created_at) SELECT form,label,answers,now() FROM crm_submissions CROSS JOIN generate_series(1,5)",
    );
    const page = async (query) =>
      (
        await crm.adminHandler(
          new Request(origin + "/inbox" + query, { headers: { cookie: "verified" } }),
        )
      ).json();
    const first = await page("");
    const second = await page("?before=" + first.next);
    assert.equal(first.items.length, 25);
    assert.equal(second.next, null);
    assert.equal(new Set([...first.items, ...second.items].map((r) => r.id)).size, 36);
    await crm.close();
  },
);

test(
  "site and client limits apply across forms, connections and concurrent requests",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const config = { ...options, rateLimit: { sitePerMinute: 3, clientPerMinute: 1 } };
    const handle = (ip, form = "contact") =>
      createCrm(forms, { ...config, clientAddress: () => ip }).submit(form);
    assert.equal((await handle("192.0.2.1")(post(payload))).status, 202);
    assert.equal(
      (await handle("::ffff:192.0.2.1", "newsletter")(post({ email, consent: true }))).status,
      429,
    );
    const requests = await Promise.all(
      [2, 3, 4, 5].map((i) => handle("192.0.2." + i)(post({ ...payload, message: String(i) }))),
    );
    assert.deepEqual(requests.map((r) => r.status).sort(), [202, 202, 429, 429]);
    await options.pool.query("UPDATE crm_limits SET expires_at=now()");
    const invalid = await handle("192.0.2.1")(post({}));
    assert.equal(invalid.status, 422);
    assert.equal((await handle("192.0.2.1")(post(payload))).status, 429);
    assert.equal((await handle(undefined)(post(payload))).status, 202);
  },
);

test(
  "client and duplicate limits expire independently of site cleanup",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const { pool } = options;
    const send = (address) =>
      createCrm(forms, {
        ...options,
        clientAddress: () => address,
        rateLimit: { clientPerMinute: 1 },
      }).submit("contact")(post(payload));
    assert.equal((await send("2001:db8::1")).status, 202);
    assert.equal((await send("2001:0DB8:0:0:0:0:0:1")).status, 429);
    await pool.query("UPDATE crm_limits SET expires_at=now() WHERE key<>'site'");
    await pool.query("INSERT INTO crm_limits VALUES('stale',1,now())");
    const results = await Promise.all([send("2001:db8::1"), send("2001:db8::1")]);
    assert.deepEqual(results.map((r) => r.status).sort(), [202, 429]);
    assert.equal((await pool.query("SELECT id FROM crm_submissions")).rowCount, 2);
    assert.equal((await pool.query("SELECT key FROM crm_limits WHERE key='stale'")).rowCount, 1);
    await pool.query("UPDATE crm_limits SET expires_at=now() WHERE key='site'");
    assert.equal((await send("2001:db8::2")).status, 202);
    assert.equal((await pool.query("SELECT key FROM crm_limits WHERE key='stale'")).rowCount, 0);
    assert.equal((await send("2001:db8::1")).status, 429);
  },
);
