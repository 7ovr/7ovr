import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { connect } from "@7ovr/core/postgres";
import { migrate } from "@7ovr/cms/postgres";
import { transferMedia, blobTransfer } from "../../dist/editor/migrate-media.js";

const database = process.env.CMS_TEST_DATABASE_URL;
test("migration rejects missing or reused Blob credentials", () => {
  assert.throws(() => blobTransfer("", "private"));
  assert.throws(() => blobTransfer("same", "same"));
});

test(
  "transfer verifies copies, resumes lost writes and retires only unchanged originals",
  { skip: !database },
  async (t) => {
    const schema = "transfer_" + randomUUID().replaceAll("-", "");
    const owner = connect(database);
    const url = new URL(database);
    url.searchParams.set("options", "-c search_path=" + schema);
    const pool = connect(url.href);
    t.after(async () => {
      await pool.end();
      await owner.query("DROP SCHEMA " + schema + " CASCADE");
      await owner.end();
    });
    await owner.query("CREATE SCHEMA " + schema);
    await migrate(pool);
    const id = randomUUID();
    const path = "cms/media/" + id + ".webp";
    const host = "fixture.public.blob.vercel-storage.com";
    const original = "https://FiXtUrE.public.blob.vercel-storage.com/" + path;
    const legacy = async () =>
      (await pool.query("SELECT url FROM cms_media WHERE id=$1", [id])).rows[0].url;
    const options = { retire: false, limit: 10 };
    await pool.query(
      "INSERT INTO cms_media(id,pathname,url,width,height,bytes) VALUES($1,$2,$3,10,20,4)",
      [id, path, "https://external.example/" + path],
    );
    await assert.rejects(transferMedia(pool, options), /Unrecognized/);
    await pool.query("UPDATE cms_media SET url=$2 WHERE id=$1", [id, original]);
    assert.deepEqual(await transferMedia(pool, options), { matched: 1, completed: 0 });
    let copy = null,
      writes = 0,
      retired = 0;
    const storage = {
      async source() {
        return { url: "https://" + host + "/" + path, data: Buffer.from("data"), etag: '"v1"' };
      },
      async destination() {
        return copy;
      },
      async write(key, data) {
        assert.equal(key, id);
        writes++;
        copy = { data };
        throw new Error("lost reply");
      },
      async retire(key, source, etag) {
        assert.equal(key, id);
        assert.equal(source, host);
        assert.equal(etag, '"v1"');
        retired++;
      },
    };
    for (const url of [
      "https://other.public.blob.vercel-storage.com/" + path,
      "https://" + host + ":443/" + path,
      "https://" + host + "/" + path.toUpperCase(),
      "https://" + host + "/" + path + "?download=1",
      "https://user@" + host + "/" + path,
      "https://" + host + "/other/../" + path,
    ]) {
      const changed = {
        ...storage,
        async source() {
          return { ...(await storage.source()), url };
        },
      };
      await assert.rejects(
        transferMedia(pool, { ...options, storage: changed }),
        /Unrecognized|Source verification failed/,
      );
    }
    assert.equal(writes, 0);
    await assert.rejects(transferMedia(pool, { ...options, storage }), /lost reply/);
    assert.equal(await legacy(), original);
    copy = { data: Buffer.from("oops") };
    await assert.rejects(transferMedia(pool, { ...options, storage }), /verification failed/);
    assert.equal(await legacy(), original);
    copy = { data: Buffer.from("data") };
    assert.equal((await transferMedia(pool, { ...options, storage })).completed, 1);
    assert.equal(writes, 1);
    assert.equal(await legacy(), "/api/cms/media/" + id);
    assert.equal((await transferMedia(pool, { ...options, storage })).matched, 0);
    assert.equal(retired, 0);
    const retire = { ...options, retire: true };
    assert.deepEqual(await transferMedia(pool, retire), { matched: 1, completed: 0 });
    copy = null;
    await assert.rejects(transferMedia(pool, { ...retire, storage }), /verification failed/);
    assert.equal(retired, 0);
    copy = { data: Buffer.from("data") };
    await transferMedia(pool, { ...retire, storage });
    assert.equal(retired, 1);
    assert.equal((await transferMedia(pool, retire)).matched, 0);
  },
);
