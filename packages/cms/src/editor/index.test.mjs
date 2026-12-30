import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
      const url = "https://fixture.private.blob.vercel-storage.com/" + pathname;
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
    async function upload(color, width = 4) {
      const png = await sharp({ create: { width, height: 300, channels: 3, background: color } })
        .png()
        .toBuffer();
      const result = await editor.uploadImage(post(second, png));
      assert.equal(result.url, "/api/cms/media/" + result.id);
      assert.equal(result.width, width);
      const stored = await store.readMedia(result.id);
      const file = files.get("cms/private/" + result.id + ".webp");
      assert.equal(stored.bytes, file.length);
      assert.equal((await sharp(file).metadata()).format, "webp");
      return result.id;
    }
    const original = await upload("red"),
      replacement = await upload("blue", 640);
    assert.equal(files.size, 3);
    const thumbnail = files.get("cms/private/" + replacement + "-480.webp");
    assert.ok(thumbnail);
    const resized = await sharp(thumbnail).metadata();
    assert.equal(resized.width, 480);
    assert.equal(resized.height, 225);
    assert.equal(resized.format, "webp");
    await assert.rejects(editor.createEntry(post(second), "pages", "home"), { status: 403 });
    scope.entryId = await store.createEntry("pages", "home");
    const path = "/home-" + scope.entryId;
    const draft = (id, alt) => ({ path, content: { cover: { id, alt } } });
    await assert.rejects(
      editor.saveDraft(post(second), scope, 0, draft(original, "Cover")),
      /Invalid path change/,
    );
    await assert.rejects(
      store.saveDraft(scope, 0, draft(randomUUID(), "Okładka")),
      /incomplete image/,
    );
    await store.saveDraft(scope, 0, { path, content: {} });
    await assert.rejects(
      editor.saveDraft(post(second), scope, 1, { ...draft(original, "Cover"), path: "/changed" }),
      /Invalid path change/,
    );
    await assert.rejects(editor.publish(post(second), scope, 1), /Missing/);
    await editor.saveDraft(post(second), scope, 1, draft(original, ""));
    await assert.rejects(editor.publish(post(second), scope, 2), /alt text/);
    await editor.saveDraft(post(second), scope, 2, draft(original, "Okładka"));
    await editor.saveDraft(post(second), { ...scope, locale: null }, 0, {
      content: { price: 70 },
      path: null,
    });
    for (const view of ["preview", "publication"]) {
      const url = "/api/cms/edit?view=" + view + "&entryId=" + scope.entryId + "&locale=pl";
      assert.equal((await editor.adminHandler(request(url))).status, 401);
      const response = await editor.adminHandler(request(url, { cookie: second }));
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control"), /no-store/);
      const body = await response.json();
      if (view === "preview")
        assert.deepEqual(body.content, { cover: { id: original, alt: "Okładka" } });
      else assert.deepEqual(body, { translation: null, shared: null, locales: [], targets: [] });
    }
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
    const saveViaApi = async (revision, includePublication) => {
      const result = await editor.adminHandler(
        post(
          second,
          JSON.stringify({
            operation: "save",
            scope,
            revision,
            includePublication,
            snapshot: { ...draft(original, "Okładka"), path: path + "-new" },
          }),
        ),
      );
      assert.equal(result.status, 200);
      return result.json();
    };
    assert.deepEqual(await saveViaApi(8, true), {
      revision: 9,
      liveRevision: 8,
      publicPath: path + "-new",
    });
    await store.unpublish(scope, 9);
    assert.deepEqual(await saveViaApi(10, true), {
      revision: 11,
      liveRevision: null,
      publicPath: null,
    });
    assert.equal(await saveViaApi(11), 12);
    assert.ok(files.has("cms/private/" + original + ".webp"));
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

test(
  "draft images require a session, live images follow publication, and cleanup protects history and trash",
  { skip: !databaseUrl },
  async (t) => {
    const schema = "media_test_" + randomBytes(8).toString("hex");
    const owner = connect(databaseUrl);
    const url = new URL(databaseUrl);
    url.searchParams.set("options", "-c search_path=" + schema);
    const pool = connect(url.href);
    const directory = await mkdtemp(join(tmpdir(), "cms-private-"));
    t.after(async () => {
      await pool.end();
      await owner.query("DROP SCHEMA " + schema + " CASCADE");
      await owner.end();
      await rm(directory, { force: true, recursive: true });
    });
    await owner.query("CREATE SCHEMA " + schema);
    await migrate(pool);
    const origin = "http://localhost:3000";
    const config = {
      locales: ["en"],
      defaultLocale: "en",
      posts: {
        article: {
          sharedPhoto: { type: "image" },
          cover: { type: "image", localized: true },
          body: { type: "text", localized: true },
        },
      },
    };
    const password = randomUUID();
    const passwordHash = await hashEditorPassword(password);
    const editor = openEditor(config, {
      origin,
      pool,
      secret: randomBytes(32).toString("hex"),
      passwordHash,
      localMediaDirectory: directory,
    });
    const store = openStore(config, pool);
    const login = await editor.authHandler(
      new Request(origin + "/api/cms/auth/password", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ password }),
      }),
    );
    const cookie = login.headers
      .getSetCookie()
      .map((x) => x.split(";")[0])
      .join("; ");
    const png = await sharp({
      create: { width: 1200, height: 600, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    const upload = async () =>
      (
        await editor.uploadImage(
          new Request(origin + "/upload?filename=photo.png", {
            method: "POST",
            headers: { origin, cookie },
            body: png,
          }),
        )
      ).id;
    const id = await upload(),
      other = await upload(),
      spare = await upload();
    const fetchImage = (image, session = "", query = "", etag = "") =>
      editor.readMedia(
        new Request(origin + "/api/cms/media/" + image + query, {
          headers: { cookie: session, "if-none-match": etag },
        }),
        image,
      );
    assert.equal((await fetchImage(id)).status, 404);
    assert.equal((await editor.readLocalMedia(id)).status, 404);
    assert.equal(
      (
        await editor.adminHandler(
          new Request(origin + "/api/cms/edit?view=images&search=test", { headers: { cookie } }),
        )
      ).status,
      400,
    );
    const privateImage = await fetchImage(id, cookie);
    assert.equal(privateImage.status, 200);
    assert.match(privateImage.headers.get("cache-control"), /no-store/);
    const draft = await fetchImage(id, cookie, "?w=480", "*");
    assert.equal(draft.status, 200);
    assert.equal(draft.headers.get("etag"), null);
    assert.match(draft.headers.get("cache-control"), /no-store/);
    assert.equal((await fetchImage(id, "", "?w=480", "*")).status, 404);
    const [image] = await store.readMediaByIds([id]);
    assert.equal(
      image.srcSet,
      `${image.url}?w=480 480w, ${image.url}?w=960 960w, ${image.url} 1200w`,
    );
    for (const query of ["?w=1600", "?w=123", "?w=", "?w=480&w=960", "?w=../bad"])
      assert.equal((await fetchImage(id, cookie, query)).status, 404);
    const search = await editor.adminHandler(
      new Request(origin + "/api/cms/edit", {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ operation: "searchImages", query: "photo", offset: 0 }),
      }),
    );
    assert.equal((await search.json()).items.length, 3);
    const unwanted = await upload();
    const deleteImage = (headers) =>
      editor.adminHandler(
        new Request(origin + "/api/cms/edit", {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify({ operation: "deleteImage", id: unwanted }),
        }),
      );
    assert.equal((await deleteImage({ origin })).status, 401);
    assert.equal((await deleteImage({ cookie, origin: "https://other.example" })).status, 403);
    assert.equal((await fetchImage(unwanted, cookie)).status, 200);
    assert.equal((await deleteImage({ cookie, origin })).status, 200);
    assert.equal((await fetchImage(unwanted, cookie)).status, 404);
    const scope = { entryId: await store.createEntry("posts", "article"), locale: "en" };
    const save = (revision, cover) =>
      store.saveDraft(scope, revision, {
        path: "/test",
        content: { cover: { id: cover, alt: "Cover" }, body: other },
      });
    await save(0, id);
    await store.publish(scope, 1);
    const duplicates = await store.listMedia(0, "photo", "duplicates");
    assert.equal(duplicates.length, 3);
    assert.ok(duplicates.every((item) => item.duplicate && item.bytes > 0));
    assert.deepEqual(await store.listMedia(0, "", "portrait"), []);
    assert.equal((await store.listMedia(0, "", "landscape")).length, 3);
    assert.deepEqual((await store.mediaUsage(id)).items.map((item) => item.status).sort(), [
      "draft",
      "live",
    ]);
    assert.deepEqual((await store.mediaUsage(other)).items, []);
    const refused = await editor.adminHandler(
      new Request(origin + "/api/cms/edit", {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ operation: "deleteImage", id }),
      }),
    );
    assert.equal(refused.status, 409);
    assert.match((await refused.json()).error, /still uses this image/);
    await store.saveDraft({ ...scope, locale: null }, 0, {
      content: { sharedPhoto: { id, alt: "Shared" } },
      path: null,
    });
    const sharedUse = (await store.mediaUsage(id)).items.find((item) => item.scope === "");
    assert.equal(sharedUse.title, "/test");
    await store.saveDraft({ ...scope, locale: null }, 1, { content: {}, path: null });
    const original = await fetchImage(id);
    assert.equal(original.status, 200);
    const tag = original.headers.get("etag");
    assert.ok(tag);
    assert.equal(original.headers.get("cache-control"), "private, no-cache, must-revalidate");
    const small = await fetchImage(id, "", "?w=480", tag);
    assert.equal(small.status, 200);
    const variantTag = small.headers.get("etag");
    assert.ok(variantTag && variantTag !== tag);
    const metadata = await sharp(Buffer.from(await small.arrayBuffer())).metadata();
    assert.equal(metadata.width, 480);
    assert.equal(metadata.height, 240);
    const cached = await fetchImage(id, "", "?w=480", `"old", W/${variantTag}`);
    assert.equal(cached.status, 304);
    assert.equal(cached.body, null);
    assert.equal(cached.headers.get("etag"), variantTag);
    assert.equal((await fetchImage(id, "", "", tag)).status, 304);
    const oldEnv = { ...process.env };
    try {
      process.env.CMS_LOCAL_MEDIA_DIRECTORY = directory;
      process.env.SITE_URL = origin;
      for (const key of [
        "CMS_PRIVATE_BLOB_TOKEN",
        "BLOB_READ_WRITE_TOKEN",
        "CMS_ORIGIN",
        "CMS_ADMIN_PASSWORD_HASH",
        "BETTER_AUTH_SECRET",
      ])
        delete process.env[key];
      const reader = createCms(config, { pool });
      assert.equal((await reader.readMedia(new Request(origin + "/media"), id)).status, 200);
      assert.equal((await reader.readMedia(new Request(origin + "/media"), other)).status, 404);
      process.env.CMS_ADMIN_PASSWORD_HASH = passwordHash;
      process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("hex");
      await pool.query("UPDATE cms_media SET created_at=now()-interval '2 days'");
      const available = await reader.cleanMedia({ olderThanDays: 1, includeCandidates: true });
      assert.deepEqual(
        available.candidates.map((item) => item.id),
        [spare],
      );
      assert.deepEqual(
        await reader.cleanMedia({ olderThanDays: 1, apply: true, reviewedIds: [id, other] }),
        {
          matched: 0,
          deleted: 0,
          deletedIds: [],
          skippedIds: [id, other],
        },
      );
      const publicAttempt = await editor.adminHandler(
        new Request(origin + "/api/cms/edit", {
          method: "POST",
          headers: { origin, cookie, "content-type": "application/json" },
          body: JSON.stringify({
            operation: "cleanMedia",
            olderThanDays: 1,
            apply: true,
            reviewedIds: [spare],
          }),
        }),
      );
      assert.equal(publicAttempt.status, 400);
    } finally {
      for (const key of [
        "CMS_LOCAL_MEDIA_DIRECTORY",
        "SITE_URL",
        "CMS_PRIVATE_BLOB_TOKEN",
        "BLOB_READ_WRITE_TOKEN",
        "CMS_ORIGIN",
        "CMS_ADMIN_PASSWORD_HASH",
        "BETTER_AUTH_SECRET",
      ]) {
        if (oldEnv[key] === undefined) delete process.env[key];
        else process.env[key] = oldEnv[key];
      }
    }
    assert.equal((await fetchImage(other)).status, 404);
    await save(2, other);
    assert.equal((await fetchImage(id)).status, 200);
    assert.equal((await fetchImage(other)).status, 404);
    await store.publish(scope, 3);
    assert.equal((await fetchImage(id)).status, 404);
    const revoked = await fetchImage(id, "", "?w=480", variantTag);
    assert.equal(revoked.status, 404);
    assert.match(revoked.headers.get("cache-control"), /no-store/);
    const editorCopy = await fetchImage(id, cookie, "?w=480", variantTag);
    assert.equal(editorCopy.status, 200);
    assert.match(editorCopy.headers.get("cache-control"), /no-store/);
    assert.equal((await fetchImage(other)).status, 200);
    await store.trashPost(scope.entryId);
    assert.equal((await fetchImage(other)).status, 404);
    const legacy = randomUUID();
    const legacyUrl =
      "https://fixture.public.blob.vercel-storage.com/cms/media/" + legacy + ".webp";
    await pool.query(
      "INSERT INTO cms_media(id,pathname,url,width,height,bytes) VALUES ($1,$2,$3,20,10,200)",
      [legacy, "cms/media/" + legacy + ".webp", legacyUrl],
    );
    const policy = { olderThanDays: 10 };
    assert.equal((await editor.cleanMedia(policy)).matched, 0);
    await pool.query("UPDATE cms_media SET created_at=now()-interval '20 days'");
    assert.deepEqual(await editor.cleanMedia(policy), { matched: 1, deleted: 0 });
    const preview = await editor.cleanMedia({ ...policy, includeCandidates: true });
    assert.deepEqual(preview.candidates, [
      {
        id: spare,
        filename: "photo.png",
        ageDays: 20,
        width: 1200,
        height: 600,
        bytes: (await store.readMedia(spare)).bytes,
        variantWidths: [480, 960],
        hidden: false,
      },
    ]);
    assert.deepEqual(
      await editor.cleanMedia({ ...policy, apply: true, reviewedIds: [id, other, legacy] }),
      {
        matched: 0,
        deleted: 0,
        deletedIds: [],
        skippedIds: [id, other, legacy],
      },
    );
    assert.equal((await fetchImage(spare, cookie)).status, 200);
    assert.deepEqual(await editor.cleanMedia({ ...policy, apply: true }), {
      matched: 1,
      deleted: 1,
    });
    assert.equal((await fetchImage(spare, cookie)).status, 404);
    for (const suffix of ["", "-480", "-960"])
      await assert.rejects(access(join(directory, spare + suffix + ".webp")), { code: "ENOENT" });
    assert.equal(await store.readMedia(legacy), null);
    assert.deepEqual(await store.readMediaByIds([legacy]), []);
    assert.equal(
      (await pool.query("SELECT url FROM cms_media WHERE id=$1", [legacy])).rows[0].url,
      legacyUrl,
    );
    assert.equal((await fetchImage(legacy, cookie)).status, 404);
    assert.equal((await fetchImage(id, cookie)).status, 200);
    assert.equal((await fetchImage(other, cookie)).status, 200);
  },
);
