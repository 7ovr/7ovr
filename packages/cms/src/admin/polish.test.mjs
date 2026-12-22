import assert from "node:assert/strict";
import { test } from "node:test";
import { polish } from "../../dist/admin/polish.js";

test("Polish editor messages preserve accented characters and interpolation fields", () => {
  for (const [source, translation] of Object.entries(polish)) {
    assert.doesNotMatch(translation, /\uFFFD|\p{L}\?\p{L}/u, source);
    const fields = (text) => (text.match(/{{[^}]+}}/g) ?? []).sort();
    assert.deepEqual(fields(translation), fields(source), source);
  }
});
