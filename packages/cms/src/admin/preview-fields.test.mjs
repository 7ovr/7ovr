import { test } from "node:test";
import assert from "node:assert/strict";
import { previewFields, enableEditing } from "../../dist/admin/preview-fields.js";
class Element extends EventTarget {
  style = { outline: "none", outlineOffset: "", cursor: "text" };
  constructor(field) {
    super();
    this.attrs = new Map([
      ["data-7ovr-field", field],
      ["tabindex", "-1"],
    ]);
  }
  closest() {
    return null;
  }
  getAttribute(key) {
    return this.attrs.get(key) ?? null;
  }
  setAttribute(key, value) {
    this.attrs.set(key, value);
  }
  removeAttribute(key) {
    this.attrs.delete(key);
  }
}
test("preview only selects known leaf fields and restores host markup on exit", () => {
  const doc = new EventTarget();
  const fields = { sources: { type: "array", fields: { name: { type: "text" } } } };
  const content = { sources: [{ id: "one", name: "Reference" }] };
  const element = new Element("sources.one.name");
  const invalid = new Element("sources.other.name");
  doc.querySelectorAll = () => [element, new Element("sources"), invalid, new Element("__proto__")];
  const calls = [];
  const onEdit = (key) => calls.push(key);
  const bindings = previewFields(doc, { fields, content, onEdit }, (s) => s);
  assert.deepEqual([...bindings.keys()], [element]);
  const restore = enableEditing(
    doc,
    bindings,
    (title) => "Edit " + title,
    onEdit,
    () => calls.push("exit"),
  );
  assert.equal(element.getAttribute("role"), "button");
  function click(target) {
    const event = new Event("click", { cancelable: true });
    event.composedPath = () => [target, doc];
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  }
  assert.equal(click(invalid), false);
  assert.equal(click(element), true);
  element.setAttribute("data-7ovr-field", "title");
  assert.equal(click(element), false);
  restore();
  assert.equal(element.getAttribute("tabindex"), "-1");
  assert.equal(element.getAttribute("role"), null);
  assert.equal(element.style.cursor, "text");
  assert.equal(element.style.outline, "none");
  element.setAttribute("data-7ovr-field", "sources.one.name");
  assert.equal(click(element), false);
  assert.deepEqual(calls, ["sources.one.name"]);
});
