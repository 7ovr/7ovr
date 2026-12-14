import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { mediaStorage, serveMedia, uploadImage } from "../../dist/editor/media.js";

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
