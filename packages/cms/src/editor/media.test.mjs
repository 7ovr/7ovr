import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { mediaStorage } from "../../dist/editor/media.js";

test("local storage persists immutable media across editor instances", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "cms-media-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const options = { origin: "http://localhost:3000", localMediaDirectory: directory };
  const id = randomUUID();
  const bytes = Buffer.from("WebP bytes");
  assert.equal(await mediaStorage(options).put(id, bytes), "/api/cms/media/" + id);
  const store = mediaStorage(options);
  const response = await store.get(id);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /immutable/);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal((await store.get("../secret")).status, 404);
  assert.equal((await store.get(randomUUID())).status, 404);
  assert.throws(() => mediaStorage({ ...options, origin: "https://example.org" }), /loopback/);
});
