import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InboxIcon } from "lucide-react";
import { WorkspaceNavigation, WorkspaceContent, WorkspaceError } from "@7ovr/ui/workspace";
import { workspacePath } from "@7ovr/ui/workspace-path";
test("the shared sidebar renders flat collection links and marks the active collection", () => {
  const markup = renderToStaticMarkup(
    element(WorkspaceNavigation, {
      label: "Folders",
      current: "pages",
      groups: [
        {
          key: "pages",
          label: "Pages",
          icon: InboxIcon,
          href: "/admin/pages",
        },
      ],
    }),
  );
  assert.equal(markup.match(/aria-current="page"/g)?.length, 1);
  assert.doesNotMatch(markup, /workspace-picker|aria-haspopup/);
  const nav = markup.slice(markup.indexOf("<nav"));
  assert.match(nav, /href="\/admin\/pages"/);
  assert.doesNotMatch(nav, /aria-expanded|aria-controls|chevron|<ul/);
  assert.match(renderToStaticMarkup(element(WorkspaceContent)), /max-w-6xl/);
});

test("flat folders are active links without disclosure controls", () => {
  const markup = renderToStaticMarkup(
    element(WorkspaceNavigation, {
      label: "Folders",
      current: "inbox",
      groups: [
        {
          key: "inbox",
          href: "/admin/inbox",
          label: "Inbox",
          icon: InboxIcon,
          trailing: element("span", null, "7"),
        },
      ],
    }),
  );
  const sidebar = markup.slice(markup.indexOf("<nav"));
  assert.match(sidebar, /aria-current="page"/);
  assert.match(sidebar, /Inbox<span class="ml-auto flex items-center"><span>7<\/span>/);
  assert.doesNotMatch(sidebar, /aria-expanded|aria-controls|chevron|<ul/);
});

test("request errors use a destructive alert with an accessible dismiss control", () => {
  const markup = renderToStaticMarkup(
    element(WorkspaceError, {
      message: "Failed <request>",
      dismiss: "Dismiss",
      onDismiss: () => {},
    }),
  );
  assert.match(markup, /role="alert"/);
  assert.match(markup, /data-slot="alert-title"/);
  assert.match(markup, /border-destructive/);
  assert.match(markup, /Failed &lt;request&gt;/);
  assert.match(markup, /aria-label="Dismiss"/);
});

test("workspace paths place every product section under the shared admin base", () => {
  assert.equal(workspacePath("/admin", "analytics"), "/admin/analytics");
  assert.equal(workspacePath("/admin/", "inbox"), "/admin/inbox");
  assert.equal(workspacePath("/", "analytics"), "/analytics");
  assert.equal(workspacePath("/studio/site", "pages"), "/studio/site/pages");
});
