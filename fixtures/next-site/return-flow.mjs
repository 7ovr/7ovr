import assert from "node:assert/strict";
import { chromium } from "playwright";

export function resumeTab(page) {
  return page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
}

export async function checkReturns(origin, password, entryId) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const endpoint = "/api/cms/auth/get-session";
    const request = async (action, data = {}) => {
      const result = await page.request.post(origin + "/api/cms/auth/" + action, {
        headers: { origin },
        data,
      });
      assert.ok(result.ok());
    };
    const signIn = () => request("password", { password });
    const resume = () => resumeTab(page);
    const workspace = page.locator(".ovr-workspace");
    const passwordInput = page.getByLabel("Password", { exact: true });
    await signIn();
    await page.goto(origin + "/admin/inbox");
    await page.getByRole("searchbox").waitFor();
    let checks = 0;
    page.on("request", (r) => {
      if (r.url().endsWith(endpoint)) checks++;
    });
    await page.route("**" + endpoint, (route) => route.abort(), { times: 1 });
    await resume();
    await page.getByText("Could not check your session.").waitFor();
    assert.equal(await workspace.isVisible(), false);
    assert.equal(checks, 1);
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await workspace.waitFor();
    await request("sign-out");
    await resume();
    await passwordInput.waitFor();
    assert.equal(await workspace.count(), 0);

    await signIn();
    const url = origin + "/admin/posts?locale=en&entry=" + entryId;
    await page.goto(url);
    const title = page.locator("#cms-field-title:enabled");
    await title.waitFor();
    const saved = await title.inputValue();
    await title.fill("Pending after expiry");
    async function expireWithDialog(dialog, replace = false) {
      await dialog.waitFor();
      await request("sign-out");
      if (replace) await signIn();
      await resume();
      await page.locator("#cms-password").waitFor();
      assert.equal(await dialog.count(), 0);
      assert.equal(await page.locator("#cms-field-title").count(), 0);
      await passwordInput.fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      if (!(await title.isVisible()))
        await page
          .getByRole("navigation", { name: "Content sections" })
          .getByRole("button", { name: /^General/ })
          .click();
      await title.waitFor();
      assert.equal(await title.inputValue(), "Pending after expiry");
    }
    await page.getByRole("button", { name: "Find field" }).click();
    await expireWithDialog(page.getByRole("dialog", { name: "Find field" }));
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expireWithDialog(page.getByRole("alertdialog"), true);
    const section = (name) =>
      page
        .getByRole("navigation", { name: "Content sections" })
        .getByRole("button", { name, exact: true });
    await section("Story").click();
    await page.getByRole("button", { name: "Image library", exact: true }).click();
    await expireWithDialog(page.getByRole("dialog", { name: "Image library" }));

    const toggle = page.getByRole("checkbox", { name: "Recover edits after a refresh" });
    await toggle.click();
    await page.getByText(/Latest edits ready for recovery/).waitFor();
    const ready = page.getByText(/Latest edits ready for recovery/);
    await title.fill("Previously protected");
    await ready.waitFor();
    await page.evaluate(() => {
      crypto.subtle.encrypt = () => new Promise(() => {});
    });
    await title.fill("Still preparing");
    await page.getByText("Preparing a recovery copy. Wait before refreshing.").waitFor();
    assert.equal(await ready.count(), 0);
    page.on("dialog", (dialog) => dialog.accept());
    await page.reload();
    await title.waitFor();
    assert.equal(await title.inputValue(), saved);
    assert.equal(await page.getByText("Restore unsaved changes?").count(), 0);
    await toggle.click();
    await title.fill("Ready to restore");
    await ready.waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Restore", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector("#cms-field-title:enabled")?.value === "Ready to restore",
    );
    if (process.env.CMS_SCREENSHOTS)
      await page.screenshot({ path: process.env.CMS_SCREENSHOTS + "/recovery-ready.png" });
  } finally {
    await browser.close();
  }
}
