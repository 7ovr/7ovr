import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToString } from "react-dom/server";
import {
  AnalyticsProvider,
  ConsentPanel,
  PageView,
  consentCopy,
  useAnalyticsConsent,
} from "@7ovr/analytics/react";

function Status() {
  const consent = useAnalyticsConsent();
  return element("output", null, String(consent.ready) + ":" + String(consent.decision));
}

test("public pages render no consent markup or tracking on the server", () => {
  const markup = renderToString(
    element(
      AnalyticsProvider,
      null,
      element("main", null, "Content"),
      element(PageView, { page: { path: "/", signature: "a".repeat(22) } }),
      element(ConsentPanel, { position: "bottom-center", language: "pl" }),
      element(Status),
    ),
  );
  assert.equal(markup, "<main>Content</main><output>false:null</output>");
});

test("analytics components explain a missing provider", () => {
  assert.throws(() => renderToString(element(PageView, { page: null })), /AnalyticsProvider/);
});

test("both languages provide every panel label", () => {
  assert.match(consentCopy.en.description, /random ID.*pages.*days/);
  assert.match(consentCopy.pl.description, /losowym identyfikatorem.*strony.*dni/);
  assert.doesNotMatch(consentCopy.en.description, /no .*browsing profile/);
  assert.doesNotMatch(consentCopy.pl.description, /profilu przeglądania/);
  assert.deepEqual(Object.keys(consentCopy.pl), Object.keys(consentCopy.en));
  for (const copy of Object.values(consentCopy))
    assert.ok(Object.values(copy).every((value) => value.trim().length > 0));
});
