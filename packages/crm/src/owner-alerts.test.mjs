import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { connect } from "@7ovr/core/postgres";
import { createCrm, migrate } from "@7ovr/crm";
import { hashAdminPassword } from "@7ovr/core/auth";
import { AccessError } from "@7ovr/core/security";

const database = process.env.CMS_TEST_DATABASE_URL;
const origin = "https://example.test";
const forms = {
  contact: {
    label: "Site",
    fields: {
      message: { type: "text", label: "Message", required: true },
      email: { type: "email", label: "Email", required: true },
    },
  },
};
const post = (input, headers = {}) =>
  new Request(origin + "/api/crm/inbox", {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(input),
  });
function suite(name, run) {
  test(name, { skip: !database }, async (t) => {
    const url = new URL(database);
    const schema = "alerts_" + randomUUID().replaceAll("-", "");
    const owner = connect(database);
    await owner.query("CREATE SCHEMA " + schema);
    url.searchParams.set("options", "-c search_path=" + schema);
    const pool = connect(url.href);
    t.after(async () => {
      await pool.end();
      try {
        await owner.query("DROP SCHEMA " + schema + " CASCADE");
      } finally {
        await owner.end();
      }
    });
    await migrate(pool);
    const secret = randomUUID();
    const calls = [],
      tasks = [];
    const create = (config = {}, overrides = {}) =>
      createCrm(forms, {
        pool,
        secret,
        origin,
        ...(!overrides.passwordHash && { authorizeAdmin: async () => {} }),
        rateLimit: { sitePerMinute: 1000, clientPerMinute: 1000 },
        ownerAlerts: {
          forms: ["contact"],
          dailyCap: 20,
          to: "owner@example.org",
          from: "alerts@example.org",
          schedule: (work) => tasks.push(work),
          transport: async (message, { idempotencyKey }) => {
            calls.push({ message, idempotencyKey });
            return { status: "accepted", id: "fake" };
          },
          ...config,
        },
        ...overrides,
      });
    const crm = create();
    const settings = async (instance = crm) =>
      (await instance.adminHandler(new Request(origin + "?view=notifications"))).json();
    const toggle = async (enabled, instance = crm) => {
      const { revision } = await settings(instance);
      const response = await instance.adminHandler(
        post({ action: "setOwnerAlerts", enabled, revision }),
      );
      assert.equal(response.status, 200);
      assert.equal((await response.json()).enabled, enabled);
    };
    const send = (message = "visitor-canary", instance = crm) =>
      instance.submit("contact")(post({ message, email: "private@example.net" }));
    await run({ t, pool, crm, create, calls, tasks, settings, toggle, send });
  });
}

suite(
  "admin is guarded, the recipient is fixed, only committed messages get private alerts",
  async ({ pool, crm, create, calls, tasks, settings, toggle, send }) => {
    const denied = create(
      {},
      {
        authorizeAdmin: async () => {
          throw new AccessError(401);
        },
      },
    );
    assert.equal(
      (await denied.adminHandler(new Request(origin + "?view=notifications"))).status,
      401,
    );
    const initial = await settings();
    assert.equal(initial.enabled, false);
    assert.equal(initial.recipient, "owner@example.org");
    const input = { action: "setOwnerAlerts", enabled: true, revision: initial.revision };
    for (const key of ["to", "from", "recipient", "provider", "link", "email"])
      assert.equal(
        (await crm.adminHandler(post({ ...input, [key]: "attacker@example.net" }))).status,
        400,
      );
    assert.equal(
      (await crm.adminHandler(post(input, { origin: "https://other.example" }))).status,
      403,
    );
    assert.equal((await send("off")).status, 202);
    await toggle(true);
    assert.equal((await crm.adminHandler(post(input))).status, 409);
    assert.equal((await crm.submit("contact")(post({ _website: "trap" }))).status, 202);
    assert.equal((await crm.submit("contact")(post({}))).status, 422);
    const results = await Promise.all([send(), send()]);
    for (const response of results) assert.deepEqual(await response.json(), { accepted: true });
    assert.equal(tasks.length, 1);
    assert.equal((await pool.query("SELECT * FROM crm_submissions")).rowCount, 2);
    const {
      rows: [{ submission_id: id }],
    } = await pool.query("SELECT submission_id FROM crm_alerts");
    await Promise.all([tasks[0](), crm.drainAlerts(), crm.drainAlerts()]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].idempotencyKey, "crm-alert/" + id);
    assert.ok(calls[0].message.text.includes(origin + "/admin/inbox?submission=" + id));
    assert.equal(calls[0].message.to, initial.recipient);
    assert.doesNotMatch(JSON.stringify(calls), /visitor-canary|private@example.net/i);
    assert.equal((await settings()).status, "accepted");
    assert.doesNotMatch(
      JSON.stringify(await (await crm.adminHandler(new Request(origin))).json()),
      /owner@example.org/,
    );
  },
);

suite(
  "owner email is localized, self-contained and private in HTML and plain text",
  async ({ create, toggle, send, tasks, calls }) => {
    for (const [locale, heading, action] of [
      ["en", "New enquiry", "Open enquiry"],
      ["pl", "Nowe zapytanie", "Otwórz zapytanie"],
    ]) {
      const siteName = 'A & B <Studio> "North"';
      const instance = create({ locale, siteName, inboxPath: "/private/inbox" });
      await toggle(true, instance);
      await send("visitor-canary-" + locale, instance);
      await tasks.shift()();
      const { message, idempotencyKey } = calls.shift();
      const link = origin + "/private/inbox?submission=" + idempotencyKey.split("/")[1];
      assert.ok(message.subject.includes(siteName));
      assert.ok(message.html.includes('<html lang="' + locale + '"'));
      assert.ok(message.html.includes("A &amp; B &lt;Studio&gt; &quot;North&quot;"));
      assert.deepEqual(
        [...message.html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]),
        [link],
      );
      assert.doesNotMatch(message.html, /<Studio>|<script|<img|url\(/i);
      assert.ok(message.html.length < 50000);
      for (const part of [message.text, message.html]) {
        assert.ok(part.includes(heading));
        assert.ok(part.includes(action));
        assert.ok(part.includes(link));
        assert.doesNotMatch(part, /visitor-canary|private@example.net/);
      }
    }
  },
);

suite("standalone requires its existing login for settings", async ({ create }) => {
  const password = randomUUID();
  const crm = create({}, { passwordHash: await hashAdminPassword(password) });
  const get = (cookie = "") =>
    crm.adminHandler(new Request(origin + "?view=notifications", { headers: { cookie } }));
  assert.equal((await get()).status, 401);
  const login = await crm.authHandler(
    new Request(origin + "/api/crm/auth/password", post({ password })),
  );
  const cookie = login.headers
    .getSetCookie()
    .map((s) => s.split(";")[0])
    .join("; ");
  assert.equal((await get(cookie)).status, 200);
});

suite(
  "cap survives concurrent reservations, toggles and UTC rollover",
  async ({ t, pool, send, toggle, settings }) => {
    const warnings = t.mock.method(console, "warn", () => {});
    await toggle(true);
    for (let i = 0; i < 100; i += 10) {
      const responses = await Promise.all(
        Array.from({ length: 10 }, (_, j) => send("enquiry " + (i + j))),
      );
      for (const response of responses) assert.equal(response.status, 202);
    }
    assert.equal((await pool.query("SELECT * FROM crm_submissions")).rowCount, 100);
    assert.equal((await pool.query("SELECT * FROM crm_alerts")).rowCount, 20);
    assert.equal((await settings()).suppressed, 80);
    await toggle(false);
    await toggle(true);
    await send("extra");
    assert.equal((await settings()).suppressed, 81);
    await pool.query("UPDATE crm_alert_settings SET budget_day=budget_day+1");
    await send("late transaction");
    assert.deepEqual(
      (
        await pool.query(
          "SELECT budget_day > (now() AT TIME ZONE 'UTC')::date AS ahead, reserved, suppressed FROM crm_alert_settings",
        )
      ).rows,
      [{ ahead: true, reserved: 20, suppressed: 82 }],
    );
    await pool.query("UPDATE crm_alert_settings SET budget_day=budget_day-2");
    await send("next day");
    assert.equal((await settings()).suppressed, 0);
    assert.equal((await pool.query("SELECT * FROM crm_alerts")).rowCount, 21);
    await send("next day");
    assert.equal(warnings.mock.callCount(), 82);
    for (const call of warnings.mock.calls)
      assert.deepEqual(call.arguments, ["CRM owner alert skipped: daily cap reached"]);
  },
);

suite(
  "disable, destination changes, deletion and stale jobs cannot replay",
  async ({ pool, crm, create, send, calls, toggle, settings }) => {
    await toggle(true);
    await send("one");
    await toggle(false);
    await toggle(true);
    await crm.drainAlerts();
    await send("two");
    const other = create({ to: "different@example.net" });
    assert.equal((await settings(other)).status, "changed");
    await other.drainAlerts();
    await toggle(true, other);
    await other.drainAlerts();
    await toggle(true);
    await crm.drainAlerts();
    await send("three");
    await pool.query("DELETE FROM crm_submissions");
    await crm.drainAlerts();
    await send("old");
    await pool.query("UPDATE crm_alerts SET created_at=now()-interval '24 hours'");
    assert.equal((await crm.drainAlerts()).expired, 1);
    assert.equal(calls.length, 0);
  },
);

suite(
  "retry after ambiguous provider response uses the same key and ignores stale workers",
  async ({ pool, create, send, toggle }) => {
    const requests = [];
    const instance = create({
      transport: async (msg, { idempotencyKey }) => {
        requests.push([msg, idempotencyKey]);
        if (requests.length === 1) throw new Error("offline");
        return { status: "accepted", id: "provider" };
      },
    });
    await toggle(true);
    await send("retry", instance);
    await pool.query("UPDATE crm_alerts SET created_at=now()-interval '3 hours'");
    const report = await instance.drainAlerts();
    assert.equal(report.pending, 1);
    assert.ok(report.oldestPendingSeconds >= 10800);
    assert.equal(report.ok, false);
    await pool.query("UPDATE crm_alerts SET due_at=now(),lease_until=now()-interval '1 second'");
    const recovered = await instance.drainAlerts();
    assert.equal(recovered.accepted, 1);
    assert.equal(recovered.oldestPendingSeconds, null);
    assert.equal(recovered.ok, true);
    assert.deepEqual(requests[0], requests[1]);
    const failed = create({ transport: async () => ({ status: "failed", category: "rejected" }) });
    await send("fail", failed);
    assert.equal((await failed.drainAlerts()).ok, false);
    assert.equal((await failed.drainAlerts()).failed, 1);
  },
);

suite(
  "unavailable migration and scheduler failure preserve public responses",
  async ({ pool, crm, toggle, create, send }) => {
    await toggle(true);
    assert.equal(
      (
        await send(
          "wake",
          create({
            schedule: () => {
              throw new Error("oops");
            },
          }),
        )
      ).status,
      202,
    );
    assert.equal((await crm.drainAlerts()).accepted, 1);
    await pool.query(
      "DROP TABLE crm_alerts,crm_alert_settings; DELETE FROM crm_migrations WHERE name LIKE '004-%' OR name LIKE '005-%'",
    );
    assert.equal((await send("json")).status, 202);
    assert.equal(
      (
        await crm.submit("contact", { successPath: "/thanks" })(
          post({ message: "html", email: "a@example.org" }),
        )
      ).status,
      303,
    );
    assert.equal((await pool.query("SELECT * FROM crm_submissions")).rowCount, 3);
    await migrate(pool);
    assert.equal((await crm.drainAlerts()).pending, 0);
  },
);

suite(
  "a reclaimed lease fences the late completion of the previous worker",
  async ({ pool, toggle, create, send, crm }) => {
    const started = Promise.withResolvers();
    const late = Promise.withResolvers();
    const stuck = create({
      transport: async () => {
        started.resolve();
        return late.promise;
      },
    });
    await toggle(true);
    await send("interrupted");
    const pending = stuck.drainAlerts();
    await started.promise;
    await pool.query("UPDATE crm_alerts SET lease_until=now()-interval '1 second'");
    assert.equal((await crm.drainAlerts()).accepted, 1);
    late.resolve({ status: "failed", category: "rejected" });
    await pending;
    const result = await pool.query("SELECT state,attempts,provider_id FROM crm_alerts");
    assert.deepEqual(result.rows, [{ state: "accepted", attempts: 2, provider_id: "fake" }]);
  },
);

suite(
  "a failed alert insert rolls back the admission, submission and budget together",
  async ({ pool, toggle, send }) => {
    await toggle(true);
    await pool.query("ALTER TABLE crm_alerts ADD CONSTRAINT interrupt CHECK(false)");
    assert.equal((await send("transaction")).status, 503);
    assert.equal((await pool.query("SELECT * FROM crm_submissions")).rowCount, 0);
    await pool.query("ALTER TABLE crm_alerts DROP CONSTRAINT interrupt");
    assert.equal((await send("transaction")).status, 202);
    assert.equal((await pool.query("SELECT reserved FROM crm_alert_settings")).rows[0].reserved, 1);
    assert.equal((await pool.query("SELECT * FROM crm_alerts")).rowCount, 1);
  },
);

suite(
  "invalid configuration and entirely unconfigured installs keep saving",
  async ({ pool, send, create }) => {
    for (const instance of [
      create({ to: "a@example.com,b@example.com" }),
      create({ inboxPath: "//bad.test" }),
      create({}, { ownerAlerts: undefined }),
    ]) {
      assert.equal((await send(randomUUID(), instance)).status, 202);
      assert.equal(
        (await instance.adminHandler(new Request(origin + "?view=notifications"))).status,
        404,
      );
      assert.equal(await instance.drainAlerts(), null);
    }
    assert.equal((await pool.query("SELECT * FROM crm_submissions")).rowCount, 3);
  },
);

suite(
  "a transient failure retries after the response, with identical private contents",
  async ({ create, send, toggle, tasks, settings }) => {
    const messages = [];
    const crm = create({
      transport: async (body, { idempotencyKey }) => {
        messages.push({ body, idempotencyKey });
        return messages.length === 1 ? { status: "retry" } : { status: "accepted", id: "ok" };
      },
    });
    await toggle(true, crm);
    assert.equal((await send("deferred", crm)).status, 202);
    assert.equal(messages.length, 0);
    await tasks[0]();
    assert.equal(messages.length, 2);
    assert.deepEqual(messages[0], messages[1]);
    assert.equal((await settings(crm)).status, "accepted");
  },
);

suite(
  "a stale settings panel cannot approve a different destination",
  async ({ settings, create }) => {
    const current = await settings();
    const moved = create({ to: "replacement@example.org" });
    const response = await moved.adminHandler(
      post({ action: "setOwnerAlerts", enabled: true, revision: current.revision }),
    );
    assert.equal(response.status, 409);
    assert.equal((await settings(moved)).enabled, false);
  },
);

suite(
  "a changed recipient can disable all deployments before a rollback",
  async ({ create, crm, toggle, settings, send, calls }) => {
    await toggle(true);
    await send("pending");
    const next = create({ to: "next@example.org" });
    assert.equal((await settings(next)).status, "changed");
    await toggle(false, next);
    assert.equal((await settings()).status, "off");
    await send("rollback");
    await crm.drainAlerts();
    assert.equal(calls.length, 0);
  },
);

suite(
  "hourly recovery can succeed in hour 22 and never sends after hour 23",
  async ({ pool, create, toggle, send, tasks }) => {
    const keys = [];
    const instance = create({
      transport: async (_, options) => {
        keys.push(options.idempotencyKey);
        return keys.length === 24 ? { status: "accepted", id: "back" } : { status: "retry" };
      },
    });
    await toggle(true);
    await send("outage", instance);
    await tasks[0]();
    assert.equal(keys.length, 2);
    for (let hour = 1; hour <= 22; hour++) {
      await pool.query(
        "UPDATE crm_alerts SET created_at=created_at-interval '1 hour',due_at=due_at-interval '1 hour'",
      );
      const result = await instance.drainAlerts();
      assert.equal(result.accepted, hour === 22 ? 1 : 0);
      assert.equal(result.failed, 0);
    }
    assert.equal(keys.length, 24);
    assert.equal(new Set(keys).size, 1);
    await send("stale", instance);
    await pool.query(
      "UPDATE crm_alerts SET created_at=now()-interval '23 hours' WHERE state='pending'",
    );
    const expired = await instance.drainAlerts();
    assert.equal(expired.failureReasons.expired, 1);
    assert.equal(expired.newFailures, 1);
    assert.equal(keys.length, 24);
  },
);

suite(
  "a later success cannot hide new failures from recovery",
  async ({ create, toggle, send, tasks, crm, pool, settings }) => {
    await toggle(true);
    const failed = create({
      transport: async () => ({ status: "failed", category: "credentials" }),
    });
    await send("rejected", failed);
    await tasks[0]();
    await send("successful", crm);
    await tasks[1]();
    assert.equal((await settings()).status, "failed");
    const reports = await Promise.all([crm.drainAlerts(), crm.drainAlerts()]);
    assert.equal(reports.filter((report) => !report.ok).length, 1);
    assert.equal(reports[0].newFailures + reports[1].newFailures, 1);
    assert.equal(reports[0].failureReasons.credentials, 1);
    assert.equal((await crm.drainAlerts()).ok, true);
    await send("crash");
    await pool.query(
      "UPDATE crm_alerts SET attempts=26,lease_until=now()-interval '1 minute',error_category='retry' WHERE state='pending'",
    );
    const report = await crm.drainAlerts();
    assert.equal(report.failureReasons.exhausted, 1);
    assert.equal(report.newFailures, 1);
    assert.equal(report.ok, false);
  },
);

suite(
  "a separate app role without alert permissions still saves the enquiry",
  async ({ t, pool, create, send, toggle, crm }) => {
    const {
      rows: [{ schema, admin }],
    } = await pool.query(
      "SELECT current_schema AS schema, current_setting('is_superuser') AS admin",
    );
    if (admin !== "on") return t.skip("Requires a disposable superuser to exercise separate roles");
    const role = "app_" + randomUUID().replaceAll("-", "");
    const url = new URL(database);
    url.searchParams.set("options", "-c search_path=" + schema + " -c role=" + role);
    const app = connect(url.href);
    await pool.query("CREATE ROLE " + role);
    try {
      await pool.query("GRANT USAGE ON SCHEMA " + schema + " TO " + role);
      await pool.query(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON crm_submissions,crm_limits TO " + role,
      );
      const restricted = () => create({}, { pool: app });
      assert.equal((await send("off", restricted())).status, 202);
      await toggle(true, crm);
      await pool.query("GRANT SELECT,UPDATE ON crm_alert_settings TO " + role);
      await pool.query("GRANT SELECT,UPDATE,DELETE ON crm_alerts TO " + role);
      const instance = restricted();
      assert.equal((await send("no insert", instance)).status, 202);
      assert.equal(
        (await instance.adminHandler(new Request(origin + "?view=notifications"))).status,
        503,
      );
      await assert.rejects(instance.drainAlerts(), /privileges/);
      await pool.query("GRANT INSERT ON crm_alerts TO " + role);
      assert.equal((await send("repaired", restricted())).status, 202);
      assert.equal(
        (await pool.query("SELECT count(*)::int AS n FROM crm_submissions")).rows[0].n,
        3,
      );
      assert.equal((await pool.query("SELECT * FROM crm_alerts")).rowCount, 1);
      await pool.query("REVOKE INSERT ON crm_submissions FROM " + role);
      assert.equal((await send("base permission denied", restricted())).status, 503);
    } finally {
      await app.end();
      await pool.query("DROP OWNED BY " + role);
      await pool.query("DROP ROLE " + role);
    }
  },
);

suite(
  "upgrade from 004 reports retained failures once without resending",
  async ({ pool, crm, send, toggle, create, tasks, calls }) => {
    await toggle(true);
    await send(
      "previous",
      create({ transport: async () => ({ status: "failed", category: "quota" }) }),
    );
    await tasks[0]();
    await pool.query(
      "ALTER TABLE crm_alerts DROP COLUMN reported; DELETE FROM crm_migrations WHERE name LIKE '005-alert-reporting.sql:%'",
    );
    await migrate(pool);
    await migrate(pool);
    const report = await crm.drainAlerts();
    assert.equal(report.failureReasons.quota, 1);
    assert.equal(report.newFailures, 1);
    assert.equal((await crm.drainAlerts()).newFailures, 0);
    assert.equal(calls.length, 0);
  },
);

suite(
  "the configured final origin must match both the inbox and the form",
  async ({ create, calls, tasks }) => {
    const site = "https://www.example.test";
    const request = () =>
      new Request(site + "/api/contact", {
        method: "POST",
        headers: { origin: site, "content-type": "application/json" },
        body: JSON.stringify({ message: "hello", email: "visitor@example.test" }),
      });
    const inbox = () => new Request(site + "/api/crm/inbox?view=notifications");
    const apex = create();
    assert.equal((await apex.submit("contact")(request())).status, 403);
    assert.equal((await apex.adminHandler(inbox())).status, 403);
    const instance = create({}, { origin: site });
    const { revision } = await (await instance.adminHandler(inbox())).json();
    const response = await instance.adminHandler(
      new Request(inbox().url, {
        method: "POST",
        headers: { origin: site, "content-type": "application/json" },
        body: JSON.stringify({ action: "setOwnerAlerts", enabled: true, revision }),
      }),
    );
    assert.equal(response.status, 200);
    assert.equal((await instance.submit("contact")(request())).status, 202);
    await tasks[0]();
    assert.ok(calls[0].message.text.includes(site + "/admin/inbox?submission="));
  },
);
