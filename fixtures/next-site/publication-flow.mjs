import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

export async function checkPublication(origin, password) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
    const endpoint = origin + "/api/cms/edit";
    const dialog = page.getByRole("alertdialog");
    const button = (name) => page.getByRole("button", { name, exact: true });
    const capture = async (name) => {
      if (process.env.CMS_SCREENSHOTS)
        await page.screenshot({
          path: process.env.CMS_SCREENSHOTS + "/" + name + ".png",
          animations: "disabled",
        });
    };
    async function post(data) {
      const result = await page.request.post(endpoint, { headers: { origin }, data });
      assert.equal(result.status(), 200);
      return result.json();
    }
    const login = await page.request.post(origin + "/api/cms/auth/password", {
      headers: { origin },
      data: { password },
    });
    assert.ok(login.ok());
    const entryId = await post({ operation: "create", kind: "posts", model: "article" });
    const url = origin + "/admin/posts?locale=en&entry=" + entryId;
    async function save(locale, revision, content, path = null) {
      return post({
        operation: "save",
        scope: { entryId, locale },
        revision,
        snapshot: { content, path },
      });
    }
    async function publish(locale, revision) {
      return post({ operation: "publish", scope: { entryId, locale }, revision });
    }
    const credit = await publish(null, await save(null, 0, { credit: "Studio" }));
    const live = await publish(
      "en",
      await save("en", 0, { title: "Old title", body: "Same body" }, "/live-story"),
    );
    await publish("pl", await save("pl", 0, { title: "Artykuł" }, "/artykul"));
    await save(null, credit, { credit: "Editorial team" });
    await save(
      "en",
      live,
      { title: "New title", body: "Same body", related: "entry:" + randomUUID() },
      "/new-story",
    );
    await page.goto(url);
    await page.getByText("Compare translations", { exact: true }).click();
    await page.getByText("Artykuł", { exact: true }).first().waitFor();
    await page.getByText(/Source fields filled: 1 of 1/).waitFor();
    assert.ok(await button("Copy to empty fields").isDisabled());
    await capture("translation");
    await page.getByText("Compare translations", { exact: true }).click();
    const publicLink = page.getByRole("link", { name: "View live page" });
    await publicLink.waitFor();
    assert.equal(await publicLink.getAttribute("href"), origin + "/en/live-story");
    const pathInput = page.getByRole("textbox", { name: "Path", exact: true });
    for (const [path, expected] of [
      ["story", "Set a URL to publish"],
      ["/new-story/", "/en/new-story"],
    ]) {
      await pathInput.fill(path);
      await page.getByRole("tab", { name: /^SEO/ }).click();
      await page.locator("#cms-edit-page-url").getByText(expected, { exact: true }).waitFor();
      await page.getByRole("tab", { name: /^Content/ }).click();
    }
    await pathInput.fill("/new-story");
    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await page.getByText(/Preview uses published shared fields/).waitFor();
    const preview = page.frameLocator('iframe[title="Page preview"]');
    await preview.getByText("New title", { exact: true }).waitFor();
    await preview.getByText("Studio", { exact: true }).waitFor();
    assert.equal(await preview.getByText("Editorial team", { exact: true }).count(), 0);
    await capture("preview");
    await page.getByRole("tab", { name: "Content", exact: true }).click();
    const title = page.getByRole("textbox", { name: "Title", exact: true });
    await title.fill("   ");
    await page.getByRole("button", { name: /Title.*Required to publish/ }).click();
    await page.waitForFunction(() => document.activeElement?.id === "cms-field-title");
    await button("Publish").click();
    assert.equal(await dialog.count(), 0);
    await page.waitForFunction(() => document.activeElement?.id === "cms-field-title");
    await capture("readiness");
    await title.fill("New title");
    await page.route(
      "**/api/cms/edit?view=publication&**",
      (route) => route.fulfill({ status: 503, json: {} }),
      { times: 1 },
    );
    await button("Publish").click();
    const confirm = dialog.getByRole("button", { name: "Publish", exact: true });
    await dialog.getByRole("button", { name: "Retry" }).waitFor();
    assert.ok(await confirm.isDisabled());
    await dialog.getByRole("button", { name: "Retry" }).click();
    await dialog.getByText("Changes since publication").waitFor();
    await dialog.getByText("Title", { exact: true }).waitFor();
    await dialog.getByText("Related page", { exact: true }).waitFor();
    assert.equal(await dialog.getByText("Body", { exact: true }).count(), 0);
    await dialog.getByText("/en/live-story", { exact: true }).waitFor();
    await dialog.getByText("/en/new-story", { exact: true }).waitFor();
    await dialog.getByText(/Unpublished shared edits/).waitFor();
    await capture("publication");
    await page.setViewportSize({ width: 320, height: 740 });
    await page.emulateMedia({ colorScheme: "dark" });
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await capture("publication-mobile");
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.emulateMedia({ colorScheme: "light" });
    await dialog.getByRole("button", { name: /Related page.*English/ }).click();
    await page.waitForFunction(() => document.activeElement?.id === "cms-field-related");
    await button("Publish").click();
    await confirm.click();
    await page.getByText("Published in English", { exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('a[href$="/en/new-story"]'));
    assert.equal(await publicLink.getAttribute("href"), origin + "/en/new-story");
    const published = await (await fetch(origin + "/en/new-story")).text();
    assert.ok(published.includes("New title") && published.includes("Studio"));
    assert.ok(!published.includes("Editorial team"));
    await button("Publish shared fields").click();
    await dialog.getByText("Live translations affected: Polish, English").waitFor();
    await dialog.getByText("Credit", { exact: true }).waitFor();
    await capture("shared");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await button("Account settings").click();
    await page.getByRole("combobox", { name: "Interface language" }).click();
    await page.getByRole("option", { name: "Polish", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 320, height: 740 });
    await button("Opublikuj wspólne pola").click();
    await dialog.getByText("Źródło", { exact: true }).waitFor();
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await capture("shared-pl");
    await dialog.getByRole("button", { name: "Opublikuj", exact: true }).click();
    await page
      .getByText("Opublikowano pola wspólne we wszystkich opublikowanych tłumaczeniach", {
        exact: true,
      })
      .waitFor();
    for (const path of ["/en/new-story", "/artykul"])
      assert.ok((await (await fetch(origin + path)).text()).includes("Editorial team"));
    await page.goto(origin + "/admin/posts?locale=pl&entry=" + entryId);
    await page.getByText("Porównaj tłumaczenia", { exact: true }).click();
    await page.getByText(/Treść źródłowa zmieniła się/).waitFor();
    await button("Skopiuj do pustych pól").click();
    assert.equal(await page.locator("#cms-field-title").inputValue(), "Artykuł");
    assert.equal(await page.locator("#cms-field-path").inputValue(), "/artykul");
    assert.equal(await page.locator("#cms-field-credit").inputValue(), "Editorial team");
    await page.getByText(/Wypełnione pola: 3 z 3/).waitFor();
    await capture("translation-pl");
    const result = await page.request.get(
      endpoint + "?view=draft&entryId=" + entryId + "&locale=pl",
    );
    assert.equal((await result.json()).content.body, undefined);
  } finally {
    await browser.close();
  }
}
