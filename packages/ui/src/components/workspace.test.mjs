import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InboxIcon } from "lucide-react";
import { WorkspaceNavigation, WorkspaceError } from "@7ovr/ui/workspace";
import { workspacePath } from "@7ovr/ui/workspace-path";
test("the shared sidebar renders flat collection links and marks the active collection", () => {
  const markup = renderToStaticMarkup(
    element(WorkspaceNavigation, {
      label: "Folders",
      current: "pages",
      groups: [
        {
          key: "inbox",
          href: "/admin/inbox",
          label: "Inbox",
          icon: InboxIcon,
          trailing: element("span", null, "7"),
        },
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
  const nav = markup.slice(markup.indexOf("<nav"));
  assert.match(nav, /Inbox.*>7</);
  assert.match(nav, /href="\/admin\/pages"/);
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
  assert.match(markup, /Failed &lt;request&gt;/);
  assert.match(markup, /aria-label="Dismiss"/);
});

test("workspace paths place every product section under the shared admin base", () => {
  assert.equal(workspacePath("/admin", "analytics"), "/admin/analytics");
  assert.equal(workspacePath("/admin/", "inbox"), "/admin/inbox");
  assert.equal(workspacePath("/", "analytics"), "/analytics");
  assert.equal(workspacePath("/studio/site", "pages"), "/studio/site/pages");
});
