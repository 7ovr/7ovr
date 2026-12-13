import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdminProvider, usePortalProps } from "@7ovr/ui/provider";
import { AdminRoot, WorkspaceRoot, WorkspaceSidebar } from "@7ovr/ui/shell";
import { Spinner } from "@7ovr/ui/spinner";
import { Brand } from "@7ovr/ui/brand";
import { Button } from "@7ovr/ui/button";

function Portal() {
  return element("div", usePortalProps(), element(Spinner));
}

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
