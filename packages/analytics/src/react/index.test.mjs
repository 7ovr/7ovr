import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToString } from "react-dom/server";
import {
  AnalyticsProvider,
  ConsentPanel,
  ConsentSettings,
  PageView,
  consentCopy,
  useAnalyticsConsent,
} from "@7ovr/analytics/react";

function Status() {
  const consent = useAnalyticsConsent();
  return element("output", null, String(consent.ready) + ":" + String(consent.decision));
}

test("settings reserve a labelled cookie button and accept an alternative design", () => {
  const render = (props) =>
    renderToString(element(AnalyticsProvider, null, element(ConsentSettings, props)));
  const initial = render({ language: "pl" });
  assert.match(initial, /aria-label="Ustawienia statystyk"/);
  assert.match(initial, /aria-expanded="false"/);
  assert.match(initial, /<svg .*aria-hidden="true"/);
  assert.match(initial, /type="button"/);
  assert.match(initial, /data-variant="secondary"/);
  const custom = render({
    label: "Change consent",
    variant: "outline",
    children: "Preferences",
    className: "custom",
    style: { color: "inherit" },
  });
  assert.match(custom, /aria-label="Change consent"/);
  assert.match(custom, /ovr-consent-settings custom/);
  assert.match(custom, /data-variant="outline"/);
  assert.match(custom, /color:inherit/);
  assert.match(custom, />Preferences<\/button>/);
  assert.doesNotMatch(custom, /<svg/);
});

test("settings compose one consumer control without leaking analytics styles", () => {
  function Button({ variant, ...props }) {
    return element("button", { ...props, "data-design": variant });
  }
  const html = renderToString(
    element(
      AnalyticsProvider,
      null,
      element(ConsentSettings, {
        render: element(
          Button,
          { variant: "custom", className: "site", style: { color: "inherit" } },
          "Preferences",
        ),
        className: "layout",
        style: { margin: 4 },
        language: "pl",
      }),
    ),
  );
  assert.equal(html.match(/<button/g)?.length, 1);
  assert.match(html, /data-design="custom"/);
  assert.match(html, /class="site layout"/);
  assert.match(html, /style="color:inherit;margin:4px"/);
  assert.match(html, /type="button"/);
  assert.match(html, /aria-label="Ustawienia statystyk"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /disabled=""/);
  assert.match(html, />Preferences<\/button>/);
  assert.doesNotMatch(html, /ovr-consent-settings|data-variant/);
});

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
