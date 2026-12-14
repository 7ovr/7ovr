import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";

test("the UI ships standalone styles and the local Geist font", () => {
  const url = import.meta.resolve("@7ovr/ui/styles.css");
  const css = readFileSync(new URL(url), "utf8");
  assert.match(css, /\.ovr-root/);
  assert.match(css, /\.ovr-portal/);
  assert.match(css, /--ovr-control:/);
  assert.doesNotMatch(css, /\.cms-/);
  const fonts = [...css.matchAll(/url\(["']?([^"')]+\.woff2)/g)];
  assert.equal(fonts.length, 1);
  assert.doesNotMatch(css, /geist-mono|font-mono/i);
  for (const [, path] of fonts) assert.ok(statSync(new URL(path, url)).size > 0);
});
