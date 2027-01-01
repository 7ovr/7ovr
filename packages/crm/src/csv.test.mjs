import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createCrm, migrate } from "@7ovr/crm";
import { connect } from "@7ovr/core/postgres";
import { AccessError } from "@7ovr/core/security";

const database = process.env.CMS_TEST_DATABASE_URL;
const origin = "https://studio.example";
const options = {
  kind: "enquiries",
  status: "inbox",
  sort: "received",
  direction: "desc",
  delimiter: ",",
};
const evidence = { ...options, kind: "consent", form: "news", field: "newsletter", email: "email" };
const email = { type: "email", label: "Email" };
const forms = {
  lead: { label: "Lead", fields: { email, phone: { type: "tel", label: "Phone" } } },
  news: {
    label: "News",
    fields: {
      email,
      newsletter: { type: "consent", label: "New label" },
      privacy: { type: "consent", label: "Privacy" },
    },
  },
};

function post(input, signal, url = origin + "/api/crm/inbox") {
  return new Request(url, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    signal,
    body: JSON.stringify({ action: "export", options: input }),
  });
}

async function setup(t) {
  const schema = "csv_" + randomBytes(8).toString("hex");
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
  await migrate(pool, { sharedAuth: true });
  const crm = createCrm(forms, { pool, origin, authorizeAdmin: async () => {} });
  return { pool, crm, download: (input, signal) => crm.adminHandler(post(input, signal)) };
}

async function csv(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.match(
    response.headers.get("content-disposition"),
    /^attachment; filename="7ovr-\w+.csv"$/,
  );
  assert.match(response.headers.get("content-type"), /^text\/csv/);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(0, 3).toString("hex"), "efbbbf");
  const text = bytes.subarray(3).toString();
  assert.ok(text.endsWith("\r\n"));
  return text.slice(0, -2);
}

test("exports require an authorized POST and validate form, field, sort and delimiter", async (t) => {
  const pool = connect("postgresql://test@127.0.0.1:1/none");
  t.after(() => pool.end());
  const denied = createCrm(forms, {
    pool,
    origin,
    authorizeAdmin: async (_req, method) => {
      assert.equal(method, "POST");
      throw new AccessError(401);
    },
  });
  assert.equal((await denied.adminHandler(post(options))).status, 401);
  const crm = createCrm(forms, { pool, origin, authorizeAdmin: async () => {} });
  const cross = post(options);
  cross.headers.set("origin", "https://elsewhere.test");
  assert.equal((await crm.adminHandler(cross)).status, 403);
  for (const change of [
    { form: "old" },
    { field: "email" },
    { email: "newsletter" },
    { field: "unknown" },
    { sort: "email" },
    { delimiter: "|" },
    { page: 1 },
    { query: "" },
  ]) {
    assert.equal((await crm.adminHandler(post({ ...evidence, ...change }))).status, 400);
  }
  assert.equal(
    (await crm.adminHandler(post(options, undefined, origin + "/?q=hidden"))).status,
    400,
  );
  assert.equal(pool.totalCount, 0);
});

test(
  "enquiries and contacts match pages, status, form, search and directory counts",
  { skip: !database },
  async (t) => {
    const { pool, crm, download } = await setup(t);
    await pool.query(`INSERT INTO crm_submissions(form,label,answers,created_at)
    SELECT 'lead','Lead',jsonb_build_array(jsonb_build_object('name','email','label','Email','value','Lead'||(i%18)||'@test.com')),now()-interval '1 minute'*i FROM generate_series(1,27) i`);
    await pool.query(`INSERT INTO crm_submissions(form,label,answers,archived)
    VALUES ('news','News','[{"name":"email","value":"lead1@test.com"},{"name":"name","value":"Anna"}]',true),
    ('lead','Lead','[{"name":"phone","value":"+48 123"}]',false)`);
    const filters = { ...options, query: "LEAD", form: "lead" };
    const result = (await csv(await download(filters))).split("\r\n");
    assert.equal(result.length, 28);
    assert.equal(
      (await csv(await download({ ...filters, kind: "contacts" }))).split("\r\n").length,
      19,
    );
    for (const kind of ["enquiries", "contacts"]) {
      const sort = kind === "contacts" ? "submissions" : "submission";
      const params = new URLSearchParams({
        form: "lead",
        folder: kind === "contacts" ? "contacts" : "inbox",
        sort,
        direction: "asc",
        page: "2",
        pageSize: "10",
      });
      if (kind === "contacts") params.set("status", "inbox");
      const response = await crm.adminHandler(
        new Request(origin + "/api/crm/inbox?" + params, {
          method: "POST",
          headers: { origin, "content-type": "application/json" },
          body: JSON.stringify({ action: "search", query: "LEAD" }),
        }),
      );
      const items = (await response.json()).items;
      const lines = (await csv(await download({ ...filters, kind, sort, direction: "asc" }))).split(
        "\r\n",
      );
      assert.deepEqual(
        lines.slice(11, 21).map((line) => line.split('"')[kind === "contacts" ? 3 : 1]),
        items.map((row) => (kind === "contacts" ? row.senderEmail : row.id)),
      );
    }
    assert.match(
      await csv(await download({ ...filters, kind: "contacts", query: "Anna" })),
      /"Anna","lead1@test.com","3"/,
    );
    assert.equal((await download({ ...filters, status: "read" })).status, 404);
    assert.equal((await download({ ...options, status: "archived", form: "lead" })).status, 404);
    assert.equal(
      (await pool.query("SELECT count(*) FROM crm_submissions WHERE is_read")).rows[0].count,
      "0",
    );
  },
);

test(
  "consent exports preserve wording, repeat grants and submitted email without unrelated answers",
  { skip: !database },
  async (t) => {
    const { pool, download } = await setup(t);
    for (const [field, label, value] of [
      ["newsletter", 'Zgoda na "list";\nŁódź', true],
      ["newsletter", "Other", true],
      ["privacy", "Private", true],
      ["newsletter", "No", false],
    ]) {
      await pool.query("INSERT INTO crm_submissions(form,label,answers) VALUES('news','News',$1)", [
        JSON.stringify([
          { name: "email", label: "Email", value: "User@Test.com" },
          { name: field, label, value },
          { name: "retired", value: "=1+2" },
          { name: "phone", value: "+48 123" },
        ]),
      ]);
    }
    const csvText = await csv(await download({ ...evidence, delimiter: ";" }));
    assert.equal(csvText.split("\r\n").length, 3);
    assert.match(csvText, /"news";"newsletter";"User@Test.com";"Zgoda na ""list"";\nŁódź"/);
    assert.doesNotMatch(csvText, /Private|"No"|retired|phone/);
    const polish = { language: "pl", timeZone: "Europe/Warsaw", delimiter: ";" };
    await pool.query("UPDATE crm_submissions SET created_at = '2026-12-30T23:30:00Z'");
    const shown = await csv(await download({ ...options, ...polish }));
    assert.ok(shown.startsWith('"ID zgłoszenia";"Formularz";"Otrzymano";"Status";'));
    assert.match(shown, /"News: Email";"News: Zgoda na|"News: Email";"News: (Other|No)/);
    assert.match(shown, /"News";"2026-12-31 00:30:00";"Nieprzeczytane";"User@Test\.com";"Tak"/);
    assert.ok(shown.includes('"News: retired"') && shown.includes('"Nie"'));
    const contacts = await csv(await download({ ...options, ...polish, kind: "contacts" }));
    assert.ok(contacts.startsWith('"Imię i nazwisko";"E-mail"'));
    assert.equal((await download({ ...options, timeZone: "Mars/Base" })).status, 400);
    const all = await csv(await download(options));
    assert.ok(
      all.includes('"news.retired"') && all.includes('"\'=1+2"') && all.includes('"\'+48 123"'),
    );
  },
);

test(
  "exports enforce a complete result at the row and encoded byte limits",
  { skip: !database },
  async (t) => {
    const { pool, download } = await setup(t);
    await pool.query(`INSERT INTO crm_submissions(form,label,answers)
    SELECT 'lead','Lead',jsonb_build_array(jsonb_build_object('name','email','label','Email','value',i||'@test.com')) FROM generate_series(1,5000) i`);
    for (const kind of ["enquiries", "contacts"]) {
      assert.equal((await csv(await download({ ...options, kind }))).split("\r\n").length, 5001);
    }
    await pool.query(
      `INSERT INTO crm_submissions(form,label,answers) VALUES ('lead','Lead','[{"name":"email","label":"Email","value":"more@test.com"}]')`,
    );
    for (const kind of ["enquiries", "contacts"]) {
      const response = await download({ ...options, kind });
      assert.equal(response.status, 413);
      assert.deepEqual(await response.json(), { error: "export_too_large" });
    }
    await pool.query("DELETE FROM crm_submissions");
    const count = 1100;
    await pool.query(
      `INSERT INTO crm_submissions(form,label,answers)
    SELECT 'lead','Lead','[{"name":"message","label":"Text","value":"Ł"}]' FROM generate_series(1,$1)`,
      [count],
    );
    const overhead = (await (await download(options)).arrayBuffer()).byteLength;
    const limit = 10 * 1024 * 1024;
    const extra = limit - overhead;
    await pool.query(
      `WITH payload AS (SELECT id,row_number() OVER () AS n FROM crm_submissions)
    UPDATE crm_submissions s SET answers=jsonb_set(answers,'{0,value}',to_jsonb('Ł'||repeat('a',$1::int+CASE WHEN n<=$2 THEN 1 ELSE 0 END)))
    FROM payload p WHERE p.id=s.id`,
      [Math.floor(extra / count), extra % count],
    );
    const exact = await download(options);
    assert.equal((await exact.arrayBuffer()).byteLength, limit);
    await pool.query(
      "UPDATE crm_submissions SET label='Leads' WHERE id=(SELECT id FROM crm_submissions LIMIT 1)",
    );
    assert.equal((await download(options)).status, 413);
  },
);

test(
  "one snapshot per export, no competing downloads or delivery after revocation",
  { skip: !database },
  async (t) => {
    const { pool, download } = await setup(t);
    await pool.query(`INSERT INTO crm_submissions(form,label,answers)
    SELECT 'lead','Lead','[{"name":"message","value":"old","label":"Text"}]' FROM generate_series(1,160)`);
    const second = createCrm(forms, { pool, origin, authorizeAdmin: async () => {} });
    const firstBatch = Promise.withResolvers();
    const resume = Promise.withResolvers();
    pool.once("acquire", (client) => {
      const run = client.query.bind(client);
      client.query = async (...args) => {
        const result = await run(...args);
        if (String(args[0]).startsWith("FETCH ")) {
          client.query = run;
          firstBatch.resolve();
          await resume.promise;
        }
        return result;
      };
    });
    const pending = download(options);
    await Promise.race([
      firstBatch.promise,
      pending.then(() => assert.fail("Expected cursor batches")),
    ]);
    try {
      assert.equal((await download(options)).status, 429);
      assert.equal((await second.adminHandler(post(options))).status, 429);
      await pool.query("UPDATE crm_submissions SET archived=true");
    } finally {
      resume.resolve();
    }
    assert.equal((await csv(await pending)).split("\r\n").length, 161);
    assert.equal((await download(options)).status, 404);
    let checks = 0;
    const expired = createCrm(forms, {
      pool,
      origin,
      authorizeAdmin: async () => {
        if (++checks > 1) throw new AccessError(401);
      },
    });
    const denied = await expired.adminHandler(post({ ...options, status: "archived" }));
    assert.equal(denied.status, 401);
    assert.equal(denied.headers.get("content-disposition"), null);
  },
);

test(
  "cancelling while a database statement is blocked releases the export slot",
  { skip: !database },
  async (t) => {
    const { pool, download } = await setup(t);
    const blocker = await pool.connect();
    const controller = new AbortController();
    try {
      await blocker.query("BEGIN; LOCK TABLE crm_submissions IN ACCESS EXCLUSIVE MODE");
      const started = Promise.withResolvers();
      pool.once("acquire", (client) => {
        const run = client.query.bind(client);
        client.query = (...args) => {
          const result = run(...args);
          if (String(args[0]).startsWith("DECLARE ")) started.resolve();
          return result;
        };
      });
      const job = download(options, controller.signal);
      await Promise.race([
        started.promise,
        job.then(() => assert.fail("Expected a blocked export")),
      ]);
      controller.abort();
      assert.equal((await job).status, 504);
    } finally {
      try {
        await blocker.query("ROLLBACK");
        await blocker.query(
          "BEGIN; SET LOCAL lock_timeout = 2000; SELECT pg_advisory_xact_lock('crm_submissions'::regclass::oid::bigint); COMMIT",
        );
      } finally {
        blocker.release();
      }
    }
    assert.equal((await download(options)).status, 404);
  },
);
