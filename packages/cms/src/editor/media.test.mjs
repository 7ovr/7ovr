import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { connect } from "@7ovr/core/postgres";
import { migrate, openStore } from "@7ovr/cms/postgres";
import {
  cleanMedia,
  deleteImage,
  mediaStorage,
  serveMedia,
  uploadImage,
} from "../../dist/editor/media.js";

test("local storage persists immutable media across editor instances", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "cms-media-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const options = { origin: "http://localhost:3000", localMediaDirectory: directory };
  assert.throws(
    () => mediaStorage({ ...options, localMediaDirectory: "./public/drafts" }),
    /outside public/,
  );
  const id = randomUUID();
  const bytes = Buffer.from("WebP bytes");
  assert.equal(await mediaStorage(options).put(id, bytes), "/api/cms/media/" + id);
  const store = mediaStorage(options);
  const response = await store.get(id);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal((await store.get("../secret")).status, 404);
  assert.equal((await store.get(randomUUID())).status, 404);
  assert.throws(() => mediaStorage({ ...options, origin: "https://example.org" }), /loopback/);
});

test("a validated browser copy skips storage and still checks publication on every request", async () => {
  const id = randomUUID();
  const options = { origin: "http://localhost", localMediaDirectory: join(tmpdir(), randomUUID()) };
  let checks = 0;
  const store = {
    async isPublishedImage(key, width) {
      assert.equal(key, id);
      assert.equal(width, 480);
      return ++checks === 1;
    },
  };
  const request = new Request(options.origin + "/api/cms/media/" + id + "?w=480", {
    headers: { "If-None-Match": '"' + id + '-480.webp"' },
  });
  assert.equal((await serveMedia(store, options, id, request)).status, 304);
  assert.equal((await serveMedia(store, options, id, request)).status, 404);
  assert.equal(checks, 2);
});

test("incomplete variant uploads stay hidden with the intended widths for cleanup", async () => {
  const png = await sharp({ create: { width: 961, height: 480, channels: 3, background: "blue" } })
    .png()
    .toBuffer();
  const writes = [];
  const sql = [];
  await assert.rejects(
    uploadImage(
      {
        async query(statement, values) {
          sql.push(statement);
          assert.deepEqual(values.at(-1), [480, 960]);
        },
      },
      {
        prefix: "cms/local/",
        async put(id, bytes, width) {
          writes.push(width);
          if (width === 960) throw new Error("failed variant");
          return "/api/cms/media/" + id;
        },
      },
      new Request("https://example.test/upload", { method: "POST", body: png }),
    ),
    /failed variant/,
  );
  assert.deepEqual(writes, [undefined, 480, 960]);
  assert.equal(sql.length, 1);
  assert.match(sql[0], /INSERT INTO cms_media/);
});

test("uncertain writes keep a pending cleanup record and re-encoding strips metadata", async () => {
  const png = await sharp({ create: { width: 4, height: 3, channels: 3, background: "red" } })
    .withMetadata()
    .png()
    .toBuffer();
  assert.ok((await sharp(png).metadata()).exif);
  const calls = [];
  const pool = {
    async query(sql, values) {
      calls.push([sql, values[0]]);
    },
  };
  const storage = {
    prefix: "cms/local/",
    async put(id, bytes) {
      assert.equal(id, calls[0][1]);
      assert.equal((await sharp(bytes).metadata()).exif, undefined);
      throw new Error("storage unavailable");
    },
  };
  await assert.rejects(
    uploadImage(
      pool,
      storage,
      new Request("https://example.test/upload", { method: "POST", body: png }),
    ),
    /storage unavailable/,
  );
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /INSERT INTO cms_media/);
});

const database = process.env.CMS_TEST_DATABASE_URL;
const policy = { olderThanDays: 10, limit: 2 };
const preview = { ...policy, includeCandidates: true };
const selected = (...reviewedIds) => ({ ...policy, apply: true, reviewedIds });

test("invalid cleanup selections fail before looking up or deleting files", async () => {
  const id = randomUUID();
  for (const input of [
    { ...preview, apply: true },
    { ...policy, reviewedIds: [id] },
    { ...policy, apply: true, ids: [id] },
    { ...policy, apply: true, reviewedIds: undefined },
    { ...policy, apply: true, reviewedIds: null },
    { ...policy, apply: true, reviewedIds: id },
    selected(id, id),
    selected(id, randomUUID(), randomUUID()),
    selected(id, "not-an-id"),
    selected(id, null),
    selected(id, [id]),
    { ...preview, limit: 101 },
    { ...preview, olderThanDays: 0 },
  ])
    await assert.rejects(cleanMedia({}, {}, input), RangeError);
});

async function setup(t) {
  const schema = "cleanup_" + randomUUID().replaceAll("-", "");
  const owner = connect(database);
  const url = new URL(database);
  url.searchParams.set("options", "-c search_path=" + schema);
  const pool = connect(url.href);
  const directory = await mkdtemp(join(tmpdir(), "cms-cleanup-"));
  const storage = mediaStorage({ origin: "http://localhost", localMediaDirectory: directory });
  t.after(async () => {
    await pool.end();
    try {
      await owner.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    } finally {
      await owner.end();
      await rm(directory, { force: true, recursive: true });
    }
  });
  await owner.query("CREATE SCHEMA " + schema);
  await migrate(pool);
  const store = openStore(
    {
      locales: ["en"],
      defaultLocale: "en",
      posts: { article: { cover: { type: "image", localized: true } } },
    },
    pool,
  );
  const scope = { entryId: await store.createEntry("posts", "article"), locale: "en" };
  async function add(age) {
    const id = randomUUID();
    const bytes = Buffer.from("webp");
    const path = await storage.put(id, bytes);
    for (const width of [480, 960]) await storage.put(id, bytes, width);
    await pool.query(
      `INSERT INTO cms_media(id,pathname,url,width,height,bytes,variant_widths,created_at)
      VALUES($1,$2,$3,1200,600,$4,'{480,960}',now()-$5::int*interval '24 hours')`,
      [id, storage.prefix + id + ".webp", path, bytes.length, age],
    );
    return id;
  }
  const save = (id) =>
    store.saveDraft(scope, 0, { path: "/test", content: { cover: { id, alt: "Cover" } } });
  const cleanup = (input) => cleanMedia(pool, storage, input);
  return { pool, storage, store, add, save, cleanup };
}

test(
  "reviewed cleanup skips reused and missing candidates without filling the batch",
  { skip: !database },
  async (t) => {
    const { storage, add, save, cleanup } = await setup(t);
    const reused = await add(30),
      approved = await add(20),
      untouched = await add(15);
    const review = await cleanup(preview);
    assert.deepEqual(
      review.candidates.map((c) => c.id),
      [reused, approved],
    );
    assert.equal(review.deleted, 0);
    assert.deepEqual(await cleanup(selected()), {
      matched: 0,
      deleted: 0,
      deletedIds: [],
      skippedIds: [],
    });
    await save(reused);
    const newerCandidate = await add(40);
    assert.deepEqual(await cleanup(selected(reused, approved)), {
      matched: 1,
      deleted: 1,
      deletedIds: [approved],
      skippedIds: [reused],
    });
    assert.deepEqual(await cleanup(selected(approved)), {
      matched: 0,
      deleted: 0,
      deletedIds: [],
      skippedIds: [approved],
    });
    for (const width of [undefined, 480, 960]) {
      assert.equal((await storage.get(approved, width)).status, 404);
      for (const id of [reused, untouched, newerCandidate])
        assert.equal((await storage.get(id, width)).status, 200);
    }
  },
);

test(
  "a draft save holding a shared media lock wins over cleanup",
  { skip: !database },
  async (t) => {
    const { pool, add, save, cleanup, store } = await setup(t);
    const id = await add(30);
    const locked = Promise.withResolvers();
    const resume = Promise.withResolvers();
    pool.once("acquire", (client) => {
      const run = client.query.bind(client);
      client.query = async (...args) => {
        const result = await run(...args);
        if (String(args[0]).includes("FOR SHARE")) {
          client.query = run;
          locked.resolve();
          await resume.promise;
        }
        return result;
      };
    });
    const saving = save(id);
    await Promise.race([locked.promise, saving.then(() => assert.fail("Expected a shared lock"))]);
    try {
      assert.deepEqual(await cleanup(selected(id)), {
        matched: 1,
        deleted: 0,
        deletedIds: [],
        skippedIds: [id],
      });
    } finally {
      resume.resolve();
      await saving;
    }
    assert.ok(await store.readMedia(id));
    assert.deepEqual((await cleanup(preview)).candidates, []);
  },
);

test(
  "each claim rechecks references, age, URL and transfers after the initial scan",
  { skip: !database },
  async (t) => {
    const { pool, storage, add, save, cleanup } = await setup(t);
    const first = await add(40),
      reused = await add(35),
      young = await add(30),
      moved = await add(29),
      transfer = await add(27);
    const reviewedIds = [first, reused, young, moved, transfer];
    const result = await cleanMedia(
      pool,
      {
        ...storage,
        async remove(id, widths) {
          assert.equal(id, first);
          await assert.rejects(save(first), /Unknown or incomplete image upload/);
          await save(reused);
          await pool.query("UPDATE cms_media SET created_at=now() WHERE id=$1", [young]);
          await pool.query("UPDATE cms_media SET url='https://example.test/legacy' WHERE id=$1", [
            moved,
          ]);
          await pool.query(
            "INSERT INTO cms_media_transfers(id,digest,source_host,source_etag) VALUES ($1,'digest','example.test','etag')",
            [transfer],
          );
          await storage.remove(id, widths);
        },
      },
      { olderThanDays: 10, apply: true, reviewedIds },
    );
    assert.deepEqual(result, {
      matched: 5,
      deleted: 1,
      deletedIds: [first],
      skippedIds: reviewedIds.slice(1),
    });
    assert.equal((await cleanup(preview)).matched, 0);
    for (const id of reviewedIds.slice(1)) assert.equal((await storage.get(id)).status, 200);
  },
);

test(
  "an interrupted variant deletion stays hidden and retries only the selected ID",
  { skip: !database },
  async (t) => {
    const { storage, store, pool, add, cleanup } = await setup(t);
    const id = await add(22);
    await assert.rejects(
      cleanMedia(
        pool,
        {
          ...storage,
          async remove(key, widths) {
            await storage.remove(key, [widths[0]]);
            throw new Error("variant deletion failed");
          },
        },
        selected(id),
      ),
      /variant deletion failed/,
    );
    assert.equal(await store.readMedia(id), null);
    assert.equal((await storage.get(id)).status, 404);
    assert.equal((await storage.get(id, 480)).status, 404);
    assert.equal((await storage.get(id, 960)).status, 200);
    const retry = await cleanup(preview);
    assert.deepEqual(retry.candidates, [
      {
        id,
        filename: null,
        width: 1200,
        height: 600,
        bytes: 4,
        variantWidths: [480, 960],
        ageDays: 22,
        hidden: true,
      },
    ]);
    const keep = await add(33);
    assert.deepEqual(await cleanup(selected(id)), {
      matched: 1,
      deleted: 1,
      deletedIds: [id],
      skippedIds: [],
    });
    assert.equal((await storage.get(id, 960)).status, 404);
    assert.ok(await store.readMedia(keep));
    assert.deepEqual(
      (await cleanup(preview)).candidates.map((c) => c.id),
      [keep],
    );
  },
);

test(
  "an editor can delete a fresh unused image but not one that is still referenced",
  { skip: !database },
  async (t) => {
    const { pool, storage, store, add } = await setup(t);
    const remove = (id) => deleteImage(pool, storage, id);
    const fresh = await add(0),
      first = await add(0),
      second = await add(0);
    await remove(fresh.toUpperCase());
    assert.equal(await store.readMedia(fresh), null);
    for (const width of [undefined, 480, 960])
      assert.equal((await storage.get(fresh, width)).status, 404);
    await remove(fresh);

    const entryId = await store.createEntry("posts", "article");
    const scope = { entryId, locale: "en" };
    const save = (revision, id) =>
      store.saveDraft(scope, revision, { path: "/x", content: { cover: { id, alt: "Cover" } } });
    let revision = await save(0, first);
    await assert.rejects(remove(first), /A draft, live content or Trash/);
    revision = await store.publish(scope, revision);
    revision = await save(revision, second);
    await assert.rejects(remove(first), /A draft, live content or Trash/);
    await store.publish(scope, revision);
    await assert.rejects(remove(first), /An earlier version in History/);
    await store.trashPost(entryId);
    await assert.rejects(remove(second), /A draft, live content or Trash/);

    const moved = await add(0);
    await pool.query(
      "INSERT INTO cms_media_transfers(id,digest,source_host,source_etag) VALUES ($1,'digest','example.test','etag')",
      [moved],
    );
    await assert.rejects(remove(moved), /older storage/);
    for (const id of [first, second, moved]) {
      assert.ok(await store.readMedia(id));
      assert.equal((await storage.get(id, 960)).status, 200);
    }
  },
);

test(
  "a delete that fails in storage hides the image and can be repeated",
  { skip: !database },
  async (t) => {
    const { pool, storage, store, add } = await setup(t);
    const id = await add(0);
    const failing = {
      ...storage,
      async remove() {
        throw new Error("storage unavailable");
      },
    };
    await assert.rejects(deleteImage(pool, failing, id), /storage unavailable/);
    assert.equal(await store.readMedia(id), null);
    await deleteImage(pool, storage, id);
    assert.equal((await storage.get(id)).status, 404);
    const { rowCount } = await pool.query("SELECT 1 FROM cms_media WHERE id=$1", [id]);
    assert.equal(rowCount, 0);
  },
);

test("a delete that meets a locked image can be retried", { skip: !database }, async (t) => {
  const { pool, storage, add } = await setup(t);
  const id = await add(0);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM cms_media WHERE id=$1 FOR SHARE", [id]);
    await assert.rejects(deleteImage(pool, storage, id), { busy: true });
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  await deleteImage(pool, storage, id);
});

test("unreadable and oversized images are refused with a reason and never stored", async () => {
  const pool = { query: () => assert.fail("stored a refused image") };
  const send = (body) =>
    uploadImage(
      pool,
      { prefix: "cms/private/", put: () => assert.fail("stored a refused image") },
      new Request("https://example.test/upload", { method: "POST", body }),
    );
  const solid = (width, height) =>
    sharp({ create: { width, height, channels: 3, background: "red" } });
  await assert.rejects(send("%PDF-1.7"), /^Error: Invalid image file/);
  const jpeg = await solid(400, 400).jpeg().toBuffer();
  await assert.rejects(send(jpeg.subarray(0, 700)), /^Error: Invalid image file/);
  await assert.rejects(send(await solid(5000, 4000).jpeg().toBuffer()), /exceeds 16 megapixels/);
  await assert.rejects(send(await solid(4, 4).gif().toBuffer()), /Expected a still/);
});
