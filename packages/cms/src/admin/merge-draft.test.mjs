import assert from "node:assert/strict";
import test from "node:test";
import { mergeDraft, setValue } from "../../dist/admin/merge-draft.js";

test("reapplies edits and deletions to the latest revision and preserves concurrent additions", () => {
  const base = { revision: 2, path: "/home", content: { a: "old", b: "old" } };
  const mine = { ...base, content: { a: "updated" } };
  const latest = { revision: 3, path: "/new", content: { ...base.content, c: "added" } };
  assert.deepEqual(mergeDraft(base, mine, latest), {
    merged: { revision: 3, path: "/new", content: { a: "updated", c: "added" } },
    differences: [],
  });
});

test("resolves overlapping path, deleted field and image edits independently", () => {
  const base = {
    revision: 1,
    path: "/a",
    content: { title: "then", image: { id: "a", alt: "one" } },
  };
  const mine = { ...base, path: "/mine", content: { image: { id: "b", alt: "one" } } };
  const latest = {
    revision: 2,
    path: "/latest",
    content: { title: "now", image: { id: "a", alt: "two" } },
  };
  const { merged, differences } = mergeDraft(base, mine, latest);
  assert.deepEqual(
    differences.map((d) => d.field),
    [null, "title", "image"],
  );
  assert.deepEqual(
    differences.reduce((draft, d) => setValue(draft, d.field, d.latest), merged),
    latest,
  );
});

test("identical concurrent edits require no choice", () => {
  const base = { revision: 1, path: null, content: {} };
  const mine = { ...base, content: { image: { id: "1", alt: "" } } };
  const latest = { ...base, revision: 2, content: { image: { alt: "", id: "1" } } };
  assert.deepEqual(mergeDraft(base, mine, latest), { merged: latest, differences: [] });
});

test("merges separate children of a fixed group and of the same stable array row", () => {
  const children = { question: { type: "text" }, answer: { type: "text" } };
  const fields = {
    faq: { type: "group", fields: children },
    rows: { type: "array", fields: children },
  };
  const base = {
    revision: 1,
    path: null,
    content: {
      faq: { question: "Q", answer: "A" },
      rows: [{ id: "one", question: "Q", answer: "A" }],
    },
  };
  const mine = setValue(setValue(base, "faq.question", "Edited"), "rows.one.question", "Edited");
  const latest = setValue(setValue(base, "faq.answer", "Changed"), "rows.one.answer", "Changed");
  const result = mergeDraft(base, mine, latest, fields);
  assert.deepEqual(result.differences, []);
  assert.deepEqual(result.merged.content, {
    faq: { question: "Edited", answer: "Changed" },
    rows: [{ id: "one", question: "Edited", answer: "Changed" }],
  });
  const deleted = setValue(latest, "rows", []);
  const concurrent = mergeDraft(base, mine, deleted, fields);
  assert.equal(concurrent.differences[0].field, "rows");
  assert.deepEqual(
    setValue(concurrent.merged, "rows", concurrent.differences[0].latest).content.rows,
    [],
  );
});
