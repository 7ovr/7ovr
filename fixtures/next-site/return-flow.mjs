import assert from "node:assert/strict";
import { chromium } from "playwright";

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
    const resume = () =>
      page.evaluate(() => {
        window.dispatchEvent(new Event("blur"));
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("focus"));
      });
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
    await request("sign-out");
    await resume();
    await passwordInput.fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await title.waitFor();
    assert.equal(await title.inputValue(), "Pending after expiry");
    await request("sign-out");
    await signIn();
    await resume();
    await page.waitForFunction(
      (value) => document.querySelector("#cms-field-title:enabled")?.value === value,
      saved,
    );

    const toggle = page.getByRole("checkbox", { name: "Recover edits after a refresh" });
    await toggle.click();
    await page.getByText(/Recovery on for this tab/).waitFor();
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
