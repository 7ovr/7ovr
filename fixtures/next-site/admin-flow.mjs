import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

function translationStatus(root, status) {
  const [name, state] = status.replace("+", "\\+").split(" · ");
  return root.getByRole("button", {
    name: new RegExp(
      "^(?:Languages|Języki): (?:.*, )?" + name + "(?: \\([A-Z-]+\\))? · " + state + "(?:,|$)",
    ),
  });
}

export async function checkAdmin(origin, password, publishWithRefreshFailure) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    await page.goto(origin + "/contact");
    const csvDialog = page.getByRole("dialog", { name: /Export CSV|Eksport CSV/ });
    async function download(name) {
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        csvDialog.getByRole("button", { name: /Download CSV|Pobierz CSV/ }).click(),
      ]);
      assert.match(
        file.suggestedFilename(),
        new RegExp("^" + name + "-\\d{4}-\\d\\d-\\d\\d\\.csv$"),
      );
      const text = await readFile(await file.path(), "utf8");
      await csvDialog.waitFor({ state: "hidden" });
      return text;
    }
    const message = "<strong>Can we book a consultation?</strong>";
    await page.getByLabel("Email").fill("reader@example.test");
    await page.getByLabel("Message").fill(message);
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("heading", { name: "Thanks" }).waitFor();
    assert.equal((await context.request.get(origin + "/api/crm/inbox")).status(), 401);
    await page.goto(origin + "/admin");
    const passwordRequests = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api/cms/auth/password")) passwordRequests.push(request.method());
    });
    assert.equal(await page.getByLabel("Password").getAttribute("maxlength"), "1024");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Password is required.", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("Password").evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByRole("combobox", { name: "Interface language" }).click();
    const flags = page.getByRole("option").locator("svg[viewBox='0 0 60 40']");
    await flags.first().waitFor();
    assert.deepEqual(
      await flags.evaluateAll((items) =>
        items.map((item) => [getComputedStyle(item).width, getComputedStyle(item).height]),
      ),
      [
        ["21px", "14px"],
        ["21px", "14px"],
      ],
      "Language flags keep their shape",
    );
    await page.getByRole("option", { name: "Polish" }).click();
    await page.getByRole("heading", { name: "Zaloguj się" }).waitFor();
    await page.getByText("Hasło jest wymagane.", { exact: true }).waitFor();
    await page.getByRole("combobox", { name: "Język panelu" }).click();
    const english = page.getByRole("option", { name: "Angielski" });
    await english.waitFor();
    assert.equal(await english.evaluate((el) => el.closest("[lang]")?.lang), "pl");
    await english.click();
    await page.getByRole("combobox", { name: "Theme" }).click();
    await page.getByRole("option", { name: "Dark" }).click();
    await page.reload();
    await page.locator('main.ovr-root[data-ovr-theme="dark"]').waitFor();
    await page.getByRole("combobox", { name: "Theme" }).click();
    const system = page.getByRole("option", { name: "System" });
    await system.waitFor();
    assert.equal(await system.evaluate((el) => getComputedStyle(el).colorScheme), "dark");
    await system.click();
    await page.getByLabel("Password").fill(password);
    const signInForm = page.locator("form").filter({ has: page.getByLabel("Password") });
    await signInForm.getByRole("alert").waitFor({ state: "hidden" });
    assert.equal(await page.getByLabel("Password").getAttribute("aria-invalid"), null);
    assert.deepEqual(passwordRequests, []);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("heading", { name: "Pages", exact: true }).waitFor();
    await page.waitForURL(origin + "/admin/pages");
    await page.waitForFunction(() => document.title === "Pages - 7Ovr");
    async function checkLargeTextToolbar() {
      const root = page.locator("html");
      const original = await root.evaluate((el) => el.style.fontSize);
      try {
        await root.evaluate((el) => {
          el.style.fontSize = "200%";
        });
        const toolbar = page.locator(".ovr-table-toolbar").first();
        assert.ok(
          await toolbar.evaluate((el) => {
            const bounds = el.getBoundingClientRect();
            const buttons = Array.from(el.querySelectorAll("button")).filter((b) => b.offsetWidth);
            return (
              buttons.length > 0 &&
              buttons.every((button) => {
                const rect = button.getBoundingClientRect();
                return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1;
              })
            );
          }),
        );
      } finally {
        await root.evaluate((el, size) => {
          el.style.fontSize = size;
        }, original);
      }
    }
    async function checkCards(labels) {
      const row = page.locator("tbody tr:not([data-empty])").first();
      await row.waitFor();
      assert.deepEqual(await row.locator('[data-slot="cell-label"]').allTextContents(), labels);
      assert.ok(
        await row.locator("td").evaluateAll((cells) =>
          cells.every((cell) => {
            const [label, value] = cell.children;
            return (
              label.clientWidth > 0 &&
              label.getBoundingClientRect().right <= value.getBoundingClientRect().left &&
              cell.scrollWidth <= cell.clientWidth + 1
            );
          }),
        ),
      );
      await page.getByRole("combobox", { name: "Sort by" }).waitFor();
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await checkCards(["Title", "Path", "Languages", "Actions"]);
    const home = page.getByRole("row").filter({ hasText: "Studio home" });
    await translationStatus(home, "Polish · Published").waitFor();
    await translationStatus(home, "English · Published").waitFor();
    const menuButton = page.getByRole("button", { name: "Open menu" });
    await menuButton.click();
    const sheet = page.getByRole("dialog", { name: "Navigation" });
    await sheet.getByRole("link", { name: "Inbox" }).waitFor();
    await sheet.getByRole("link", { name: "Pages" }).click();
    await sheet.waitFor({ state: "hidden" });
    await menuButton.click();
    await sheet.waitFor();
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    assert.equal(await menuButton.evaluate((el) => el === document.activeElement), true);
    await page.setViewportSize({ width: 390, height: 394 });
    const rowCount = page.getByRole("combobox", { name: "Rows per page" });
    await rowCount.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await rowCount.click();
    const options = page.locator('[data-slot="select-content"][data-open]');
    await options.waitFor();
    assert.ok(await options.evaluate((el) => el.clientHeight >= 88));
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 320, height: 740 });
    await page.locator("tbody td[data-actions] button").first().click();
    await page.getByRole("menuitem", { name: "Edit page" }).waitFor();
    await page.getByRole("menuitem", { name: "Preview" }).waitFor();
    assert.equal(await page.getByRole("menuitem", { name: "Delete" }).count(), 0);
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 720 });
    const inbox = page.getByRole("link", { name: /Inbox/ });
    const sidebarOrder = () =>
      page
        .locator("aside nav[aria-label]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
    const order = ["Collections", "Folders", "Reports"];
    await inbox.getByText("1", { exact: true }).waitFor();
    assert.deepEqual(await sidebarOrder(), order);
    await inbox.click();
    await page.getByRole("heading", { name: "Inbox" }).waitFor();
    async function checkToolbar(tab = page) {
      const { controls, gap } = await tab
        .locator(".ovr-table-toolbar")
        .evaluate(async (toolbar) => {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          await document.fonts.ready;
          await Promise.allSettled(
            toolbar
              .getAnimations({ subtree: true })
              .filter((animation) => animation instanceof CSSTransition)
              .map((animation) => animation.finished),
          );
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const items = toolbar.querySelectorAll(
            '[data-slot="input-group"], [data-slot="list-filters"] button, [data-slot="list-action-group"] button, [data-slot="list-sort"] button',
          );
          return {
            controls: Array.from(items, (el) => el.getBoundingClientRect().toJSON())
              .filter((box) => box.width)
              .sort((a, b) => a.top - b.top || a.left - b.left),
            gap: parseFloat(getComputedStyle(toolbar).gap),
          };
        });
      assert.ok(controls.length >= 5);
      assert.equal(
        new Set(controls.map((box) => box.height)).size,
        1,
        "Toolbar at " +
          tab.viewportSize().width +
          "px: " +
          controls.map((box) => box.height).join(", "),
      );
      for (let i = 1; i < controls.length; i++) {
        const a = controls[i - 1],
          b = controls[i];
        const distance = b.top === a.top ? b.left - a.right : b.top - a.bottom;
        assert.ok(Math.abs(distance - gap) < 1, "Consistent toolbar spacing");
      }
    }
    const header = page.locator('[data-collection="submissions"] thead');
    await header.waitFor();
    await checkToolbar();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    await header.waitFor({ state: "hidden" });
    await checkToolbar();
    await page.getByRole("combobox", { name: "Sort by" }).waitFor();
    assert.ok(await page.getByRole("searchbox").evaluate((el) => el.clientWidth >= 200));
    await page.setViewportSize({ width: 768, height: 720 });
    await checkToolbar();
    const pagination = page.getByRole("navigation", { name: "Pagination" });
    await pagination.getByRole("button", { name: "Previous" }).waitFor();
    assert.ok(
      await pagination
        .locator("button")
        .evaluateAll((buttons) =>
          buttons.every((button) => button.scrollWidth <= button.clientWidth),
        ),
    );
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => {
      document.documentElement.style.removeProperty("font-size");
    });
    await header.waitFor();
    await checkToolbar();
    await page.getByRole("button", { name: "Account settings" }).click();
    await page.getByRole("combobox", { name: "Interface language" }).click();
    await page.getByRole("option", { name: "Polish" }).click();
    await page.keyboard.press("Escape");
    for (const width of [320, 304]) {
      await page.setViewportSize({ width, height: 740 });
      const received = page
        .getByRole("combobox", { name: "Sortuj według" })
        .getByText("Otrzymano", { exact: true });
      await received.waitFor();
      await checkToolbar();
      assert.equal(
        await received.evaluate(async (el) => {
          await document.fonts.ready;
          const word = document.createRange();
          word.selectNodeContents(el);
          return word.getClientRects().length;
        }),
        1,
        "The Polish sort value must fit on one line",
      );
    }
    const selected = await context.newPage();
    try {
      const longLabel = "Request a property valuation";
      await selected.setViewportSize({ width: 320, height: 740 });
      await selected.route(
        "**/api/crm/inbox?folder=unread&**",
        async (route) => {
          const response = await route.fetch();
          const listing = await response.json();
          listing.forms.find((form) => form.name === "contact").label = longLabel;
          await route.fulfill({ response, json: listing });
        },
        { times: 1 },
      );
      await selected.goto(origin + "/admin/inbox?status=unread&type=contact");
      const unread = selected
        .getByRole("combobox", { name: "Status" })
        .getByText("Nieprzeczytane", { exact: true });
      const type = selected.getByRole("combobox", { name: "Formularz", exact: true });
      await unread.waitFor();
      await type.getByText(longLabel, { exact: true }).waitFor();
      await selected.evaluate(() => document.fonts.ready.then(() => undefined));
      assert.ok(await unread.evaluate((el) => el.scrollWidth <= el.clientWidth));
      await checkToolbar(selected);
      await type.click();
      await selected.getByRole("option", { name: longLabel, exact: true }).waitFor();
      await selected.keyboard.press("Escape");
      await selected.goto(origin + "/admin/contacts");
      const sort = selected.getByRole("combobox", { name: "Sortuj według" });
      await sort.getByText("Ostatnie zgłoszenie", { exact: true }).waitFor();
      await selected.evaluate(() => {
        document.documentElement.style.fontSize = "200%";
      });
      for (const width of [320, 768, 1024]) {
        await selected.setViewportSize({ width, height: 740 });
        await checkToolbar(selected);
      }
      await sort.click();
      await selected.getByRole("option", { name: "Ostatnie zgłoszenie", exact: true }).waitFor();
    } finally {
      await selected.close();
    }
    const polishExport = page.getByRole("button", { name: "Eksport CSV" });
    if (process.env.CRM_SCREENSHOTS)
      await page.screenshot({ path: process.env.CRM_SCREENSHOTS + "/polish-toolbar.png" });
    await polishExport.focus();
    await page.keyboard.press("Enter");
    await csvDialog.waitFor();
    await page.keyboard.press("Escape");
    await csvDialog.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.textContent.includes("Eksport CSV"));
    await polishExport.click();
    await csvDialog.waitFor();
    assert.ok(await csvDialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await csvDialog.getByText(/wierszy i 10 MB/).waitFor();
    await csvDialog.getByRole("combobox", { name: "Separator" }).click();
    await page.getByRole("option", { name: /Średnik/ }).click();
    if (process.env.CRM_SCREENSHOTS)
      await page.screenshot({ path: process.env.CRM_SCREENSHOTS + "/polish-export.png" });
    const enquiries = await download("zgloszenia");
    assert.ok(enquiries.startsWith('\uFEFF"ID zgłoszenia";"Formularz"'));
    assert.ok(enquiries.includes(message));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("button", { name: "Ustawienia konta" }).click();
    await page.getByRole("combobox", { name: "Język panelu" }).click();
    await page.getByRole("option", { name: "Angielski" }).click();
    await page.keyboard.press("Escape");
    const search = page.getByRole("searchbox");
    async function enquiryMenu(name) {
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
    }
    // A bookmarked detail must persist the same read state as a row click.
    const getInbox = async () => (await context.request.get(origin + "/api/crm/inbox")).json();
    const beforeLink = await getInbox();
    assert.equal(beforeLink.unread, 1);
    const bookmark = await context.newPage();
    try {
      const link = "?submission=" + beforeLink.items[0].id;
      await bookmark.goto(origin + "/admin/contacts" + link);
      await bookmark.getByRole("heading", { name: "Contacts", exact: true }).waitFor();
      assert.equal((await getInbox()).unread, 1);
      await bookmark.goto(origin + "/admin/inbox" + link);
      await bookmark.getByRole("heading", { name: "Submission details" }).waitFor();
      const read = bookmark.getByRole("switch", { name: "Read", exact: true });
      await read.and(bookmark.locator("[aria-checked=true]")).waitFor();
      const afterLink = await getInbox();
      assert.equal(afterLink.unread, 0);
      assert.equal(afterLink.items[0].read, true);
      await read.click();
      await read.and(bookmark.locator("[aria-checked=false][aria-disabled=false]")).waitFor();
      assert.equal((await getInbox()).unread, 1);
      await bookmark.getByRole("heading", { name: "Submission details" }).waitFor();
    } finally {
      await bookmark.close();
    }
    await search.fill("CONSULTATION");
    await page.getByText("No matching submissions").waitFor();
    await search.fill("READER");
    await page.getByRole("button", { name: "reader@example.test", exact: true }).waitFor();
    assert.equal(page.url(), origin + "/admin/inbox");
    await page.getByRole("button", { name: "Export CSV" }).click();
    await csvDialog.getByText(/READER/).waitFor();
    await page.route(
      "**/api/crm/inbox",
      async (route) => {
        const req = route.request();
        assert.equal(req.method(), "POST");
        assert.equal(req.postDataJSON().options.query, "READER");
        await route.fulfill({ status: 413, json: { error: "export_too_large" } });
      },
      { times: 1 },
    );
    await csvDialog.getByRole("button", { name: "Download CSV" }).click();
    await csvDialog
      .getByRole("alert")
      .filter({ hasText: /Narrow the filters/ })
      .waitFor();
    await csvDialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("link", { name: "Contacts", exact: true }).click();
    await page.waitForURL(origin + "/admin/contacts");
    await page.reload();
    await page.getByRole("heading", { name: "Contacts", exact: true }).waitFor();
    const contacts = page.locator('table[data-collection="contacts"]');
    await contacts.getByRole("button", { name: "reader@example.test", exact: true }).waitFor();
    await page.getByRole("button", { name: "Export CSV" }).click();
    const directory = await download("contacts");
    assert.ok(directory.includes("reader@example.test"));
    assert.ok(!directory.includes(message));
    await contacts.getByRole("button", { name: "Contact", exact: true }).click();
    await page.getByRole("menuitem", { name: "Email", exact: true }).click();
    await page.waitForURL(/sort=email/);
    await page.goBack();
    await page.waitForURL(origin + "/admin/contacts");
    await page.goBack();
    await page.getByRole("heading", { name: "Inbox", exact: true }).waitFor();
    await page.getByRole("button", { name: "reader@example.test", exact: true }).waitFor();
    assert.equal(await search.inputValue(), "");
    await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === "POST" && r.url().includes("/api/crm/inbox"),
      ),
      search.fill("READER"),
    ]);
    assert.equal(page.url(), origin + "/admin/inbox");
    await page.getByRole("button", { name: "reader@example.test", exact: true }).click();
    await page.getByText(message, { exact: true }).waitFor();
    const autoDelete = page.getByRole("switch", { name: "Delete automatically" });
    const on = page.locator("[aria-checked=true][aria-disabled=false]");
    const off = page.locator("[aria-checked=false][aria-disabled=false]");
    await autoDelete.and(on).waitFor();
    await page.getByText("After 12 months without contact with this person.").waitFor();
    assert.equal(
      await page.getByRole("link", { name: "Reply", exact: true }).getAttribute("href"),
      "mailto:reader@example.test",
    );
    const flag = page.getByRole("switch", { name: "Flagged" });
    await flag.click();
    await flag.and(on).waitFor();
    await page.getByRole("img", { name: "Flagged" }).waitFor();
    if (process.env.CRM_SCREENSHOTS)
      await page.screenshot({ path: process.env.CRM_SCREENSHOTS + "/follow-up.png" });
    const replied = page.getByRole("switch", { name: "Replied" });
    await replied.click();
    await replied.and(on).waitFor();
    assert.ok((await getInbox()).items[0].lastContactAt);
    await replied.click();
    await replied.and(off).waitFor();
    assert.equal((await getInbox()).items[0].lastContactAt, null);
    await replied.click();
    await replied.and(on).waitFor();
    await autoDelete.click();
    await autoDelete.and(off).waitFor();
    await page.getByText("Kept until you delete it.").waitFor();
    assert.equal(await page.locator("article strong").count(), 0);
    assert.equal((await getInbox()).unread, 0);
    await enquiryMenu("Archive");
    await page.getByText("No matching submissions").waitFor();
    await page.getByRole("button", { name: "Undo archive" }).click();
    await page.getByRole("button", { name: "reader@example.test", exact: true }).click();
    await enquiryMenu("Archive");
    await page.getByText("No matching submissions").waitFor();
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await page.getByText("No submissions yet").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("combobox", { name: "Status" }).click();
    await page.getByRole("option", { name: "Archived", exact: true }).click();
    await checkCards(["Form", "Submission", "Received", "Status", "Actions"]);
    await checkLargeTextToolbar();
    await page.getByRole("button", { name: "reader@example.test", exact: true }).click();
    await page.getByText(message, { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    await autoDelete.and(off).click();
    await autoDelete.and(on).waitFor();
    await enquiryMenu("Delete");
    await page.getByRole("button", { name: "Delete submission", exact: true }).click();
    await page.getByText("No archived submissions").waitFor();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("link", { name: "Pages", exact: true }).click();
    await page.getByRole("heading", { name: "Pages", exact: true }).waitFor();
    assert.deepEqual(passwordRequests, ["POST"]);
    const collections = page.getByRole("navigation", { name: "Collections" });
    const shellWidth = () =>
      page.locator("main.cms-root:visible").evaluate((el) => el.getBoundingClientRect().width);
    const listWidth = await shellWidth();
    assert.equal(await page.getByRole("button", { name: /^Create/i }).count(), 0);
    await collections.getByRole("link", { name: "Posts", exact: true }).click();
    await page.route("**/api/cms/edit?view=draft&**", (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
    async function checkMobileActions(left, right) {
      const first = page.getByRole("button", { name: left, exact: true });
      const second = page.getByRole("button", { name: right, exact: true });
      await first.waitFor();
      await second.waitFor();
      // Wait for the resized layout, then sample both controls in the same frame.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const [a, b] = await first.evaluate(
        async (button, sibling) => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          return [button, sibling].map((element) => element.getBoundingClientRect().toJSON());
        },
        await second.elementHandle(),
      );
      assert.ok(a && b && a.height >= 44 && b.height >= 44);
      assert.ok(Math.abs(a.y + a.height / 2 - b.y - b.height / 2) < 2);
      assert.ok(a.x >= 0 && a.x + a.width <= b.x && b.x + b.width <= page.viewportSize().width);
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await checkMobileActions("Trash", "Create Post");
    await checkLargeTextToolbar();
    await page.setViewportSize({ width: 1280, height: 720 });
    // Exercise both the library width and its paginated footer with CRM styles loaded last.
    await page.route(
      "**/api/cms/edit?view=trash&**",
      (route) =>
        route.fulfill({ json: { items: [{ id: "sample", title: "Deleted post" }], more: true } }),
      { times: 1 },
    );
    await page.getByRole("button", { name: "Trash", exact: true }).click();
    const trash = page.getByRole("dialog", { name: "Trash" });
    await trash.getByRole("button", { name: "Next", exact: true }).waitFor();
    await trash.getByRole("columnheader", { name: "Title" }).waitFor();
    const crmStyles = await page.addStyleTag({
      path: fileURLToPath(import.meta.resolve("@7ovr/crm/admin.css")),
    });
    assert.deepEqual(
      await trash.evaluate((el) => [el.offsetWidth, el.scrollWidth - el.clientWidth]),
      [512, 0],
    );
    await crmStyles.evaluate((el) => document.head.prepend(el));
    assert.deepEqual(
      await trash.evaluate((el) => [el.offsetWidth, el.scrollWidth - el.clientWidth]),
      [512, 0],
    );
    await crmStyles.evaluate((el) => el.remove());
    await page.keyboard.press("Escape");
    await trash.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Create Post" }).click();
    await page.getByRole("menuitem", { name: "Article", exact: true }).click();
    const failure = page.getByRole("alert").filter({ hasText: "Could not load this draft" });
    await failure.getByRole("button", { name: "Retry" }).click();
    const path = page.getByRole("textbox", { name: "Path", exact: true });
    const save = page.getByRole("button", { name: "Save", exact: true });
    const original = await path.inputValue();
    await path.fill("/temporary");
    assert.equal(await save.isEnabled(), true);
    await path.fill(original);
    assert.equal(await save.isDisabled(), true);
    await page.getByRole("button", { name: "Publish", exact: true }).waitFor();
    assert.equal(await shellWidth(), listWidth);
    assert.equal(
      await page.getByRole("button", { name: "Publish", exact: true }).isDisabled(),
      true,
    );
    await page.getByRole("textbox", { name: "Path", exact: true }).fill("/from-admin");
    const sections = page.getByRole("navigation", { name: "Content sections" });
    await sections.getByRole("button", { name: "Story", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await checkMobileActions("Save", "Publish");
    const picker = page.getByRole("combobox", { name: "Section", exact: true });
    await picker.click();
    await page.getByRole("option", { name: "Story", exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByLabel("Body", { exact: true }).fill("A field in another section");
    const notes = page.getByRole("textbox", { name: "Notes", exact: true });
    await notes.click();
    await page.keyboard.type("Typed by hand");
    assert.equal(await notes.innerText(), "Typed by hand");
    const sources = page.getByRole("group", { name: "Sources", exact: true });
    const addSource = sources.getByRole("button", { name: "Add item" });
    for (const [index, name] of ["Interview", "Survey"].entries()) {
      await addSource.click();
      const row = sources.locator("details").nth(index);
      const input = row.getByRole("textbox", { name: "Name", exact: true });
      await input.waitFor();
      assert.ok(await input.evaluate((element) => element === document.activeElement));
      await input.fill(name);
    }
    assert.ok(await addSource.isDisabled());
    await sources.locator("details").last().getByRole("button", { name: "Move up" }).click();
    assert.deepEqual(await sources.locator("summary").allTextContents(), ["Survey", "Interview"]);
    await sources.locator("details").last().getByRole("button", { name: "Remove" }).click();
    assert.deepEqual(await sources.locator("summary").allTextContents(), ["Survey"]);
    await sources.getByRole("button", { name: "Undo removal" }).click();
    assert.deepEqual(await sources.locator("summary").allTextContents(), ["Survey", "Interview"]);
    await sources.getByRole("button", { name: "Expand all" }).click();
    assert.equal(await sources.locator("details[open]").count(), 2);
    await sources.locator("details").last().getByRole("button", { name: "Remove" }).click();
    await sources.getByRole("button", { name: "Duplicate" }).click();
    assert.deepEqual(await sources.locator("summary").allTextContents(), ["Survey", "Survey"]);
    await sources.getByRole("button", { name: "Collapse all" }).click();
    assert.equal(await sources.locator("details[open]").count(), 0);
    await page.getByRole("button", { name: "Find field" }).click();
    const finder = page.getByRole("dialog", { name: "Find field" });
    await finder.getByRole("searchbox").fill("Survey");
    await finder.getByRole("button", { name: /Sources 2.*Name/ }).click();
    await page.waitForFunction(() => document.activeElement?.id.startsWith("cms-field-sources."));
    await sources.locator("details").last().getByRole("button", { name: "Remove" }).click();
    const upload = page.locator("input[type=file]");
    async function uploadImage(name, base64) {
      const response = page.waitForResponse((r) => r.url().includes("operation=upload"));
      await upload.setInputFiles({
        name,
        mimeType: "image/png",
        buffer: Buffer.from(base64, "base64"),
      });
      const uploaded = await response;
      assert.equal(uploaded.status(), 200);
      assert.equal(new URL(uploaded.url()).searchParams.has("filename"), false);
      const media = new URL((await uploaded.json()).url, origin);
      assert.equal(media.origin, origin);
      return media.href;
    }
    async function checkPrivateUpload(url) {
      const media = new URL(url);
      const draft = await context.request.get(media.href);
      assert.equal(draft.status(), 200);
      assert.match(draft.headers()["cache-control"], /no-store/);
      assert.equal((await fetch(media)).status, 404);
      const optimizer = new URL("/_next/image", origin);
      optimizer.search = new URLSearchParams({ url: media.pathname, w: "640", q: "75" }).toString();
      assert.equal((await context.request.get(optimizer.href)).status(), 400);
      assert.equal((await fetch(optimizer)).status, 400);
    }
    const firstUpload = await uploadImage(
      "cover.png",
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWP4z8CAFWEXHbQSACj/P8FTKqelAAAAAElFTkSuQmCC",
    );
    await checkPrivateUpload(firstUpload);
    await page.getByRole("button", { name: /Cover.*Add alt text/ }).click();
    await page.waitForFunction(() => document.activeElement?.id === "cms-field-cover:alt");
    await page.getByLabel("Alt text", { exact: true }).fill("First cover");
    await page.getByRole("checkbox", { name: "Decorative image" }).check();
    const replacement = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 600;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "blue";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL().split(",")[1];
    });
    await uploadImage("replacement.png", replacement);
    assert.equal(await page.getByRole("checkbox", { name: "Decorative image" }).isChecked(), true);
    assert.equal(await page.getByRole("textbox", { name: "Title", exact: true }).count(), 0);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.waitForFunction(() => document.activeElement?.id === "cms-field-title");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("From the editor");
    await page.getByText("Unsaved changes", { exact: true }).waitFor();
    await page.getByLabel("Credit", { exact: true }).fill("Photo desk");
    await page.getByRole("button", { name: "Publish shared fields" }).click();
    await page
      .getByRole("alertdialog")
      .getByText(/No translations are live yet/)
      .waitFor();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Publish", exact: true })
      .click();
    await page.getByText("Shared fields published", { exact: true }).waitFor();
    await page.setViewportSize({ width: 1700, height: 720 });
    const sharedEdges = await page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole("heading", { name: "Shared fields", exact: true }) })
      .evaluate((card) =>
        ['[data-slot="card-header"]', '[data-field-pane="shared"] > fieldset > *'].map((part) => {
          const { left, right } = card.querySelector(part).getBoundingClientRect();
          return [Math.round(left), Math.round(right)];
        }),
      );
    assert.deepEqual(sharedEdges[0], sharedEdges[1], "The shared heading leaves its fields");
    await page.setViewportSize({ width: 1280, height: 720 });
    const tabs = page.getByRole("tablist", { name: "Document views" });
    await tabs.getByRole("tab", { name: /^SEO\b/ }).click();
    const snippet = page.getByRole("region", { name: "Search result preview" });
    await snippet.getByText("From the editor", { exact: true }).waitFor();
    const shareImage = await uploadImage("share.png", replacement);
    await page.getByLabel("Alt text", { exact: true }).fill("News illustration");
    await page.getByRole("button", { name: "Image library", exact: true }).click();
    const library = page.getByRole("dialog", { name: "Image library" });
    await library.getByRole("combobox", { name: "Filter images" }).click();
    await page.getByRole("option", { name: "Duplicates" }).click();
    await library.getByText("Duplicate image", { exact: true }).first().waitFor();
    await library.getByText("Where used", { exact: true }).first().click();
    await library.getByText("No saved uses found.", { exact: true }).waitFor();
    await library.getByRole("combobox", { name: "Filter images" }).click();
    await page.getByRole("option", { name: "All images" }).click();
    await library.getByRole("button", { name: "Delete cover.png", exact: true }).click();
    const deletion = page.getByRole("alertdialog", { name: "Delete “cover.png”?" });
    await deletion.getByRole("button", { name: "Delete", exact: true }).click();
    await deletion.waitFor({ state: "hidden" });
    await library.getByText("replacement.png", { exact: true }).waitFor();
    assert.equal(await library.getByText("cover.png", { exact: true }).count(), 0);
    assert.equal((await context.request.get(firstUpload)).status(), 404);
    assert.equal(
      await library.evaluate((dialog) => dialog.contains(document.activeElement)),
      true,
      "Focus leaves the image library after a delete",
    );
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/library.png" });
    await page.keyboard.press("Escape");
    await library.waitFor({ state: "hidden" });
    await snippet.getByText(/› from-admin$/).waitFor();
    await page.getByRole("textbox", { name: /^SEO title$/i }).fill("Editor news");
    await snippet.getByText("Editor news", { exact: true }).waitFor();
    await page.getByRole("textbox", { name: /^SEO description$/i }).fill("Fresh from the admin");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Draft saved", { exact: true }).waitFor();
    assert.equal((await fetch(origin + "/from-admin")).status, 404);
    const second = await context.newPage();
    await second.goto(origin + "/admin");
    await second
      .getByRole("navigation", { name: "Collections" })
      .getByRole("link", { name: "Posts", exact: true })
      .click();
    await second
      .getByRole("table")
      .getByRole("button", { name: "From the editor", exact: true })
      .click();
    const staleTitle = second.getByRole("textbox", { name: "Title", exact: true });
    await staleTitle.waitFor();
    await tabs.getByRole("tab", { name: /^Content\b/ }).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    assert.equal(
      await tabs
        .getByRole("tab", { name: "Preview", exact: true })
        .evaluate((el) => el === document.activeElement),
      true,
    );
    assert.equal(await page.getByRole("tabpanel", { name: "Preview", exact: true }).count(), 0);
    await page.keyboard.press("Enter");
    await page.getByRole("tabpanel", { name: "Preview", exact: true }).waitFor();
    const preview = page.frameLocator('iframe[title="Page preview"]');
    await preview.getByRole("heading", { name: "From the editor" }).waitFor();
    await preview.getByText("A field in another section", { exact: true }).waitFor();
    await preview.locator('img[alt=""]').waitFor();
    await preview.getByText("Photo desk").waitFor();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const root of [page.locator("html"), preview.locator("html")]) {
        assert.ok(await root.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      }
    }
    await page.setViewportSize({ width: 1280, height: 840 });
    await tabs.getByRole("tab", { name: /^Content\b/ }).click();
    await page.route("**/api/cms/edit", async (route) => {
      const request = route.request();
      if (request.method() !== "POST" || request.postDataJSON().operation !== "publish")
        return route.continue();
      const response = await publishWithRefreshFailure(
        new Request(request.url(), {
          method: "POST",
          headers: await request.allHeaders(),
          body: request.postData(),
        }),
      );
      await route.fulfill({ status: response.status, json: await response.json() });
    });
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Publish", exact: true })
      .click();
    const retry = page.getByRole("button", { name: "Retry From the editor / Polish refresh" });
    await retry.waitFor();
    const editorUrl = page.url();
    await page.goto(origin + "/admin?collection=posts");
    await page.waitForURL(origin + "/admin/posts");
    await page.waitForFunction(() => document.title === "Posts - 7Ovr");
    await page.reload();
    const single = page.locator("tbody tr").filter({ hasText: "From the editor" });
    await translationStatus(single, "English · Not started").waitFor();
    await translationStatus(single, "Polish · Published").waitFor();
    await single.getByText("Published", { exact: true }).waitFor();
    await retry.click();
    await retry.waitFor({ state: "hidden" });
    await page.goto(editorUrl);
    await page.unroute("**/api/cms/edit");
    await staleTitle.fill("My pending edit");
    await second.getByRole("button", { name: "Save", exact: true }).click();
    await second
      .getByRole("alert")
      .filter({ hasText: "Another editor changed this draft" })
      .waitFor();
    assert.equal(
      await second.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
      "My pending edit",
    );
    await second.getByRole("button", { name: "Keep my changes" }).click();
    assert.equal(
      await second.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
      "My pending edit",
    );
    await second.close();
    const published = await (await fetch(origin + "/from-admin")).text();
    assert.ok(published.includes("From the editor"));
    const mobile = await browser.newPage({ viewport: { width: 375, height: 812 } });
    try {
      await mobile.goto(origin + "/from-admin");
      const cover = mobile.locator("article img");
      await cover.scrollIntoViewIfNeeded();
      const src = await cover.evaluate(async (img) => {
        await img.decode();
        return img.currentSrc;
      });
      assert.equal(new URL(src).searchParams.get("w"), "480");
      const first = await fetch(src);
      assert.equal(first.status, 200);
      const etag = first.headers.get("etag");
      assert.ok(etag);
      await first.arrayBuffer();
      const again = await fetch(src, { headers: { "If-None-Match": etag } });
      assert.equal(again.status, 304);
    } finally {
      await mobile.close();
    }
    assert.ok(published.includes("<title>Editor news</title>"));
    assert.ok(published.includes('property="og:image" content="' + shareImage + '"'));
    assert.ok(published.includes('property="og:image:alt" content="News illustration"'));
    assert.ok(published.includes('name="description" content="Fresh from the admin"'));
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("From the editor123");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Publish", exact: true })
      .click();
    await page.getByText("Published in Polish", { exact: true }).waitFor();
    await tabs.getByRole("tab", { name: "History", exact: true }).click();
    await page.getByRole("button", { name: "Shared fields", exact: true }).click();
    await page.getByRole("button", { name: /^Version 2\b/ }).waitFor();
    await page.getByText("This version matches your current draft.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Polish", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Restore preview" });
    const restore = comparison.getByRole("button", { name: "Restore", exact: true });
    await comparison
      .getByText("This version matches your current draft.", { exact: true })
      .waitFor();
    assert.ok(await restore.isDisabled());
    const versions = page.getByRole("navigation", { name: "Publication history" });
    const earlier = versions.getByRole("button", { name: /^Version 2\b/ });
    await earlier.click();
    assert.equal(await earlier.getAttribute("aria-pressed"), "true");
    assert.equal(await comparison.locator("del").innerText(), "123");
    await page.setViewportSize({ width: 390, height: 844 });
    const versionPicker = page.getByRole("combobox", { name: "Selected version" });
    await versionPicker.click();
    await page.getByRole("option", { name: /^Version 2\b/ }).click();
    assert.equal(await comparison.locator("del").innerText(), "123");
    await page.setViewportSize({ width: 1280, height: 840 });
    await restore.click();
    await page.getByText("Restored version 2 to draft", { exact: true }).waitFor();
    assert.equal(
      await tabs.getByRole("tab", { name: /^Content\b/ }).getAttribute("aria-selected"),
      "true",
    );
    await tabs.getByRole("tab", { name: /^SEO\b/ }).click();
    await page.getByRole("combobox", { name: "Language", exact: true }).click();
    await page.getByRole("option", { name: /Polish.*Published \+ draft/ }).waitFor();
    await page.getByRole("option", { name: /English.*Not started/ }).click();
    await page.getByRole("button", { name: "Publish", exact: true }).waitFor();
    assert.equal(
      await tabs.getByRole("tab", { name: /^SEO\b/ }).getAttribute("aria-selected"),
      "true",
    );
    await tabs.getByRole("tab", { name: /^Content\b/ }).click();
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("English draft");
    await tabs.getByRole("tab", { name: /^SEO\b/ }).click();
    await page.getByRole("textbox", { name: /^SEO title$/i }).fill("English news");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByText("Add a path to publish.", { exact: true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "cms-field-path");
    await page.getByRole("textbox", { name: "Path", exact: true }).fill("/english-draft");
    await page
      .getByRole("dialog", { name: "Edit URL" })
      .getByRole("button", { name: "Apply" })
      .click();
    assert.equal(
      await tabs.getByRole("tab", { name: /^SEO\b/ }).getAttribute("aria-selected"),
      "true",
    );
    await tabs.getByRole("tab", { name: /^Content\b/ }).click();
    assert.equal(
      await page.getByRole("textbox", { name: "Path", exact: true }).inputValue(),
      "/english-draft",
    );
    await tabs.getByRole("tab", { name: /^SEO\b/ }).click();
    await page
      .getByRole("region", { name: "Search result preview" })
      .getByText(/› en › english-draft$/)
      .waitFor();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Draft saved", { exact: true }).waitFor();
    await tabs.getByRole("tab", { name: "Preview", exact: true }).click();
    await preview.getByRole("heading", { name: "English draft" }).waitFor();
    await page
      .getByRole("tabpanel", { name: "Preview", exact: true })
      .getByText("Draft", { exact: true })
      .waitFor();
    await tabs.getByRole("tab", { name: /^Content\b/ }).click();
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("English draft, revised");
    await tabs.getByRole("tab", { name: "Preview", exact: true }).click();
    await page.getByText("The preview shows your last saved draft.", { exact: true }).waitFor();
    await tabs.getByRole("tab", { name: /^Content\b/ }).click();
    await collections.getByRole("link", { name: "Posts", exact: true }).click();
    const dialog = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      await page.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
      "English draft, revised",
    );
    await collections.getByRole("link", { name: "Posts", exact: true }).click();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    const row = page
      .getByRole("row")
      .filter({ has: page.getByRole("button", { name: "English draft", exact: true }) });
    await translationStatus(row, "English · Draft").waitFor();
    await translationStatus(row, "Polish · Published + draft").waitFor();
    await row.getByRole("button", { name: "English draft", exact: true }).click();
    const recoveryToggle = page.getByRole("checkbox", { name: "Recover edits after a refresh" });
    const slowKey = "**/api/cms/auth/recovery-key";
    const pendingKey = Promise.withResolvers();
    await page.route(
      slowKey,
      async (route) => {
        await pendingKey.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await recoveryToggle.click();
    try {
      await page.getByText("Turning on recovery…", { exact: true }).waitFor();
      const input = page.getByRole("textbox", { name: "Title", exact: true });
      await input.fill("Editable while enabling");
      assert.ok(await page.getByRole("button", { name: "Save", exact: true }).isEnabled());
      if (process.env.CMS_SCREENSHOTS)
        await page.screenshot({
          path: process.env.CMS_SCREENSHOTS + "/preparing.png",
          animations: "disabled",
        });
    } finally {
      pendingKey.resolve();
    }

    await recoveryToggle.and(page.locator('[aria-checked="true"]')).waitFor();
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Draft across login");
    await page.locator('[data-recovery-ready="true"]').first().waitFor();
    await context.clearCookies();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Your session ended. Sign in again to continue.").waitFor();
    assert.equal(await page.getByLabel("Password").getAttribute("aria-invalid"), null);
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({
        path: process.env.CMS_SCREENSHOTS + "/expired.png",
        animations: "disabled",
      });
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText(/Recovery is off for this sign-in/).waitFor();
    assert.equal(await recoveryToggle.isChecked(), false);
    assert.equal(
      await page.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
      "Draft across login",
    );
    const reads = [];
    const logReads = (req) => {
      const url = new URL(req.url());
      if (req.method() === "GET" && url.pathname === "/api/cms/edit")
        reads.push(url.searchParams.get("view"));
    };
    page.on("request", logReads);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Draft saved", { exact: true }).waitFor();
    page.off("request", logReads);
    assert.ok(!reads.includes(null) && !reads.includes("entries") && !reads.includes("entry"));
    assert.ok(await page.getByRole("button", { name: "Publish", exact: true }).isEnabled());
    await checkRecovery(page, origin, password);
    await checkTranslations(page, origin);
    await checkMissedPublication(page, origin);
    await page.goto(origin + "/admin/pages?q=sample");
    await page.getByRole("searchbox").waitFor();
    assert.equal(new URL(page.url()).searchParams.has("q"), false);
    await page.getByRole("searchbox").fill("private-search");
    await page.getByText("No matching documents").waitFor();
    assert.equal(new URL(page.url()).searchParams.has("q"), false);
    await page.getByRole("button", { name: "Account settings" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByLabel("Password").waitFor();
    assert.equal(new URL(page.url()).searchParams.has("q"), false);
    await page.goto(origin + "/admin/inbox");
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("No submissions yet").waitFor();
    const grant = await context.request.post(origin + "/api/newsletter", {
      headers: { origin },
      data: { email: "reader@example.test", optIn: true },
    });
    assert.equal(grant.status(), 202);
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("button", { name: "Export CSV" }).click();
    await csvDialog.getByRole("combobox", { name: "Records" }).click();
    await page.getByRole("option", { name: "Newsletter consent records" }).click();
    assert.ok(await csvDialog.getByRole("button", { name: "Download CSV" }).isDisabled());
    await csvDialog.getByText(/5,000 rows and 10 MB/).waitFor();
    const newsletterForm = csvDialog.getByRole("combobox", { name: "Newsletter form" });
    assert.match(await newsletterForm.innerText(), /Newsletter \(newsletter\)/);
    assert.ok(await newsletterForm.isDisabled());
    await csvDialog.getByRole("combobox", { name: "Consent field" }).click();
    await page.getByRole("option", { name: /Send me news/ }).click();
    if (process.env.CRM_SCREENSHOTS)
      await page.screenshot({ path: process.env.CRM_SCREENSHOTS + "/consent-export.png" });
    assert.ok(
      (await download("newsletter-consent")).includes(
        '"optIn","reader@example.test","Send me news"',
      ),
    );
    assert.equal((await context.request.get(origin + "/api/cms/edit")).status(), 200);
    await page.getByRole("button", { name: "Account settings" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByLabel("Password").waitFor();
    assert.equal((await context.request.get(origin + "/api/cms/edit")).status(), 401);
  } finally {
    await browser.close();
  }
}

async function interfaceLanguage(page, polish) {
  await page
    .getByRole("button", { name: polish ? "Account settings" : "Ustawienia konta" })
    .click();
  await page
    .getByRole("combobox", { name: polish ? "Interface language" : "Język panelu" })
    .click();
  await page.getByRole("option", { name: polish ? "Polish" : "Angielski", exact: true }).click();
  await page.keyboard.press("Escape");
}
async function checkTranslations(page, origin) {
  await page.goto(origin + "/admin/posts?locale=en");
  await interfaceLanguage(page, true);
  await page.getByRole("button", { name: "Utwórz wpis" }).click();
  await page.getByRole("menuitem", { name: "Artykuł", exact: true }).waitFor();
  await page.getByRole("menuitem", { name: "Notatka", exact: true }).click();
  await page.getByRole("heading", { name: "Bez tytułu (notatka)", level: 1 }).waitFor();
  await page.locator("dd").getByText("Notatka", { exact: true }).waitFor();
  assert.equal(await page.getByRole("tab", { name: /^SEO/ }).count(), 0);
  const picker = page.getByRole("combobox", { name: "Język treści" });
  await picker.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("option", { name: /Angielski.*Nierozpoczęte/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Język treści",
  );
  await page.getByRole("button", { name: "Autorstwo", exact: true }).click();
  await page.getByText("Podaj pełne imię i nazwisko.", { exact: true }).waitFor();
  await page.getByLabel("Imię i nazwisko autora", { exact: true }).fill("Anna Nowak");
  await page.getByRole("combobox", { name: "Kategoria", exact: true }).click();
  await page.getByRole("option", { name: "Aktualizacja" }).click();
  await page.getByLabel("ID", { exact: true }).fill("ID 42");
  await page.getByLabel("Źródło", { exact: true }).fill("Newsroom");
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const help = page
      .locator('[data-slot="card-description"]')
      .filter({ hasText: "Jedna wartość" });
    await help.waitFor();
    assert.ok(await help.evaluate((el) => el.clientWidth >= el.parentElement.clientWidth - 8));
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/fields-pl-" + width + ".png" });
  }
  await interfaceLanguage(page, false);
  await page.getByRole("heading", { name: "Untitled note", level: 1 }).waitFor();
  await page.getByRole("heading", { name: "Byline", exact: true }).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("locale"), "en");
  assert.equal(await page.getByLabel("Author name", { exact: true }).inputValue(), "Anna Nowak");
  await page.getByRole("combobox", { name: "Category", exact: true }).getByText("Update").waitFor();
  assert.equal(await page.getByLabel("Credit", { exact: true }).inputValue(), "Newsroom");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Draft saved", { exact: true }).waitFor();
  const entryId = new URL(page.url()).searchParams.get("entry");
  const saved = await page.request.get(
    origin + "/api/cms/edit?view=draft&entryId=" + entryId + "&locale=en",
  );
  assert.deepEqual((await saved.json()).content.details, {
    author: "Anna Nowak",
    category: "update",
    reference: "ID 42",
  });
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  await interfaceLanguage(page, true);
  const note = page.locator("tbody tr").filter({ hasText: "Bez tytułu (notatka)" });
  await page
    .locator("tbody tr")
    .filter({ hasText: "News" })
    .getByText("Artykuł", { exact: true })
    .waitFor();
  await translationStatus(note, "Polski · Nierozpoczęte").waitFor();
  await translationStatus(note, "Angielski · Szkic").waitFor();
  await translationStatus(note, "Pola wspólne · Szkic").waitFor();
  assert.equal(await note.getByText(/Brak tytułu/).count(), 0);
  for (const lang of ["pl", "en"]) {
    if (lang === "en") {
      await interfaceLanguage(page, false);
      await translationStatus(page, "English · Draft").first().waitFor();
    }
    for (const theme of process.env.CMS_SCREENSHOTS ? ["light", "dark"] : ["light"]) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of [1280, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        assert.ok(
          await page
            .locator("tbody td")
            .evaluateAll((cells) => cells.every((c) => c.scrollWidth <= c.clientWidth + 1)),
        );
        if (process.env.CMS_SCREENSHOTS)
          await page.screenshot({
            path:
              process.env.CMS_SCREENSHOTS + "/posts-" + lang + "-" + theme + "-" + width + ".png",
          });
      }
    }
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1280, height: 840 });
  }
  const languageFilter = page.getByRole("combobox", { name: "Language", exact: true });
  const statusFilter = page.getByRole("combobox", { name: "Translation status", exact: true });
  async function choose(control, name) {
    await control.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("option", { name, exact: true }).click();
  }
  await choose(languageFilter, "Polish");
  await choose(statusFilter, "Missing translation");
  const missingNote = page.getByRole("button", { name: "Untitled note", exact: true });
  await missingNote.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("translation"), "missing");
  await page.reload();
  await missingNote.waitFor();
  assert.equal(await page.getByRole("button", { name: "News", exact: true }).count(), 0);
  await choose(statusFilter, "Unpublished changes");
  await translationStatus(page, "Polish · Published + draft").first().waitFor();
  await page.getByRole("searchbox").fill("no-results-in-this-language");
  await page.getByRole("button", { name: "Clear filters" }).click();
  assert.equal(new URL(page.url()).searchParams.has("translation"), false);
  assert.equal(await page.getByRole("searchbox").inputValue(), "");
  await choose(languageFilter, "English");
  const news = page
    .locator("tbody tr")
    .filter({ has: page.getByRole("button", { name: "News", exact: true }) });
  await translationStatus(news, "English · Published").waitFor();
  const statuses = translationStatus(news, "English · Published");
  const popup = page.getByRole("dialog", { name: "Languages" });
  await statuses.hover();
  await popup.getByText("Published", { exact: true }).first().waitFor();
  await page.mouse.move(0, 0);
  await popup.waitFor({ state: "hidden" });
  await statuses.hover();
  await popup.waitFor();
  await page.waitForTimeout(600);
  await statuses.click();
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  await popup.getByText("English", { exact: true }).click();
  assert.equal(new URL(page.url()).searchParams.has("entry"), false);
  await page.keyboard.press("Escape");
  await popup.waitFor({ state: "hidden" });
  const toolbar = page.locator(".ovr-table-toolbar");
  await page.setViewportSize({ width: 1700, height: 840 });
  const filterWidths = await toolbar
    .locator('[data-slot="list-filters"] [data-slot="select-trigger"]')
    .evaluateAll((filters) => filters.map((filter) => filter.offsetWidth));
  assert.equal(filterWidths.length, 2);
  assert.ok(Math.max(...filterWidths) <= 272, "Filters keep a capped width on wide screens");
  await page.setViewportSize({ width: 1280, height: 840 });
  const create = toolbar.getByRole("button", { name: "Create Post" });
  assert.ok(
    await create.evaluate((button) => {
      const single = button.cloneNode(true);
      single.lastElementChild.remove();
      button.after(single);
      const fits = single.scrollWidth <= single.clientWidth;
      single.remove();
      return fits;
    }),
    "An action with one icon and a label keeps its full width",
  );
  await create.click();
  await page.getByRole("menuitem", { name: "Article", exact: true }).click();
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  await title.waitFor();
  const emptyPost = new URL(page.url()).searchParams.get("entry");
  await page.reload();
  await title.waitFor();
  assert.equal(new URL(page.url()).searchParams.get("entry"), emptyPost);
  await page
    .getByRole("navigation", { name: "Collections" })
    .getByRole("link", { name: "Posts", exact: true })
    .click();
  await news.waitFor();
  assert.equal(new URL(page.url()).searchParams.has("create"), false);
  assert.equal(
    await page.getByRole("button", { name: "Untitled article", exact: true }).count(),
    0,
  );
  const { entries } = await (await page.request.get(origin + "/api/cms/edit")).json();
  assert.ok(!entries.some(({ id }) => id === emptyPost), "An empty post was stored");
  await news.getByRole("button", { name: "Actions for News" }).click();
  await page.getByRole("menuitem", { name: "Unpublish", exact: true }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Unpublish", exact: true })
    .click();
  await translationStatus(news, "English · Draft").waitFor();
  await translationStatus(news, "Polish · Published").waitFor();
  await news.getByRole("button", { name: "News", exact: true }).click();
  await page.getByRole("textbox", { name: "Title", exact: true }).waitFor();
  await page.getByRole("combobox", { name: "Language", exact: true }).click();
  await page.getByRole("option", { name: /English.*Draft/ }).waitFor();
  await page.getByRole("option", { name: /Polish.*Published/ }).waitFor();
  if (process.env.CMS_SCREENSHOTS)
    await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/languages.png" });
  await page.keyboard.press("Escape");
}

async function checkMissedPublication(page, origin) {
  const entryId = new URL(page.url()).searchParams.get("entry");
  assert.ok(entryId);
  const endpoint = origin + "/api/cms/edit";
  const scope = { entryId, locale: "en" };
  for (const publish of [true, false]) {
    await page.goto(origin + "/admin/posts?locale=en");
    const title = publish ? "News" : "Live news";
    const open = page.getByRole("button", { name: title, exact: true });
    await open.waitFor();
    const draft = await (
      await page.request.get(endpoint + "?view=draft&entryId=" + entryId + "&locale=en")
    ).json();
    const remote = await page.request.post(endpoint, {
      headers: { origin },
      data: {
        operation: publish ? "publish" : "unpublish",
        scope,
        revision: draft.revision,
      },
    });
    assert.equal(remote.status(), 200);
    await open.click();
    await page
      .getByRole("textbox", { name: "Title", exact: true })
      .fill(publish ? "Live news" : "Private news");
    const response = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url() === endpoint,
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const saved = await (await response).json();
    assert.equal(saved.revision, draft.revision + 2);
    assert.equal(saved.liveRevision, publish ? draft.revision + 1 : null);
    assert.equal(Boolean(saved.publicPath), publish);
    await page.getByText("Draft saved", { exact: true }).waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Unpublish English", exact: true }).count(),
      publish ? 1 : 0,
    );
    await page.getByRole("combobox", { name: "Language", exact: true }).click();
    await page
      .getByRole("option", { name: publish ? /English.*Published \+ draft/ : /English.*Draft/ })
      .waitFor();
    await page.keyboard.press("Escape");
  }
  const draft = await (
    await page.request.get(endpoint + "?view=draft&entryId=" + entryId + "&locale=en")
  ).json();
  const live = await page.request.post(endpoint, {
    headers: { origin },
    data: { operation: "publish", scope, revision: draft.revision },
  });
  assert.equal(live.status(), 200);
  await page.reload();
  const unpublish = page.getByRole("button", { name: "Unpublish English", exact: true });
  const dialog = page.getByRole("alertdialog", { name: "Unpublish “Private news”?" });
  await unpublish.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await unpublish.count(), 1);
  await unpublish.click();
  await dialog.getByRole("button", { name: "Unpublish", exact: true }).click();
  await page.getByText("Unpublished in English", { exact: true }).waitFor();
  await unpublish.waitFor({ state: "detached" });
}

async function checkRecovery(page, origin, password) {
  const title = page.getByRole("textbox", { name: "Title", exact: true });
  const credit = page.getByLabel("Credit", { exact: true });
  const toggle = page.getByRole("checkbox", { name: "Recover edits after a refresh" });
  const prompt = page.getByRole("alertdialog", { name: "Restore unsaved changes?" });
  const ready = page.locator('[data-recovery-ready="true"]').first();
  const saved = "Draft across login";
  const slot = "7ovr:cms:recovery:v1";
  const readCopy = () => page.evaluate((name) => sessionStorage.getItem(name), slot);
  const allowRefresh = (dialog) => dialog.accept();
  page.on("dialog", allowRefresh);
  async function enable() {
    await toggle.click();
    await toggle.and(page.locator('[aria-checked="true"]')).waitFor();
    assert.ok(await toggle.isChecked());
  }
  async function savedOnly() {
    await page.getByText("Saved version", { exact: true }).first().waitFor();
    assert.equal(await title.inputValue(), saved);
    assert.equal(await prompt.count(), 0);
    assert.equal(await readCopy(), null);
  }
  try {
    assert.equal(await toggle.isChecked(), false);
    await title.fill("Unsaved at sign-in expiry");
    const revoked = await page.request.post(origin + "/api/cms/auth/sign-out", {
      headers: { origin },
      data: {},
    });
    assert.ok(revoked.ok());
    const denied = page.waitForResponse((response) =>
      response.url().endsWith("/auth/recovery-key"),
    );
    await toggle.click();
    assert.equal((await denied).status(), 401);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText(/Recovery is off for this sign-in/).waitFor();
    assert.equal(await toggle.isChecked(), false);
    assert.equal(await title.inputValue(), "Unsaved at sign-in expiry");
    await title.fill("Opted out");
    await page.reload();
    await savedOnly();
    await page.getByRole("tab", { name: /^SEO/ }).click();
    await enable();
    await page.goBack();
    await title.fill("Back from SEO");
    await ready.waitFor();
    await page.goForward();
    await page.getByRole("tab", { name: /^SEO/, selected: true }).waitFor();
    await toggle.click();
    await enable();
    await page.goBack();
    await title.fill("My unsaved title");
    await credit.fill("My shared edit");
    await ready.waitFor();
    assert.equal(await readCopy(), null);
    const opened = page.waitForEvent("popup");
    await page.evaluate(() => void window.open(location.href));
    const other = await opened;
    const otherTitle = other.getByRole("textbox", { name: "Title", exact: true });
    await other.getByText("Saved version", { exact: true }).first().waitFor();
    assert.equal(await otherTitle.inputValue(), saved);
    assert.equal(await other.getByRole("alertdialog").count(), 0);
    await otherTitle.fill("Another editor");
    await other.getByRole("button", { name: "Save", exact: true }).click();
    await other.getByText("Draft saved", { exact: true }).waitFor();
    await other.close();
    const keyEndpoint = "**/api/cms/auth/recovery-key";
    const failed = page.getByRole("alertdialog", { name: "Could not check the recovery copy" });
    await page.route(keyEndpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await page.reload();
    await failed.waitFor();
    const copy = await readCopy();
    assert.ok(copy && !copy.includes("My unsaved title"));
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/recovery-retry.png" });
    await failed.getByRole("button", { name: "Retry" }).click();
    await prompt.waitFor();
    assert.equal(await readCopy(), null);
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/recovery.png" });
    await page.waitForFunction(() => document.activeElement?.textContent === "Restore");
    const bothReads = Promise.withResolvers();
    const seen = new Set();
    const order = [];
    const watch = (req) => {
      if (req.url().endsWith("/auth/recovery-key")) order.push("key");
    };
    page.on("request", watch);
    await page.route(
      "**/api/cms/edit?view=draft&**",
      async (route) => {
        const scope = new URL(route.request().url()).searchParams.get("locale");
        seen.add(scope);
        if (seen.size === 2) bothReads.resolve();
        await bothReads.promise;
        order.push("draft");
        await route.continue();
      },
      { times: 2 },
    );
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Keep mine" }).waitFor();
    page.off("request", watch);
    assert.deepEqual(order, ["draft", "draft", "key"]);
    assert.ok(await page.getByRole("button", { name: "Save", exact: true }).isDisabled());
    await page.getByRole("button", { name: "Keep mine" }).click();
    assert.equal(await title.inputValue(), "My unsaved title");
    assert.equal(await credit.inputValue(), "My shared edit");
    const id = new URL(page.url()).searchParams.get("entry");
    const draft = await page.request.get(
      origin + "/api/cms/edit?view=draft&entryId=" + id + "&locale=en",
    );
    assert.equal((await draft.json()).content.title, "Another editor");
    await title.fill(saved);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Draft saved", { exact: true }).waitFor();
    await page.reload();
    await savedOnly();
    await enable();
    await title.fill("Remove me");
    await ready.waitFor();
    await interfaceLanguage(page, true);
    await page.setViewportSize({ width: 320, height: 844 });
    const unlocked = page.waitForResponse((response) =>
      response.url().endsWith("/auth/recovery-key"),
    );
    await page.route(
      "**/api/cms/auth/get-session",
      async (route) => {
        await unlocked;
        await page.waitForTimeout(500);
        await route.continue();
      },
      { times: 1 },
    );
    await page.reload();
    const polish = page.getByRole("alertdialog", { name: "Przywrócić niezapisane zmiany?" });
    await polish.waitFor();
    await page.waitForFunction(() => document.activeElement?.textContent === "Przywróć");
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/recovery-mobile.png" });
    assert.ok(await polish.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    assert.deepEqual(
      await polish
        .getByRole("button")
        .evaluateAll((buttons) => buttons.map((button) => button.offsetHeight >= 44)),
      [true, true],
    );
    await polish.getByRole("button", { name: "Odrzuć" }).press("Enter");
    await polish.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1280, height: 844 });
    await interfaceLanguage(page, false);
    await toggle.waitFor();
    await page.reload();
    await savedOnly();
    await page.evaluate((name) => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === name) throw new DOMException("Full", "QuotaExceededError");
        return set.call(this, key, value);
      };
    }, slot);
    await toggle.click();
    await page.getByText(/Recovery unavailable/).waitFor();
    await title.fill("Unsaved during outage");
    await page.route("**/api/cms/edit", (route) => route.abort(), { times: 1 });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const saveError = page.getByText(/The CMS is unreachable/);
    await saveError.waitFor();
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const a = await saveError.locator("xpath=ancestor::*[@role='alert']").boundingBox();
      const b = await page
        .getByText(/Recovery unavailable/)
        .locator("xpath=ancestor::*[@role='alert']")
        .boundingBox();
      assert.ok(a && b && (a.y + a.height <= b.y || b.y + b.height <= a.y));
      if (process.env.CMS_SCREENSHOTS)
        await page.screenshot({
          path: process.env.CMS_SCREENSHOTS + "/errors-" + width + ".png",
          animations: "disabled",
        });
    }
    await page.getByRole("button", { name: "Dismiss", exact: true }).click();
    await page.getByRole("button", { name: "Dismiss recovery notice" }).click();
    await page.getByText(/Recovery unavailable/).waitFor({ state: "hidden" });
    await title.fill("Can still edit");
    await page.reload();
    await savedOnly();
    const rejected = page.getByText(/The recovery copy expired or no longer matches/);
    async function stage(value) {
      await enable();
      await title.fill(value);
      await ready.waitFor();
    }
    async function screenshot(name) {
      if (process.env.CMS_SCREENSHOTS)
        await page.screenshot({
          path: process.env.CMS_SCREENSHOTS + "/" + name + ".png",
          animations: "disabled",
        });
    }
    await stage("Offline refresh");
    await page.route(page.url(), (route) => route.abort("internetdisconnected"), { times: 1 });
    await Promise.all([
      page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame()),
      assert.rejects(page.reload(), /ERR_INTERNET_DISCONNECTED/),
    ]);
    await page.waitForLoadState("load");
    await page.reload();
    await page.getByText(/The recovery copy could not be verified/).waitFor();
    await savedOnly();
    await screenshot("recovery-offline");
    await interfaceLanguage(page, true);
    await page.setViewportSize({ width: 320, height: 844 });
    const warning = page.getByText(/Nie udało się zweryfikować kopii/);
    await warning.waitFor();
    assert.ok(await warning.evaluate((el) => el.getBoundingClientRect().right <= innerWidth));
    await screenshot("recovery-offline-pl");
    await page.setViewportSize({ width: 1280, height: 844 });
    await interfaceLanguage(page, false);
    await page.getByRole("button", { name: "Dismiss recovery notice" }).click();
    await stage("Retry after another reload");
    await page.route(keyEndpoint, (route) => route.abort(), { times: 1 });
    await page.reload();
    await failed.waitFor();
    const deadline = JSON.parse(await readCopy()).expiresAt;
    await page.route(keyEndpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });
    await page.reload();
    await failed.waitFor();
    assert.equal(JSON.parse(await readCopy()).expiresAt, deadline);
    await page.reload();
    await prompt.waitFor();
    await prompt.getByRole("button", { name: "Discard" }).click();
    await prompt.waitFor({ state: "hidden" });
    await savedOnly();
    await stage("Discard during outage");
    await page.route(keyEndpoint, () => {}, { times: 1 });
    await page.reload();
    await failed.getByRole("button", { name: "Discard" }).click();
    await failed.waitFor({ state: "hidden" });
    await savedOnly();
    const hidden = await page.context().newPage();
    try {
      await hidden.route(
        keyEndpoint,
        async (route) => {
          const response = await route.fetch();
          const json = await response.json();
          await route.fulfill({ response, json: { ...json, expiresAt: Date.now() + 15000 } });
        },
        { times: 1 },
      );
      await hidden.goto(page.url());
      hidden.on("dialog", allowRefresh);
      const optIn = hidden.getByRole("checkbox", { name: "Recover edits after a refresh" });
      await optIn.click();
      await optIn.and(hidden.locator('[aria-checked="true"]')).waitFor();
      await hidden
        .getByRole("textbox", { name: "Title", exact: true })
        .fill("Expires behind a loading error");
      await hidden.locator('[data-recovery-ready="true"]').first().waitFor();
      await hidden.route(keyEndpoint, (route) => route.fulfill({ status: 503 }), { times: 1 });
      await hidden.route(
        "**/api/cms/edit?view=draft&**",
        (route) => route.fulfill({ status: 503 }),
        { times: 1 },
      );
      await Promise.all([
        hidden.waitForResponse(
          (response) => response.url().endsWith("/auth/recovery-key") && response.status() === 503,
        ),
        hidden.reload(),
      ]);
      await hidden.getByText("Could not load this draft").waitFor();
      assert.ok(await hidden.evaluate((name) => sessionStorage.getItem(name), slot));
      await hidden.waitForFunction((name) => sessionStorage.getItem(name) === null, slot, {
        timeout: 30000,
      });
      const logout = await hidden.request.post(origin + "/api/cms/auth/sign-out", {
        headers: { origin },
        data: {},
      });
      assert.ok(logout.ok());
      await hidden.getByRole("button", { name: "Retry", exact: true }).click();
      await hidden.getByLabel("Password").fill(password);
      await hidden.getByRole("button", { name: "Sign in" }).click();
      await hidden.getByText(/The recovery copy expired or no longer matches/).waitFor();
      await hidden.getByText("Saved version", { exact: true }).first().waitFor();
      assert.equal(
        await hidden.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
        saved,
      );
    } finally {
      await hidden.close();
    }
    await page.reload();
    await savedOnly();
    for (const duringPrompt of [false, true]) {
      await stage("Private edits");
      if (duringPrompt) {
        await page.reload();
        await prompt.waitFor();
      }
      const logout = await page.request.post(origin + "/api/cms/auth/sign-out", {
        headers: { origin },
        data: {},
      });
      assert.ok(logout.ok());
      if (duringPrompt) await prompt.getByRole("button", { name: "Restore" }).click();
      else await page.reload();
      await page.getByLabel("Password").fill(password);
      assert.equal(await readCopy(), null);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page
        .getByText("Your previous sign-in ended. The recovery copy was discarded.", { exact: true })
        .waitFor();
      await savedOnly();
      assert.equal(await page.getByText(/Recovery is off for this sign-in/).count(), 0);
      await screenshot(duringPrompt ? "recovery-revoked-prompt" : "recovery-revoked-reload");
      await page.reload();
      await savedOnly();
      assert.equal(await page.getByText(/Your previous sign-in ended/).count(), 0);
    }
    await stage("Revoked");
    await page.route(keyEndpoint, (route) => route.fulfill({ status: 401 }), { times: 1 });
    await page.reload();
    await rejected.waitFor();
    await savedOnly();
    async function changeTitleField(change) {
      await page.route(
        "**/api/cms/edit",
        async (route) => {
          const response = await route.fetch();
          const json = await response.json();
          Object.assign(json.site.posts.article.title, change);
          await route.fulfill({ response, json });
        },
        { times: 1 },
      );
      await page.reload();
    }
    await stage("Changed required field");
    await changeTitleField({ required: false });
    await rejected.waitFor();
    await savedOnly();
    await page.reload();
    await savedOnly();
    await enable();
    await title.fill("Old login");
    await ready.waitFor();
    async function replaceSession() {
      await page.context().clearCookies();
      const login = await page.request.post(origin + "/api/cms/auth/password", {
        headers: { origin },
        data: { password },
      });
      assert.equal(login.status(), 200);
    }
    await replaceSession();
    await page.reload();
    await rejected.waitFor();
    await savedOnly();
    await enable();
    await title.fill("Changed session during prompt");
    await ready.waitFor();
    await page.reload();
    await prompt.waitFor();
    await replaceSession();
    await prompt.getByRole("button", { name: "Restore" }).click();
    await prompt.waitFor({ state: "hidden" });
    await page.getByText(/belongs to a different sign-in/).waitFor();
    await savedOnly();

    await enable();
    await title.fill("Clear on sign-out");
    await ready.waitFor();
    const unprotected = await page.context().newPage();
    await unprotected.goto(page.url());
    const unchecked = unprotected.getByRole("checkbox", {
      name: "Recover edits after a refresh",
    });
    await unprotected
      .getByRole("textbox", { name: "Title", exact: true })
      .fill("Unsaved without recovery");
    assert.equal(await unchecked.isChecked(), false);
    const remote = await page.context().newPage();
    await remote.goto(origin + "/admin/inbox");
    await remote.getByRole("button", { name: "Account settings" }).click();
    const signOut = remote.getByRole("button", { name: "Sign out" });
    await remote.getByText(/Save your edits in all CMS tabs/).waitFor();
    assert.ok(await signOut.getAttribute("aria-describedby"));
    if (process.env.CMS_SCREENSHOTS)
      await remote.screenshot({
        path: process.env.CMS_SCREENSHOTS + "/sign-out-warning.png",
        animations: "disabled",
      });
    await signOut.click();
    await unprotected.getByLabel("Password").waitFor();
    assert.equal(await unprotected.locator("#cms-field-title").count(), 0);
    await unprotected.close();
    await page.getByLabel("Password").waitFor();
    await remote.close();
    assert.equal(await readCopy(), null);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await savedOnly();
  } finally {
    page.off("dialog", allowRefresh);
  }
}
