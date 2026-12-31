import assert from "node:assert/strict";
import test from "node:test";
import { fittedScale } from "../../dist/admin/fit-image.js";

test("only photos over 3 MB or 16 megapixels are made smaller", () => {
  const megabyte = 1024 * 1024;
  assert.equal(fittedScale(4000, 4000, 3 * megabyte), 1);
  assert.equal(fittedScale(800, 600, 4 * megabyte), 1);
  assert.equal(fittedScale(6000, 4000, 4 * megabyte), 0.5);
  assert.equal(fittedScale(6000, 8000, megabyte), 3000 / 8000);
});
