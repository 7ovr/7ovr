import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AdminPreferences,
  AdminProvider,
  useAdminPreferences,
  usePortalProps,
} from "@7ovr/ui/provider";
import { AdminRoot, WorkspaceRoot, WorkspaceSidebar } from "@7ovr/ui/shell";
import { Spinner } from "@7ovr/ui/spinner";
import { Brand } from "@7ovr/ui/brand";
import { Button } from "@7ovr/ui/button";

function Portal() {
  return element("div", usePortalProps(), element(Spinner));
}

function Product({ namespace }) {
  const { language, themeKey } = useAdminPreferences(namespace, "en");
  return element("div", { lang: language, "data-key": themeKey });
}

test("shared preferences apply before authentication and stay inside their workspace", () => {
  for (const namespace of ["cms", "crm", "analytics"]) {
    const product = element(Product, { namespace });
    const shared = renderToStaticMarkup(
      element(AdminPreferences, { namespace: "cms", defaultLanguage: "pl" }, product),
    );
    assert.match(shared, /lang="pl" data-key="7ovr-cms-theme"/);
    assert.equal(
      renderToStaticMarkup(product),
      `<div lang="en" data-key="7ovr-${namespace}-theme"></div>`,
    );
  }
});

test("a neutral fallback hides translated text until browser preferences are available", () => {
  const markup = renderToStaticMarkup(
    element(
      AdminPreferences,
      { namespace: "crm", defaultLanguage: "pl", fallback: "Logo" },
      element(Product, { namespace: "analytics" }),
    ),
  );
  assert.equal(markup, "Logo");
});

test("a workspace renders without a CMS, browser or translation service", () => {
  const sidebar = element(
    WorkspaceSidebar,
    null,
    element(Brand, { brand: { name: "Example", logoSrc: "/logo.svg" } }),
  );
  const markup = renderToStaticMarkup(
    element(WorkspaceRoot, { hidden: true }, sidebar, element(Button, null, "Save")),
  );
  assert.match(markup, /<main [^>]*hidden=""/);
  assert.match(markup, /ovr-workspace/);
  assert.match(markup, /lang="en"/);
  assert.match(markup, /<aside /);
  assert.match(markup, /alt="Example"/);
  assert.match(markup, />Save<\/button>/);
});

test("roots and portals use the nearest language, labels and theme", () => {
  const markup = renderToStaticMarkup(
    element(
      AdminProvider,
      { lang: "pl", labels: { close: "Zamknij", loading: "Wczytywanie" } },
      element(AdminRoot, null, element(Portal), element(AdminProvider, null, element(Portal))),
    ),
  );
  assert.match(markup, /<main [^>]*data-ovr-theme="system" lang="pl"/);
  assert.match(markup, /class="ovr-portal" lang="pl" data-ovr-theme="system"/);
  assert.match(markup, /aria-label="Wczytywanie"/);
  assert.match(markup, /class="ovr-portal" lang="en" data-ovr-theme="system"/);
  assert.match(markup, /aria-label="Loading"/);
});
