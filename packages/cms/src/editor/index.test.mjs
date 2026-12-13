import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { Client } from "pg";
import { connect } from "@7ovr/core/postgres";
import { createCms } from "@7ovr/cms/next";
import { openEditor, hashEditorPassword, EditorAccessError } from "@7ovr/cms/editor";
import { migrate, openStore } from "@7ovr/cms/postgres";

const databaseUrl = process.env.CMS_TEST_DATABASE_URL;
const origin = "https://editor.example.test";
const site = {
  locales: ["pl", "en"],
  defaultLocale: "pl",
  pages: {
    home: { cover: { type: "image", localized: true, required: true }, price: { type: "number" } },
  },
};

function request(path, { method = "GET", cookie = "", body, headers = {} } = {}) {
  return new Request(new URL(path, origin), {
    method,
    headers: { origin, cookie, ...headers },
    body,
  });
}

function login(editor, password, headers = {}) {
  return editor.authHandler(
    request("/api/cms/auth/password", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ password }),
    }),
  );
}

async function signIn(editor, password) {
  const response = await login(editor, password);
  assert.equal(response.status, 200);
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.some((cookie) => cookie.includes("HttpOnly") && cookie.includes("Secure")));
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

test(
  "editor sessions protect drafts and persistent image publications",
  { skip: !databaseUrl },
  async (t) => {
    const testSchema = "cms_test_" + randomBytes(12).toString("hex");
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query("CREATE SCHEMA " + testSchema);
    t.after(async () => {
      try {
        await admin.query("DROP SCHEMA " + testSchema + " CASCADE");
      } finally {
        await admin.end();
      }
    });
    const isolated = new URL(databaseUrl);
    isolated.searchParams.set("options", "-c search_path=" + testSchema);
    const testUrl = isolated.href;
    await migrate(testUrl);
    const password = randomUUID();
    const options = {
      databaseUrl: testUrl,
      origin,
      secret: randomBytes(32).toString("hex"),
      passwordHash: await hashEditorPassword(password),
      blobToken: "vercel_blob_rw_fixture_local",
    };
    const editor = openEditor(site, options);
    const pool = connect(testUrl);
    t.after(() => pool.end());
    const { secret, passwordHash } = options;
    await migrate(pool);
    const textOnly = openEditor(site, { origin, secret, passwordHash, pool });

    const textCookie = await signIn(textOnly, password);
    const unavailable = await textOnly.adminHandler(
      request("/api/cms/edit?operation=upload", {
        method: "POST",
        cookie: textCookie,
        body: "image",
      }),
    );
    assert.equal(unavailable.status, 422);
    assert.match((await unavailable.json()).error, /Image storage is unavailable/);
    assert.equal((await textOnly.readLocalMedia(randomUUID())).status, 404);
    await textOnly.close();
    const env = {
      CMS_ORIGIN: origin,
      CMS_ADMIN_PASSWORD_HASH: passwordHash,
      BETTER_AUTH_SECRET: secret,
    };
    for (const [name, value] of Object.entries(env)) {
      const previous = process.env[name];
      process.env[name] = value;
      t.after(() => {
        if (previous === undefined) delete process.env[name];
        else process.env[name] = previous;
      });
    }
    const { authorizeAdmin } = createCms(site, { pool });
    await authorizeAdmin(request("/another-product", { cookie: textCookie }), "GET");
    await assert.rejects(authorizeAdmin(request("/another-product"), "GET"), EditorAccessError);
    await assert.rejects(
      authorizeAdmin(request("/another-product", { cookie: textCookie }), "POST"),
      { status: 405 },
    );
    await assert.rejects(
      authorizeAdmin(
        request("/another-product", {
          cookie: textCookie,
          method: "POST",
          headers: { origin: "https://other.example.test" },
        }),
        "POST",
      ),
      { status: 403 },
    );
    await assert.rejects(
      authorizeAdmin(request("/another-product", { cookie: textCookie, method: "PUT" }), "PUT"),
      { status: 405 },
    );
    const borrowed = openStore(site, pool);
    await borrowed.close();
    assert.deepEqual(await pool.query("SELECT 1 AS ok").then((result) => result.rows), [{ ok: 1 }]);
    const store = openStore(site, testUrl);
    t.after(() => Promise.all([editor.close(), store.close()]));
    const scope = { entryId: randomUUID(), locale: "pl" };
    const get = (cookie) => request("/api/cms/draft", { cookie });
    const post = (cookie, body) => request("/api/cms/edit", { method: "POST", cookie, body });
    for (const check of [
      () => editor.readDraft(get(), scope),
      () => editor.readPreview(get(), scope),
      () => editor.history(get(), scope),
      () => editor.saveDraft(post(), scope, 0, {}),
      () => editor.createEntry(post(), "pages", "home"),
      () => editor.publish(post(), scope, 0),
      () => editor.restoreDraft(post(), scope, 0, 1),
      () => editor.uploadImage(post()),
    ])
      await assert.rejects(check, { status: 401 });
    for (const path of [
      "sign-up/email",
      "sign-in/email",
      "forget-password",
      "list-sessions",
      "update-user",
    ]) {
      assert.equal(
        (await editor.authHandler(request("/api/cms/auth/" + path, { method: "POST" }))).status,
        404,
      );
    }
    assert.equal((await login(editor, "wrong")).status, 401);
    const first = await signIn(editor, password);
    const second = await signIn(editor, password);
    assert.equal(
      (
        await editor.authHandler(
          request("/api/cms/auth/sign-out", { method: "POST", cookie: first }),
        )
      ).status,
      200,
    );
    await assert.rejects(editor.readDraft(get(first), scope), { status: 401 });
    assert.equal(await editor.readDraft(get(second), scope), null);
    await assert.rejects(editor.createEntry(get(second), "pages", "home"), { status: 405 });
    await assert.rejects(
      editor.createEntry(
        request("/write", {
          method: "POST",
          cookie: second,
          headers: { origin: "https://other.example.test" },
        }),
        "pages",
        "home",
      ),
      { status: 403 },
    );
    assert.equal(
      (
        await editor.authHandler(
          request("https://old-deployment.example.test/api/cms/auth/get-session", {
            cookie: second,
          }),
        )
      ).status,
      403,
    );

    const files = new Map();
    const server = createServer(async (req, res) => {
      if (req.method !== "PUT" || req.headers.authorization !== "Bearer " + options.blobToken) {
        res.writeHead(403).end();
        return;
      }
      const pathname = new URL(req.url, "http://localhost").searchParams.get("pathname");
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      files.set(pathname, Buffer.concat(chunks));
      const url = "https://fixture.public.blob.vercel-storage.com/" + pathname;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          url,
          pathname,
          contentType: "image/webp",
          downloadUrl: url,
          contentDisposition: "inline",
          etag: "fixture",
        }),
      );
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const previous = process.env.VERCEL_BLOB_API_URL;
    process.env.VERCEL_BLOB_API_URL = "http://127.0.0.1:" + server.address().port;
    t.after(async () => {
      if (previous === undefined) delete process.env.VERCEL_BLOB_API_URL;
      else process.env.VERCEL_BLOB_API_URL = previous;
      await new Promise((resolve) => server.close(resolve));
    });
    await assert.rejects(
      editor.uploadImage(post(second, Buffer.alloc(3 * 1024 * 1024 + 1))),
      /3 MiB/,
    );
    await assert.rejects(editor.uploadImage(post(second, "invalid image")));
    assert.equal(files.size, 0);
    async function upload(color) {
      const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: color } })
        .png()
        .toBuffer();
      const result = await editor.uploadImage(post(second, png));
      assert.equal(result.width, 4);
      const stored = await store.readMedia(result.id);
      const file = files.get("cms/media/" + result.id + ".webp");
      assert.equal(stored.bytes, file.length);
      assert.equal((await sharp(file).metadata()).format, "webp");
      return result.id;
    }
    const original = await upload("red"),
      replacement = await upload("blue");
    await assert.rejects(editor.createEntry(post(second), "pages", "home"), { status: 403 });
    scope.entryId = await store.createEntry("pages", "home");
    const path = "/home-" + scope.entryId;
    const draft = (id, alt) => ({ path, content: { cover: { id, alt } } });
    await assert.rejects(
      editor.saveDraft(post(second), scope, 0, draft(original, "Cover")),
      /Invalid path change/,
    );
    await store.saveDraft(scope, 0, draft(randomUUID(), "Okładka"));
    await assert.rejects(
      editor.saveDraft(post(second), scope, 1, { ...draft(original, "Cover"), path: "/changed" }),
      /Invalid path change/,
    );
    await assert.rejects(editor.publish(post(second), scope, 1), /incomplete image/);
    await editor.saveDraft(post(second), scope, 1, draft(original, ""));
    await assert.rejects(editor.publish(post(second), scope, 2), /alt text/);
    await editor.saveDraft(post(second), scope, 2, draft(original, "Okładka"));
    await editor.saveDraft(post(second), { ...scope, locale: null }, 0, {
      content: { price: 70 },
      path: null,
    });
    assert.deepEqual((await editor.readPreview(get(second), scope)).content, {
      price: 70,
      cover: { id: original, alt: "Okładka" },
    });
    assert.equal(await store.readPublished(scope), null);
    await editor.publish(post(second), scope, 3);
    const en = { ...scope, locale: "en" };
    await store.saveDraft(en, 0, draft(original, "Cover"));
    await editor.publish(post(second), en, 1);
    await store.saveDraft(scope, 4, { ...draft(replacement, "Nowa okładka"), path: path + "-new" });
    await editor.publish(post(second), scope, 5);
    await editor.restoreDraft(post(second), scope, 6, 4);
    assert.equal((await editor.readDraft(get(second), scope)).path, path + "-new");
    assert.equal((await editor.readDraft(get(second), scope)).content.cover.id, original);
    assert.equal((await store.readPublished(scope)).content.cover.id, replacement);
    await editor.publish(post(second), scope, 7);
    assert.equal((await store.readPublished(scope)).content.cover.alt, "Okładka");
    assert.equal((await store.readPublished(en)).content.cover.alt, "Cover");
    assert.ok(files.has("cms/media/" + original + ".webp"));
    const third = await signIn(editor, password);
    const nextPassword = randomUUID();
    const rotated = openEditor(site, {
      ...options,
      passwordHash: await hashEditorPassword(nextPassword),
    });
    t.after(() => rotated.close());
    for (const cookie of [second, third])
      await assert.rejects(rotated.readDraft(get(cookie), scope), { status: 401 });
    assert.equal((await login(rotated, password)).status, 401);
    assert.ok(await signIn(rotated, nextPassword));
    const previousVercel = process.env.VERCEL;
    process.env.VERCEL = "1";
    try {
      const headers = { "x-vercel-forwarded-for": "192.0.2.1" };
      for (let index = 0; index < 10; index++)
        assert.equal((await login(editor, "wrong", headers)).status, 401);
      assert.equal((await login(rotated, nextPassword, headers)).status, 429);
      await admin.query(
        "UPDATE " + testSchema + ".cms_login_limits SET attempts=60 WHERE key='site'",
      );
      assert.equal(
        (await login(rotated, nextPassword, { "x-vercel-forwarded-for": "192.0.2.2" })).status,
        429,
      );
      await admin.query("UPDATE " + testSchema + ".cms_login_limits SET expires_at=now()");
      assert.equal((await login(rotated, nextPassword, headers)).status, 200);
    } finally {
      if (previousVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = previousVercel;
    }
  },
);
