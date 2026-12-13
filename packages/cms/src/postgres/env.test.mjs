import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("CLI database configuration uses the environment, local override, then default file", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "cms-cli-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const module = new URL("../../dist/postgres/env.js", import.meta.url).href;
  function resolve(value) {
    const env = { ...process.env };
    if (value) env.DATABASE_URL = value;
    else delete env.DATABASE_URL;
    return spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import {databaseUrl} from ${JSON.stringify(module)}; console.log(databaseUrl())`,
      ],
      { env, cwd, encoding: "utf8" },
    );
  }
  assert.notEqual(resolve().status, 0);
  await writeFile(join(cwd, ".env"), "DATABASE_URL=file");
  assert.equal(resolve().stdout.trim(), "file");
  await writeFile(join(cwd, ".env.local"), "DATABASE_URL=local");
  assert.equal(resolve().stdout.trim(), "local");
  assert.equal(resolve("explicit").stdout.trim(), "explicit");
});
