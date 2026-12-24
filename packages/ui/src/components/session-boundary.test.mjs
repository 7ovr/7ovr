import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as el } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SessionBoundary, useSessionSignal } from "@7ovr/ui/session-boundary";

test("session boundaries isolate cancellation signals without adding visible markup", () => {
  const signals = [];
  function Probe() {
    signals.push(useSessionSignal());
    return el("span", {}, "Ready");
  }
  for (const owner of ["cms", "crm", "analytics", undefined]) {
    const markup = renderToStaticMarkup(el(SessionBoundary, { owner }, el(Probe)));
    assert.equal(markup, "<span>Ready</span>");
  }
  assert.equal(new Set(signals).size, 4);
  assert.ok(signals.every((signal) => signal && !signal.aborted));
});
