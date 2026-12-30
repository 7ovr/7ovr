import assert from "node:assert/strict";
import { chromium } from "playwright";

async function checkSavedTheme(browser, origin, storageState) {
  for (const [colorScheme, theme] of [
    ["light", "dark"],
    ["dark", "light"],
  ]) {
    const context = await browser.newContext({ colorScheme, storageState });
    context.setDefaultTimeout(20000);
    await context.addInitScript((saved) => {
      localStorage.setItem("7ovr-cms-theme", saved);
      const canvas = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
      const shade = (element) => {
        canvas.fillStyle = getComputedStyle(element).backgroundColor;
        canvas.fillRect(0, 0, 1, 1);
        return canvas.getImageData(0, 0, 1, 1).data[0] > 127 ? "light" : "dark";
      };
      window.shades = new Set();
      window.fallbacks = 0;
      const watch = () => {
        const root = document.querySelector(".ovr-root");
        if (root) {
          if (root.textContent === "7Ovr") window.fallbacks++;
          for (const element of [document.documentElement, root]) window.shades.add(shade(element));
        }
        requestAnimationFrame(watch);
      };
      watch();
    }, theme);
    await context.route("**/_next/static/**/*.js*", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    for (const [path, name] of [
      ["posts", "Posts"],
      ["inbox", "Inbox"],
      ["analytics", "Analytics"],
    ]) {
      await page.goto(origin + "/admin/" + path);
      await page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
      const { shades, fallbacks, left } = await page.evaluate(() => ({
        shades: [...window.shades],
        fallbacks: window.fallbacks,
        left: document.querySelectorAll('meta[name="ovr-theme"]').length,
      }));
      assert.ok(fallbacks > 0, "The loading screen was never painted");
      assert.deepEqual(shades, [theme], path + " flashes before the saved theme applies");
      assert.equal(left, 0);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
}

export async function checkSwitches(origin, password, entryId) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ colorScheme: "light" });
    context.setDefaultTimeout(20000);
    const signIn = async () => {
      const login = await context.request.post(origin + "/api/cms/auth/password", {
        headers: { origin },
        data: { password },
      });
      assert.equal(login.status(), 200);
    };
    await signIn();
    await checkSavedTheme(browser, origin, await context.storageState());
    const page = await context.newPage();
    let documents = 0;
    page.on("load", () => documents++);
    const heading = (name) => page.getByRole("heading", { level: 1, name, exact: true }).waitFor();
    const link = (name) =>
      page.locator(".ovr-workspace > aside").getByRole("link", { name: new RegExp("^" + name) });
    const path = () => new URL(page.url()).pathname;
    const sidebarStays = () =>
      page.evaluate(() => {
        window.gaps = 0;
        const watch = () => {
          const asides = Array.from(document.querySelectorAll(".ovr-workspace > aside"));
          if (!asides.some((aside) => aside.checkVisibility({ visibilityProperty: true })))
            window.gaps++;
          if (window.gaps !== undefined) requestAnimationFrame(watch);
        };
        watch();
      });
    await page.goto(origin + "/admin/posts");
    await heading("Posts");

    await sidebarStays();
    const gate = Promise.withResolvers();
    await page.route(
      "**/api/cms/auth/get-session",
      async (route) => {
        await gate.promise;
        await route.continue();
      },
      { times: 1 },
    );
    const answered = page.waitForResponse((response) => response.url().includes("/api/crm/inbox"));
    const checked = page.waitForRequest("**/api/cms/auth/get-session");
    await link("Inbox").click();
    await Promise.all([answered, checked]);
    await link("Inbox").and(page.locator('[aria-current="page"]')).waitFor();
    assert.equal(await page.getByRole("heading", { level: 1 }).count(), 0);
    await page.waitForFunction(() => !document.querySelector("tbody"));
    gate.resolve();
    await heading("Inbox");
    await link("Analytics").click();
    await heading("Analytics");
    assert.equal(path(), "/admin/analytics");
    await page.waitForFunction(() => document.activeElement?.getAttribute("tabindex") === "-1");
    await link("Pages").click();
    await heading("Pages");
    await page.goBack();
    await heading("Analytics");
    await link("Services").click();
    await heading("Services");
    assert.equal(path(), "/admin/collections");
    await link("Services").and(page.locator('[aria-current="page"]')).waitFor();
    await page.goBack();
    await heading("Analytics");
    await page.goBack();
    await heading("Inbox");
    await page.goForward();
    await heading("Analytics");
    assert.equal(path(), "/admin/analytics");
    assert.equal(await page.evaluate(() => window.gaps), 0);
    assert.equal(documents, 1);

    await page.goto(origin + "/admin/analytics");
    await heading("Analytics");
    await link("Posts").click();
    await heading("Posts");
    await page.locator("tbody tr").first().waitFor();
    await page.goto(origin + "/admin/inbox");
    await heading("Inbox");
    await link("Posts").click();
    await heading("Posts");
    await page.evaluate((id) => {
      const url = new URL(location.href);
      url.searchParams.set("entry", id);
      history.pushState(history.state, "", url);
      dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    }, entryId);
    const title = page.locator("#cms-field-title:enabled");
    await title.waitFor();
    await title.fill("Unsaved while switching");
    const discard = page.getByRole("alertdialog");
    await link("Inbox").click();
    await discard.waitFor();
    assert.match(page.url(), /entry=/);
    await discard.getByRole("button", { name: "Keep editing" }).click();
    assert.equal(await title.inputValue(), "Unsaved while switching");
    await page.evaluate(() => history.go(-2));
    await discard.waitFor();
    assert.match(page.url(), /entry=/);
    await discard.getByRole("button", { name: "Keep editing" }).click();
    assert.equal(await title.inputValue(), "Unsaved while switching");
    await link("Inbox").click();
    await discard.getByRole("button", { name: "Discard changes" }).click();
    await heading("Inbox");
    assert.equal(path(), "/admin/inbox");

    const ended = await context.request.post(origin + "/api/cms/auth/sign-out", {
      headers: { origin },
      data: {},
    });
    assert.ok(ended.ok());
    await link("Analytics").click();
    await page.getByLabel("Password").waitFor();
    assert.equal(await page.locator(".ovr-workspace:visible").count(), 0);
    await page.waitForFunction(() => !document.querySelector("tbody"));
  } finally {
    await browser.close();
  }
}
