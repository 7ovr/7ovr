import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { verifyPassword } from "better-auth/crypto";

test("generates editor credentials and accepts a password over stdin", async () => {
  const file = fileURLToPath(new URL("../../dist/editor/credentials-cli.js", import.meta.url));
  for (const supplied of [false, true]) {
    const password = "An editor password with spaces";
    const result = spawnSync(process.execPath, [file, ...(supplied ? ["--stdin"] : [])], {
      input: supplied ? password + "\n" : undefined,
      encoding: "utf8",
    });
    assert.equal(result.status, 0);
    const lines = result.stdout.trim().split(/\r?\n/);
    const generated = supplied ? password : lines.shift().slice("Editor password: ".length);
    const hash = lines[0].slice("CMS_ADMIN_PASSWORD_HASH=".length);
    assert.ok(await verifyPassword({ hash, password: generated }));
    assert.match(lines[1], /^BETTER_AUTH_SECRET=[a-f0-9]{64}$/);
    assert.equal(lines.length, 2);
  }
});

test("short custom passwords warn on stderr without printing the supplied password", () => {
  const file = fileURLToPath(new URL("../../dist/editor/credentials-cli.js", import.meta.url));
  const result = spawnSync(process.execPath, [file, "--stdin"], {
    input: "short-custom\n",
    encoding: "utf8",
  });
  assert.equal(result.status, 0);
  assert.match(result.stderr, /15 characters/);
  assert.doesNotMatch(result.stdout + result.stderr, /short-custom/);
});
