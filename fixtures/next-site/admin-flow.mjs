import assert from "node:assert/strict";
import { chromium } from "playwright";

export async function checkAdmin(origin, password, publishWithRefreshFailure) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    await page.goto(origin + "/contact");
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
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("Password is required.", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("Password").evaluate((el) => el === document.activeElement),
      true,
    );
    await page.getByRole("combobox", { name: "Interface language" }).click();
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
    await page.locator('main.cms-root[data-ovr-theme="dark"]').waitFor();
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
    const inbox = page.getByRole("link", { name: /Inbox/ });
    await inbox.getByText("1", { exact: true }).waitFor();
    await inbox.click();
    await page.getByRole("heading", { name: "Inbox" }).waitFor();
    const search = page.getByRole("searchbox");
    await search.fill("missing");
    await search.press("Enter");
    await page.getByText("No matching submissions").waitFor();
    await search.fill("CONSULTATION");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("button", { name: /reader@example.test/ }).click();
    await page.getByText(message, { exact: true }).waitFor();
    assert.equal(await page.locator("dd strong").count(), 0);
    await page.getByRole("button", { name: "Archive", exact: true }).click();
    await page.getByText("No matching submissions").waitFor();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await page.getByText("No submissions").waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Archived", exact: true }).click();
    await page.getByRole("button", { name: /reader@example.test/ }).click();
    await page.getByText(message, { exact: true }).waitFor();
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Delete permanently" }).click();
    await page.getByText("No submissions").waitFor();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByRole("link", { name: "Content", exact: true }).click();
    await page.getByRole("heading", { name: "Pages", exact: true }).waitFor();
    assert.deepEqual(passwordRequests, ["POST"]);
    const collections = page.getByRole("navigation", { name: "Collections" });
    const shellWidth = () =>
      page.locator("main.cms-root:visible").evaluate((el) => el.getBoundingClientRect().width);
    const listWidth = await shellWidth();
    assert.equal(
      await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter),
      "auto",
    );
    assert.equal(await page.getByRole("button", { name: /^Create/i }).count(), 0);
    await collections.getByRole("link", { name: "Posts", exact: true }).click();
    await page.route("**/api/cms/edit?view=draft&**", (route) => route.fulfill({ status: 503 }), {
      times: 1,
    });
    await page.getByRole("button", { name: "Create Post" }).click();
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
    const picker = page.getByRole("combobox", { name: "Section", exact: true });
    await picker.click();
    await page.getByRole("option", { name: "Story", exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByLabel("Body", { exact: true }).fill("A field in another section");
    const sources = page.getByRole("group", { name: "Sources", exact: true });
    const addSource = sources.getByRole("button", { name: "Add item" });
    for (const [index, name] of ["Interview", "Survey"].entries()) {
      await addSource.click();
      const row = sources.locator("details").nth(index);
      await row.locator("summary").click();
      await row.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    }
    assert.ok(await addSource.isDisabled());
    await sources.locator("details").last().getByRole("button", { name: "Move up" }).click();
    assert.deepEqual(await sources.locator("summary").allTextContents(), ["Survey", "Interview"]);
    await sources.locator("details").last().getByRole("button", { name: "Remove" }).click();
    assert.deepEqual(await sources.locator("summary").allTextContents(), ["Survey"]);
    const upload = page.locator("input[type=file]");
    async function uploadImage(name, base64) {
      const response = page.waitForResponse((r) => r.url().includes("operation=upload"));
      await upload.setInputFiles({
        name,
        mimeType: "image/png",
        buffer: Buffer.from(base64, "base64"),
      });
      assert.equal((await response).status(), 200);
    }
    await uploadImage(
      "cover.png",
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWP4z8CAFWEXHbQSACj/P8FTKqelAAAAAElFTkSuQmCC",
    );
    await page.getByLabel("Alt text", { exact: true }).fill("First cover");
    await page.getByRole("checkbox", { name: "Decorative image" }).check();
    await uploadImage(
      "replacement.png",
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWNgYPiPAw0pCQCpcD/B+Cvn4QAAAABJRU5ErkJggg==",
    );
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
      .getByRole("button", { name: "Publish", exact: true })
      .click();
    await page.getByText("Shared fields published to every language", { exact: true }).waitFor();
    const tabs = page.getByRole("tablist", { name: "Document views" });
    await tabs.getByRole("tab", { name: /^SEO\b/ }).click();
    const snippet = page.getByRole("region", { name: "Search result preview" });
    await snippet.getByText("From the editor", { exact: true }).waitFor();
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
    await page.reload();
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
    assert.ok(published.includes("<title>Editor news</title>"));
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
    await page.getByRole("button", { name: "Version 2", exact: true }).waitFor();
    await page.getByText("This version matches your current draft.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Polish", exact: true }).click();
    const comparison = page.getByRole("region", { name: "Restore preview" });
    const restore = comparison.getByRole("button", { name: "Restore", exact: true });
    await comparison
      .getByText("This version matches your current draft.", { exact: true })
      .waitFor();
    assert.ok(await restore.isDisabled());
    const versions = page.getByRole("navigation", { name: "Publication history" });
    const earlier = versions.getByRole("button", { name: "Version 2", exact: true });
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
    await page.getByRole("option", { name: /English/ }).click();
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
    assert.deepEqual(await page.getByRole("columnheader").allTextContents(), [
      "Title",
      "Languages",
      "Publication",
      "Actions",
    ]);
    await row.getByRole("button", { name: "English draft", exact: true }).click();
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Draft across login");
    await context.clearCookies();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("textbox", { name: "Title", exact: true }).waitFor();
    assert.equal(
      await page.getByRole("textbox", { name: "Title", exact: true }).inputValue(),
      "Draft across login",
    );
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("Draft saved", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Account settings" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByLabel("Password").waitFor();
    await page.goto(origin + "/admin/inbox");
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByText("No submissions").waitFor();
    assert.equal((await context.request.get(origin + "/api/cms/edit")).status(), 200);
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByLabel("Password").waitFor();
    assert.equal((await context.request.get(origin + "/api/cms/edit")).status(), 401);
  } finally {
    await browser.close();
  }
}
