import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const dist = new URL("../dist/", import.meta.url);
const read = (path) => readFileSync(fileURLToPath(new URL(path, dist)), "utf8");
const imports = (source) =>
  [...source.matchAll(/\bfrom\s+"([^"]+)"|import\("([^"]+)"\)/g)].map((m) => m[1] ?? m[2]);

test("public client entry points import only React and each other", () => {
  assert.deepEqual(imports(read("client.js")), []);
  assert.deepEqual(
    new Set(imports(read("react/index.js"))),
    new Set(["react/jsx-runtime", "react", "../client.js"]),
  );
  for (const file of ["client.js", "react/index.js"])
    assert.doesNotMatch(read(file), /["'](?:node:|zod|pg|better-auth|next|@7ovr\/)/);
});

test("the public client stays under 5 KB gzip without React", () => {
  const size = gzipSync(read("client.js") + read("react/index.js"), { level: 9 }).byteLength;
  assert.ok(size <= 5120, size + " bytes");
});
