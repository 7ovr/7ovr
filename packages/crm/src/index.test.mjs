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
const payload = { email, message: " <b>Plain text</b>\nSecond line 123 " };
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
test("shared forms follow the CMS origin fallback before admission", async () => {
  const keys = ["SITE_URL", "VERCEL_PROJECT_PRODUCTION_URL", "CMS_ORIGIN"];
  const previous = { ...process.env };
  try {
    delete process.env.SITE_URL;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "example.test";
    process.env.CMS_ORIGIN = "https://different.example.test";
    const traffic = { allow: () => false };
    const shared = createCrm(forms, { authorizeAdmin: async () => {}, traffic }).submit("contact");
    assert.equal((await shared(post(payload))).status, 429);
    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    assert.equal((await shared(post(payload))).status, 403);
    process.env.CMS_ORIGIN = origin;
    assert.equal((await shared(post(payload))).status, 429);
    const standalone = createCrm(forms, { traffic }).submit("contact");
    assert.equal((await standalone(post(payload))).status, 503);
    process.env.SITE_URL = "https://different.example.test";
    assert.equal((await shared(post(payload))).status, 403);
  } finally {
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});

test("spam traps and malformed bodies never check out PostgreSQL connections", async () => {
  const pool = connect("postgresql://test@127.0.0.1:1/none");
  let checkouts = 0;
  pool.connect = async () => {
    checkouts++;
    throw new Error("offline");
  };
  pool.query = pool.connect;
  try {
    const crm = createCrm(forms, { pool, origin, secret: randomBytes(32).toString("hex") });
    const send = crm.submit("contact");
    const trapped = await send(post({ _website: "spam" }));
    assert.equal(trapped.status, 202);
    assert.deepEqual(await trapped.json(), { accepted: true });
    const redirect = await crm.submit("contact", { successPath: "/thanks" })(
      post("_website=spam", { headers: { "content-type": "application/x-www-form-urlencoded" } }),
    );
    assert.equal(redirect.status, 303);
    assert.equal(redirect.headers.get("location"), origin + "/thanks");
    assert.equal((await send(post("{"))).status, 400);
    assert.equal((await send(post({ _website: "x".repeat(33000) }))).status, 413);
    assert.equal(
      (await send(post({ _website: "x" }, { headers: { origin: "https://other.test" } }))).status,
      403,
    );
    assert.equal(checkouts, 0);
    assert.equal((await send(post(payload))).status, 503);
    assert.equal(checkouts, 1);
  } finally {
    await pool.end();
  }
});

async function isolated(t, sharedAuth, empty = false) {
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
  if (!empty) await migrate(pool, { sharedAuth });
  return { pool, origin, secret: randomBytes(32).toString("hex") };
}

test(
  "follow-up migration retries short lock conflicts and keeps the existing ledger",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true);
    const previous = await pool.query("SELECT name FROM crm_followup_migrations");
    await pool.query("ALTER TABLE crm_submissions DROP COLUMN follow_up");
    await pool.query("DELETE FROM crm_followup_migrations");
    const blocker = await pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("LOCK TABLE crm_submissions IN ACCESS SHARE MODE");
      const updating = migrate(pool, { sharedAuth: true });
      await Promise.all([
        updating,
        new Promise((resolve) => setTimeout(resolve, 1000)).then(() => blocker.query("ROLLBACK")),
      ]);
      assert.deepEqual(
        (await pool.query("SELECT name FROM crm_followup_migrations")).rows,
        previous.rows,
      );
      await pool.query("SELECT follow_up FROM crm_submissions LIMIT 1");
    } finally {
      blocker.release(true);
    }
  },
);

test(
  "interrupted directory upgrade resumes after new submissions and preserves changed archives",
  { skip: !database },
  async (t) => {
    const { pool } = await isolated(t, true, true);
    const pause = (stage) => () => {
      throw new Error(stage);
    };
    await assert.rejects(
      migrate(pool, { sharedAuth: true, progress: pause("after setup") }),
      /after setup/,
    );
    // Simulate records created by the original schema, before the trigger.
    await pool.query(`ALTER TABLE crm_submissions DISABLE TRIGGER crm_sync_fields;
    INSERT INTO crm_submissions(form,label,answers,archived)
    SELECT 'contact','Contact','[{"name":"email","value":"old@example.test"}]',true FROM generate_series(1,1050);
    ALTER TABLE crm_submissions ENABLE TRIGGER crm_sync_fields`);
    await assert.rejects(
      migrate(pool, {
        sharedAuth: true,
        progress(message) {
          if (message.endsWith(" batch 1")) throw new Error("interrupted");
        },
      }),
      /interrupted/,
    );
    assert.equal(
      (await pool.query("SELECT id FROM crm_submissions WHERE email_candidates IS NULL")).rowCount,
      550,
    );
    await pool.query(`INSERT INTO crm_submissions(form,label,answers) VALUES('contact','Contact','[{"name":"email","value":"fresh@example.test"}]');
    UPDATE crm_submissions SET archived=false WHERE id IN (SELECT id FROM crm_submissions WHERE archived LIMIT 1)`);
    await Promise.all([migrate(pool, { sharedAuth: true }), migrate(pool, { sharedAuth: true })]);
    assert.equal(
      (
        await pool.query(
          "SELECT id FROM crm_submissions WHERE email_candidates IS NULL OR archived<>(archived_at IS NOT NULL)",
        )
      ).rowCount,
      0,
    );
    assert.equal((await pool.query("SELECT id FROM crm_submissions")).rowCount, 1051);
    assert.equal(
      (await pool.query("SELECT name FROM crm_migrations WHERE name LIKE '%:pending'")).rowCount,
      0,
    );
  },
);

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
    await crm.authorizeAdmin(
      new Request(origin + "/api/analytics/stats", { headers: { cookie } }),
      "GET",
    );
    await assert.rejects(
      crm.authorizeAdmin(new Request(origin + "/api/analytics/stats"), "GET"),
      AccessError,
    );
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
    assert.equal((await (await search("PLAIN TEXT")).json()).items.length, 0);
    assert.equal((await (await search(email, "?form=newsletter")).json()).items.length, 1);
    for (const query of ["%", "_", "message", "'", "123"])
      assert.equal((await (await search(query)).json()).items.length, 0);
    const page = await get();
    assert.match(page.headers.get("cache-control"), /no-store/);
    const { items, unread } = await page.json();
    assert.equal(items.length, 2);
    assert.equal(unread, 2);
    assert.equal((await get("?pageSize=5000")).status, 400);
    assert.equal((await get("?contact=invalid&folder=contacts")).status, 400);
    assert.equal((await get("?contact=" + items[0].id)).status, 400);
    const directory = await get("?folder=contacts");
    assert.equal(directory.status, 200);
    const contacts = await directory.json();
    assert.equal(contacts.items.length, 1);
    assert.equal(contacts.items[0].preview, email);
    assert.equal(contacts.items[0].submissions, 2);
    const history = await (await get("?folder=contacts&contact=" + contacts.items[0].id)).json();
    assert.deepEqual(
      history.items.map((row) => row.id),
      items.map((row) => row.id),
    );
    assert.equal(history.unread, 2);
    assert.equal((await (await search("unknown", "?folder=contacts")).json()).items.length, 0);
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
    assert.equal((await change("flag", id)).status, 200);
    assert.deepEqual(
      (await (await get("?folder=flagged")).json()).items.map((row) => row.id),
      [id],
    );
    assert.equal((await (await get("?folder=contacts&status=flagged")).json()).items.length, 1);
    assert.equal(
      (await (await get("?folder=contacts&status=flagged&contact=" + id)).json()).items.length,
      1,
    );
    assert.equal((await change("unflag", id)).status, 200);
    assert.equal((await (await get("?folder=flagged")).json()).items.length, 0);
    assert.equal((await (await get("?folder=awaiting&form=contact")).json()).items.length, 1);
    assert.equal((await change("contacted", id)).status, 200);
    assert.equal((await (await get("?folder=awaiting&form=contact")).json()).items.length, 0);
    const listed = async () =>
      (await (await get("?form=contact")).json()).items.find((row) => row.id === id);
    assert.ok(Date.parse((await listed()).lastContactAt));
    assert.equal((await change("uncontacted", id)).status, 200);
    assert.equal((await listed()).lastContactAt, null);
    assert.equal((await (await get("?folder=awaiting&form=contact")).json()).items.length, 1);
    assert.equal((await change("contacted", id)).status, 200);
    for (const action of ["read", "unread", "archive"]) {
      assert.equal((await change(action, id)).status, 200);
      assert.equal(
        (await (await get("?folder=read")).json()).items.length,
        action === "read" ? 1 : 0,
      );
      assert.equal(
        (await (await get("?folder=unread")).json()).items.length,
        action === "unread" ? 2 : 1,
      );
    }
    assert.equal((await (await get("?folder=archived&form=contact")).json()).items[0].id, id);
    assert.equal((await (await get()).json()).items.length, 1);
    assert.equal((await (await get("?folder=all")).json()).items.length, 2);
    assert.equal(
      (await (await search("READER", "?folder=all&form=contact")).json()).items[0].id,
      id,
    );
    assert.equal(
      (await (await search("READER", "?folder=inbox&form=contact")).json()).items.length,
      0,
    );
    assert.deepEqual(await (await get("?view=unread")).json(), { unread: 1 });
    assert.equal((await (await search("READER", "?folder=archived")).json()).items[0].id, id);
    assert.equal((await change("restore", id)).status, 200);
    assert.equal((await change("delete", id)).status, 200);
    assert.equal((await get("?id=" + id)).status, 404);
    assert.equal((await (await get("?folder=contacts")).json()).items[0].submissions, 1);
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
    const small = await page("?pageSize=10");
    const more = await page("?pageSize=10&before=" + small.next);
    assert.deepEqual((await page("?pageSize=10&page=2")).items, more.items);
    assert.equal(small.items.length, 10);
    assert.equal(new Set([...small.items, ...more.items].map((r) => r.id)).size, 20);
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
    assert.equal((await handle("192.0.2.1")(post({ _website: "spam" }))).status, 202);
    assert.equal((await options.pool.query("SELECT * FROM crm_limits")).rowCount, 0);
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
    assert.equal((await send("2001:db8::2")).status, 429);
    assert.equal((await send("2001:db8:0:1::1")).status, 202);
    assert.equal((await pool.query("SELECT key FROM crm_limits WHERE key='stale'")).rowCount, 0);
    assert.equal((await send("2001:db8::1")).status, 429);
  },
);

test(
  "contact deletion requires the current email and full count, including archived consent",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const crm = createCrm(
      defineForms({
        enquiry: {
          label: "Enquiry",
          fields: {
            firstName: { type: "text", label: "First" },
            last_name: { type: "text", label: "Last" },
            comment: { type: "textarea", label: "Note" },
            companyName: { type: "text", label: "Company" },
            phone: { type: "tel", label: "Telephone" },
            email: { type: "email", label: "Email" },
          },
        },
        newsletter: forms.newsletter,
      }),
      {
        ...options,
        authorizeAdmin: async (request) => {
          if (request.headers.get("cookie") !== "verified") throw new AccessError(401);
        },
      },
    );
    const headers = { cookie: "verified" };
    const get = async (query = "") =>
      (
        await crm.adminHandler(
          new Request(origin + "/api/crm/inbox?folder=contacts" + query, { headers }),
        )
      ).json();
    const mutate = (body) => crm.adminHandler(post(body, { headers }));
    const send = async (form, body) =>
      assert.equal((await crm.submit(form)(post(body))).status, 202);
    await send("enquiry", {
      firstName: "Maya",
      last_name: "Reed",
      comment: "Can we talk? Include another@example.test.",
      companyName: "Field Notes",
      phone: "+48 111 222 333",
      email: "Maya@example.test",
    });
    await send("newsletter", { email: "maya@example.test", consent: true });
    await send("newsletter", { email: "another@example.test", consent: true });
    const directory = await get();
    assert.equal(directory.items.length, 2);
    const contact = directory.items.find((entry) => entry.preview === "maya@example.test");
    assert.equal(contact.contactName, "Maya Reed");
    assert.equal(contact.submissions, 2);
    const filtered = await get("&form=newsletter");
    assert.equal(filtered.items.find((entry) => entry.preview === contact.preview).submissions, 2);
    assert.equal(
      filtered.items.find((entry) => entry.preview !== contact.preview).contactName,
      null,
    );
    const profile = await crm.adminHandler(
      new Request(origin + "/api/crm/inbox?view=contact&id=" + contact.id, { headers }),
    );
    const { lastSubmission, ...details } = await profile.json();
    assert.equal(lastSubmission, contact.createdAt);
    assert.deepEqual(details, {
      company: "Field Notes",
      phone: "+48 111 222 333",
      name: "Maya Reed",
      email: "maya@example.test",
      submissions: 2,
    });
    const matches = async (path) =>
      (
        await (
          await crm.adminHandler(
            post(
              { action: "search", query: "MAYA REED" },
              { path: "/api/crm/inbox" + path, headers },
            ),
          )
        ).json()
      ).items;
    assert.equal((await matches("")).length, 1);
    assert.equal((await matches("?folder=contacts")).length, 1);
    assert.equal((await matches("?folder=contacts&contact=" + contact.id)).length, 1);
    const history = await get("&contact=" + contact.id);
    const enquiry = history.items.find((entry) => entry.form === "enquiry");
    assert.equal(enquiry.message, "Can we talk? Include another@example.test.");
    assert.equal(enquiry.contactName, "Maya Reed");
    assert.equal(enquiry.senderEmail, "maya@example.test");
    const newsletter = history.items.find((entry) => entry.form === "newsletter");
    assert.equal(newsletter.message, null);
    const byMessage = await get("&contact=" + contact.id + "&sort=message&direction=asc");
    assert.deepEqual(
      byMessage.items.map((item) => item.id),
      [newsletter.id, enquiry.id],
    );
    assert.equal(newsletter.contactName, null);
    assert.equal(newsletter.senderEmail, "maya@example.test");
    assert.equal((await mutate({ action: "archive", id: newsletter.id })).status, 200);
    assert.equal((await get("&status=archived")).items[0].submissions, 2);
    const messages = async (status) =>
      (await get("&contact=" + contact.id + "&status=" + status)).items;
    assert.equal((await messages("inbox")).length, 1);
    assert.deepEqual(
      (await messages("archived")).map((row) => row.id),
      [newsletter.id],
    );
    assert.equal((await messages("all")).length, 2);
    const command = {
      action: "deleteContact",
      id: contact.id,
      submissions: 2,
      email: contact.preview,
    };
    assert.equal((await crm.adminHandler(post(command))).status, 401);
    assert.equal(
      (
        await crm.adminHandler(
          post(command, { headers: { ...headers, origin: "https://other.test" } }),
        )
      ).status,
      403,
    );
    assert.equal((await mutate({ ...command, submissions: 0 })).status, 400);
    assert.equal((await mutate({ ...command, submissions: 1 })).status, 409);
    assert.equal(
      (await mutate({ ...command, email: "another@example.test", submissions: 1 })).status,
      409,
    );
    assert.equal((await mutate({ ...command, id: randomUUID() })).status, 409);
    assert.equal((await get("&contact=" + contact.id)).items.length, 2);
    assert.equal((await mutate(command)).status, 200);
    assert.equal((await mutate(command)).status, 409);
    assert.deepEqual(
      (await get()).items.map((row) => row.preview),
      ["another@example.test"],
    );
    assert.equal((await options.pool.query("SELECT id FROM crm_submissions")).rowCount, 1);
    await crm.close();
  },
);

test(
  "inbox and contact sorting use the full result with stable cursors and validated columns",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const crm = createCrm(forms, {
      ...options,
      authorizeAdmin: async (request) => {
        if (request.headers.get("cookie") !== "verified") throw new AccessError(401);
      },
    });
    await options.pool
      .query(`INSERT INTO crm_submissions(form,label,answers,created_at,is_read,archived)
    SELECT 'contact',CASE WHEN n%2=0 THEN 'Project enquiry' ELSE 'Other' END,
      jsonb_build_array(jsonb_build_object('name','name','label','Name','value','Sender '||lpad(n::text,2,'0')),jsonb_build_object('name','email','label','Email','value','person'||lpad(n::text,2,'0')||'@example.test')),
      now(),n%2=0,n%3=0 FROM generate_series(1,23) n`);
    const request = (query) =>
      crm.adminHandler(
        new Request(origin + "/api/crm/inbox?" + query, { headers: { cookie: "verified" } }),
      );
    for (const [folder, columns] of [
      ["all", ["form", "submission", "status", "received"]],
      ["contacts", ["name", "email", "submissions", "received"]],
    ]) {
      for (const sort of columns) {
        const ids = [];
        for (const direction of ["asc", "desc"]) {
          const params = new URLSearchParams({ folder, sort, direction, pageSize: "10" });
          const rows = [];
          for (let i = 0; i < 3; i++) {
            const response = await request(params);
            assert.equal(response.status, 200, sort);
            const page = await response.json();
            rows.push(...page.items);
            if (!page.next) break;
            params.set("before", page.next);
          }
          assert.equal(new Set(rows.map((row) => row.id)).size, 23, sort);
          if (folder === "all") {
            params.delete("before");
            params.set("locate", rows[14].id);
            const located = await request(params);
            assert.equal(located.status, 200);
            const result = await located.json();
            assert.equal(result.locatedPage, 2);
            assert.deepEqual(result.items, rows.slice(10, 20));
            const contact = await request(
              "folder=contacts&sort=message&contact=" + rows[14].id + "&locate=" + rows[14].id,
            );
            assert.equal(contact.status, 200);
            assert.equal((await contact.json()).locatedPage, 1);
          }
          if (direction === "asc") {
            const key = (row) =>
              sort === "name"
                ? row.contactName
                : sort === "form"
                  ? row.label
                  : sort === "status"
                    ? row.archived
                      ? 2
                      : Number(row.read)
                    : sort === "received"
                      ? row.createdAt
                      : sort === "submissions"
                        ? row.submissions
                        : row.preview;
            assert.ok(
              rows.every((row, index) => !index || key(rows[index - 1]) <= key(row)),
              sort,
            );
            ids.push(...rows.map((row) => row.id));
          } else
            assert.deepEqual(
              rows.map((row) => row.id),
              ids.reverse(),
              sort,
            );
        }
      }
    }
    for (const query of [
      "page=-1",
      "page=1.5",
      "page=999999999",
      "folder=contacts&status=bad",
      "view=contact&id=bad",
      "sort=unknown",
      "sort=email",
      "sort=message",
      "folder=contacts&sort=message",
      "folder=contacts&sort=form",
      "direction=invalid",
      "sort=constructor",
    ])
      assert.equal((await request(query)).status, 400);
    await crm.close();
  },
);

test(
  "provider decisions run before submission storage and archives require explicit expiry",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const blocked = createCrm(forms, {
      ...options,
      traffic: { allow: (_, operation) => operation !== "submission" },
    });
    const body = post(payload);
    assert.equal((await blocked.submit("contact")(body)).status, 429);
    assert.equal(body.bodyUsed, false);
    assert.equal((await options.pool.query("SELECT * FROM crm_limits")).rowCount, 0);
    const crm = createCrm(forms, options);
    const pool = options.pool;
    await pool.query(`INSERT INTO crm_submissions(form,label,answers,archived,archived_at,created_at)
    SELECT 'newsletter','Newsletter','[{"name":"email","value":"demo@example.test"},{"name":"consent","value":true}]',
    n<4,CASE WHEN n<3 THEN now()-interval '31 days' WHEN n=3 THEN now() END,now()-interval '90 days'
    FROM generate_series(1,4) n`);
    const policy = { olderThanDays: 30 };
    assert.deepEqual(await crm.purgeArchived(policy), { matched: 2, deleted: 0 });
    await assert.rejects(crm.purgeArchived({ ...policy, apply: "true" }));
    await assert.rejects(crm.purgeArchived({ olderThanDays: 0, apply: true }));
    const results = await Promise.all(
      [1, 2].map(() => crm.purgeArchived({ ...policy, limit: 1, apply: true })),
    );
    assert.equal(results[0].deleted + results[1].deleted, 2);
    assert.deepEqual(await crm.purgeArchived(policy), { matched: 0, deleted: 0 });
    assert.equal((await pool.query("SELECT * FROM crm_submissions")).rowCount, 2);
  },
);

test(
  "duplicate admission rolls back if saving fails and accepts only one concurrent retry",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const { pool } = options;
    const save = createCrm(forms, { ...options, authorizeAdmin: async () => {} }).submit("contact");
    await pool.query("ALTER TABLE crm_submissions ADD CONSTRAINT block_save CHECK (false)");
    assert.equal((await save(post(payload))).status, 503);
    assert.equal(
      (await pool.query("SELECT 1 FROM crm_limits WHERE key LIKE 'duplicate:%'")).rowCount,
      0,
    );
    await pool.query("ALTER TABLE crm_submissions DROP CONSTRAINT block_save");
    const retries = await Promise.all(Array.from({ length: 4 }, () => save(post(payload))));
    assert.ok(retries.every((response) => response.status === 202));
    assert.equal((await pool.query("SELECT 1 FROM crm_submissions")).rowCount, 1);
  },
);

test(
  "filtered recent contacts preserve global names, counts and pagination",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const { pool } = options;
    await pool.query(`INSERT INTO crm_submissions(form,label,answers,is_read,archived,created_at)
    SELECT form, form, jsonb_build_array(jsonb_build_object('name','email','value',i||'@example.test'),
      jsonb_build_object('name','name','value',form||i)),form='newsletter',form='newsletter',now()-age
    FROM generate_series(1,21) i CROSS JOIN (VALUES ('contact',interval '1 day'),('newsletter',interval '1 hour')) f(form,age)`);
    const crm = createCrm(forms, { ...options, authorizeAdmin: async () => {} });
    const page = async (form, status, offset, search) => {
      const query = new URLSearchParams({
        folder: "contacts",
        pageSize: "10",
        page: String(1 + offset / 10),
        status,
      });
      if (form) query.set("form", form);
      const path = "/inbox?" + query;
      const response = await crm.adminHandler(
        search ? post({ action: "search", query: search }, { path }) : new Request(origin + path),
      );
      assert.equal(response.status, 200);
      return response.json();
    };
    for (const [form, status] of [
      ["contact", "all"],
      [undefined, "unread"],
      ["newsletter", "archived"],
    ]) {
      for (const offset of [0, 10, 20]) {
        const result = await page(form, status, offset);
        assert.deepEqual(result, await page(form, status, offset, "@example.test"));
        assert.equal(result.items.length, offset === 20 ? 1 : 10);
        for (const item of result.items) {
          assert.match(item.contactName, /^newsletter/);
          assert.equal(item.submissions, 2);
          assert.equal(item.form, form ?? "contact");
        }
      }
    }
  },
);

test(
  "link fields store a full web address and refuse anything else",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const crm = createCrm(
      defineForms({
        quote: {
          label: "Quote",
          fields: {
            message: { type: "textarea", label: "Message" },
            file: { type: "url", label: "Link to a file", maxLength: 60 },
          },
        },
      }),
      { ...options, authorizeAdmin: async () => {} },
    );
    const send = (file) => crm.submit("quote")(post({ message: "Print this", file }));
    assert.equal((await send("example.com/part.stl")).status, 202);
    for (const [file, code] of [
      ["javascript:alert(1)", "invalid"],
      ["no link", "invalid"],
      ["https://example.com/" + "a".repeat(60), "too_long"],
    ]) {
      const refused = await send(file);
      assert.equal(refused.status, 422);
      assert.deepEqual((await refused.json()).fieldErrors, { file: code });
    }
    const inbox = await (await crm.adminHandler(new Request(origin + "/api/crm/inbox"))).json();
    assert.equal(inbox.items.length, 1);
    const item = await (
      await crm.adminHandler(new Request(origin + "/api/crm/inbox?id=" + inbox.items[0].id))
    ).json();
    assert.deepEqual(item.linkFields, ["file"]);
    assert.equal(
      item.answers.find(({ name }) => name === "file").value,
      "https://example.com/part.stl",
    );
    await crm.close();
  },
);

test("retention needs an explicit per-form policy and validates cleanup options", async () => {
  const crm = createCrm(forms);
  await assert.rejects(crm.purgeExpired("contact", { apply: true }), /retentionMonths/);
  for (const retentionMonths of [
    { other: 1 },
    { contact: 0 },
    { contact: 1.5 },
    { contact: "12" },
    null,
  ]) {
    assert.throws(() => createCrm(forms, { retentionMonths }));
  }
});

test(
  "inbox retention uses last contact, protects projects and leaves other forms alone",
  { skip: !database },
  async (t) => {
    const options = await isolated(t, true);
    const { pool } = options;
    const crm = createCrm(forms, {
      ...options,
      authorizeAdmin: async () => {},
      retentionMonths: { contact: 12 },
    });
    async function add(email, age, form = "contact") {
      return (
        await pool.query(
          "INSERT INTO crm_submissions(form,label,answers,created_at) VALUES ($1,'Test',$2,now()-$3::interval) RETURNING id",
          [form, JSON.stringify([{ name: "email", label: "Email", value: email }]), age],
        )
      ).rows[0].id;
    }
    const act = async (id, action) =>
      assert.equal((await crm.adminHandler(post({ id, action }))).status, 200);
    const read = async (id) =>
      (
        await crm.adminHandler(new Request(origin + "/admin?id=" + id, { headers: { origin } }))
      ).json();
    const project = await add("client@test.com", "13 months");
    await act(project, "hold");
    await act(project, "archive");
    assert.equal((await read(project)).retentionHold, true);
    await pool.query(
      "UPDATE crm_submissions SET archived_at=now()-interval '10 days' WHERE id=$1",
      [project],
    );
    assert.equal((await crm.purgeArchived({ olderThanDays: 1, apply: true })).deleted, 0);
    const old = await add("returning@test.com", "15 months");
    await add("RETURNING@test.com", "11 months");
    const replied = await add("external@test.com", "14 months");
    await act(replied, "contacted");
    assert.ok((await read(replied)).lastContactAt);
    await add("expired@test.com", "1 day", "newsletter");
    await add("expired@test.com", "13 months");
    await add("other@test.com", "14 months");
    await assert.rejects(crm.purgeExpired("newsletter", { apply: true }));
    await assert.rejects(crm.purgeExpired("contact", { apply: "true" }));
    await assert.rejects(crm.purgeExpired("contact", { limit: 0 }));
    assert.deepEqual(await crm.purgeExpired("contact"), { matched: 2, deleted: 0, more: false });
    assert.deepEqual(await crm.purgeExpired("contact", { apply: true, limit: 1 }), {
      matched: 1,
      deleted: 1,
      more: true,
    });
    assert.equal((await crm.purgeExpired("contact", { apply: true })).deleted, 1);
    assert.equal((await pool.query("SELECT 1 FROM crm_submissions")).rowCount, 5);
    assert.equal((await read(old)).id, old);
    await act(project, "release");
    assert.equal((await crm.purgeExpired("contact", { apply: true })).deleted, 1);
    assert.equal((await crm.purgeExpired("contact", { apply: true })).deleted, 0);
  },
);

test("configuration warnings name settings once and never expose their values", async (t) => {
  const warnings = [];
  t.mock.method(console, "warn", (message) => warnings.push(message));
  const make = (options) => createCrm(forms, options);
  const pool = connect("postgresql://test@127.0.0.1:1/none");
  t.after(() => pool.end());
  for (const [options, setting] of [
    [{ origin: "https://private-value.test/path" }, "SITE_URL"],
    [{ origin, databaseUrl: "" }, "DATABASE_URL"],
    [{ origin, pool, secret: "private-value" }, "BETTER_AUTH_SECRET"],
    [
      { origin, pool, secret: "s".repeat(40), passwordHash: "private-value" },
      "CRM_ADMIN_PASSWORD_HASH",
    ],
  ]) {
    const admin = make(options);
    const before = warnings.length;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await admin.adminHandler(new Request(origin));
      assert.equal(result.status, 503);
      assert.deepEqual(await result.json(), { error: "unavailable" });
    }
    assert.equal(warnings.length, before + 1);
    assert.ok(warnings.at(-1).includes(setting));
    assert.doesNotMatch(warnings.at(-1), /private-value/);
  }
  assert.equal(pool.totalCount, 0);
});
