import { test } from "node:test";
import assert from "node:assert/strict";
import { numberText, parseNumber } from "../../dist/admin/number-value.js";

test("numbers accept the separators people type and never drop a decimal comma", () => {
  for (const [text, language, expected] of [
    ["1234,56", "pl", 1234.56],
    ["1234,56", "en", 1234.56],
    ["12.5", "pl", 12.5],
    ["1 200,50", "pl", 1200.5],
    ["1\u00a0200,50", "pl", 1200.5],
    [" 1\u202f200\u00a0500,5 ", "pl", 1200500.5],
    ["-1 200", "en", -1200],
    ["1.200,50", "pl", 1200.5],
    ["1,200.50", "en", 1200.5],
    ["1,200", "en", 1200],
    ["1,200", "pl", 1.2],
    ["-3", "pl", -3],
    ["0", "en", 0],
    ["5,", "pl", 5],
    [",5", "pl", 0.5],
  ])
    assert.equal(parseNumber(text, language), expected, text + " in " + language);
  for (const text of [
    "",
    "abc",
    "12 zł",
    "1,2,3",
    "1.2.3",
    "12 50",
    "12\t500",
    "1234 567",
    "1 2",
    "5 ,5",
    "-",
    ",",
    "9".repeat(400),
  ])
    assert.equal(parseNumber(text, "pl"), undefined, text);
});

test("a saved number reads back as the same number", () => {
  assert.equal(numberText(49.5, "pl"), "49,5");
  assert.equal(numberText(49.5, "en"), "49.5");
  assert.equal(numberText(undefined, "pl"), "");
  assert.equal(numberText("12,,50", "pl"), "12,,50");
  for (const value of [0, -3, 1200.5, 0.001])
    for (const language of ["pl", "en"])
      assert.equal(parseNumber(numberText(value, language), language), value);
});
