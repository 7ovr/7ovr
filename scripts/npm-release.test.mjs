import assert from "node:assert/strict";
import test from "node:test";
import { syncNext, targetVersion } from "./npm-release.mjs";

const aligned = { latest: "0.0.2", next: "0.0.2" };
const stale = { latest: "0.0.2", next: "0.0.2-next.123.g86063ce" };
const names = ["@7ovr/core", "@7ovr/ui", "@7ovr/cms", "@7ovr/crm", "@7ovr/analytics"];

test("missing and stale tags follow the stable version, newer previews stay ahead", () => {
  assert.equal(targetVersion({ latest: "0.0.1" }), "0.0.1");
  assert.equal(targetVersion(aligned), "0.0.2");
  assert.equal(targetVersion(stale), "0.0.2");
  assert.equal(targetVersion({ latest: "0.0.10", next: "0.0.9" }), "0.0.10");
  assert.equal(targetVersion({ latest: "0.0.9", next: "0.0.10-next.1" }), "0.0.10-next.1");
});

test("rejects malformed or prerelease latest tags and invalid next tags", () => {
  for (const latest of [null, undefined, "", "0.1.0-beta.1", "v1.0.0", "1.2"])
    assert.throws(() => targetVersion({ latest }), /stable/);
  for (const next of [null, "", "invalid"])
    assert.throws(() => targetVersion({ latest: "0.1.0", next }), /Invalid/);
});

function registry() {
  const state = new Map(names.map((name) => [name, stale]));
  const writes = [];
  const waits = [];
  const options = {
    read: (name) => state.get(name),
    update(name, version) {
      writes.push([name, version]);
      state.set(name, { ...state.get(name), next: version });
    },
    wait: (ms) => waits.push(ms),
    log: () => {},
  };
  return { state, writes, waits, options };
}

test("dry runs leave all five packages untouched and repeat syncs do no extra work", async () => {
  const { options, writes } = registry();
  await syncNext({ ...options, dryRun: true });
  assert.deepEqual(writes, []);
  await syncNext(options);
  await syncNext(options);
  assert.deepEqual(
    writes,
    names.map((name) => [name, "0.0.2"]),
  );
});

test("one concurrent change and one failed read do not block healthy packages", async () => {
  const { options, writes } = registry();
  let first = true;
  const read = (name) => {
    if (name === names[0]) {
      if (!first) return { ...stale, next: "0.1.0-beta.1" };
      first = false;
    }
    if (name === names[1]) throw new Error("offline");
    return options.read(name);
  };
  await assert.rejects(
    syncNext({ ...options, read }),
    /core .*Tags changed.*\n@7ovr\/ui .*offline/,
  );
  assert.deepEqual(
    writes,
    names.slice(2).map((name) => [name, "0.0.2"]),
  );
});

test("verification waits for propagation without repeating a write", async () => {
  const { options, writes, waits } = registry();
  let reads = 0;
  await syncNext({
    ...options,
    read: (name) => (name === names[0] && ++reads <= 4 ? stale : options.read(name)),
  });
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(writes.length, 5);
});

test("stale verification times out and a concurrent latest change fails immediately", async () => {
  const { options, writes, waits } = registry();
  const read = (name) => {
    if (name === names[0]) return stale;
    if (name === names[1] && writes.length === 2) return { latest: "0.1.0", next: "0.0.2" };
    return options.read(name);
  };
  await assert.rejects(
    syncNext({ ...options, read }),
    /Could not verify.*\n@7ovr\/ui .*latest changed/,
  );
  assert.equal(writes.length, 5);
  assert.equal(waits.length, 6);
});
