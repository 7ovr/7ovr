import assert from "node:assert/strict";
import test from "node:test";
import { fitImage, fittedScale } from "../../dist/admin/fit-image.js";

test("only photos over 3 MB or 16 megapixels are made smaller", () => {
  const megabyte = 1024 * 1024;
  assert.equal(fittedScale(4000, 4000, 3 * megabyte), 1);
  assert.equal(fittedScale(800, 600, 4 * megabyte), 1);
  assert.equal(fittedScale(6000, 4000, 4 * megabyte), 0.5);
  assert.equal(fittedScale(6000, 8000, megabyte), 3000 / 8000);
});

test("a photo is sent unchanged when the browser cannot process it", async () => {
  const file = new File([new Uint8Array(4_000_000)], "photo.jpg", { type: "image/jpeg" });
  assert.equal(await fitImage(file), file);
  globalThis.createImageBitmap = async () => ({ width: 5000, height: 4000, close() {} });
  globalThis.document = { createElement: () => ({ getContext: () => null }) };
  assert.equal(await fitImage(file), file);
  delete globalThis.createImageBitmap;
  delete globalThis.document;
});

test("a large photo that cannot be opened is reported as damaged, not as too large", async () => {
  globalThis.createImageBitmap = async () => {
    throw new DOMException("The source image could not be decoded.", "InvalidStateError");
  };
  const large = new File([new Uint8Array(4_000_000)], "photo.jpg", { type: "image/jpeg" });
  await assert.rejects(fitImage(large), /^Error: Invalid image file$/);
  const small = new File([new Uint8Array(1000)], "photo.jpg", { type: "image/jpeg" });
  assert.equal(await fitImage(small), small);
  delete globalThis.createImageBitmap;
});
