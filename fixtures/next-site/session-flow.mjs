import assert from "node:assert/strict";
import { resumeTab } from "./return-flow.mjs";
import { chromium } from "playwright";

export async function checkSignOut(origin, password, entryId) {
  const browser = await chromium.launch();
  const address = "session-fixture@example.test";
  const message = "Synthetic session test";
  try {
    const context = await browser.newContext();
    context.setDefaultTimeout(20000);
    const form = await context.newPage();
    await form.goto(origin + "/contact");
    await form.getByLabel("Email").fill(address);
    await form.getByLabel("Message").fill(message);
    await form.getByRole("button", { name: "Send", exact: true }).click();
    await form.getByRole("heading", { name: "Thanks" }).waitFor();
    await form.close();
    async function signIn() {
      const login = await context.request.post(origin + "/api/cms/auth/password", {
        headers: { origin },
        data: { password },
      });
      assert.equal(login.status(), 200);
    }
    const open = async (path, init, checking = false) => {
      const tab = await context.newPage();
      if (init) await init(tab);
      await tab.goto(origin + "/admin/" + path);
      if (checking) await tab.getByText("Checking your session…", { exact: true }).waitFor();
      else await tab.getByRole("button", { name: "Account settings" }).waitFor();
      return tab;
    };
    async function signOut(tab) {
      await tab.getByRole("button", { name: "Account settings" }).click();
      await tab.getByText(/Save your edits in all CMS tabs/).waitFor();
      await tab.getByRole("button", { name: "Sign out", exact: true }).click();
    }
    async function flush(tab) {
      await tab.bringToFront();
      await tab.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
    }
    for (const recovery of [false, true]) {
      for (const source of ["pages", "inbox", "analytics"]) {
        await signIn();
        const cms = await open("posts?locale=en&entry=" + entryId, async (tab) => {
          if (!recovery)
            await tab.route("**/api/cms/edit", async (route) => {
              const response = await route.fetch();
              const catalog = await response.json();
              delete catalog.draftRecovery;
              await route.fulfill({ response, json: catalog });
            });
        });
        const title = cms.getByRole("textbox", { name: "Title", exact: true });
        await title.fill("Pending edit");
        assert.equal(
          await cms.getByRole("checkbox", { name: "Recover edits after a refresh" }).count(),
          Number(recovery),
        );
        const inbox = await open("inbox", async (tab) => {
          if (!recovery)
            await tab.addInitScript(() => {
              window.BroadcastChannel = undefined;
            });
        });
        await inbox.getByRole("button", { name: address, exact: true }).click();
        await inbox.getByText(message, { exact: true }).waitFor();
        const stats = await open("analytics");
        const remote = await open(source);
        const tabs = [cms, inbox, stats, remote];
        const gate = Promise.withResolvers();
        let downloads = 0;
        const settled = Promise.withResolvers();
        if (source === "pages") {
          const extra = await open("inbox");
          tabs.push(extra);
          extra.on("download", () => downloads++);
          const started = Promise.withResolvers();
          await extra.route(
            "**/api/crm/inbox",
            async (route) => {
              const response = await route.fetch();
              started.resolve(response.status());
              await gate.promise;
              await route.fulfill({ response }).catch(() => {});
              settled.resolve();
            },
            { times: 1 },
          );
          await extra.getByRole("button", { name: "Export CSV" }).click();
          await extra.getByRole("button", { name: "Download CSV" }).click();
          assert.equal(await started.promise, 200);
        }
        try {
          await signOut(remote);
          await Promise.all(
            tabs.map((tab) => tab.getByLabel("Password", { exact: true }).waitFor()),
          );
          assert.equal(await title.count(), 0);
          assert.equal(await inbox.getByText(message, { exact: true }).count(), 0);
          assert.equal(await stats.locator(".ovr-workspace").count(), 0);
          for (const tab of tabs) assert.equal(await tab.getByRole("dialog").count(), 0);
        } finally {
          gate.resolve();
        }
        for (const api of ["cms/edit", "crm/inbox", "analytics/stats"])
          assert.equal((await context.request.get(origin + "/api/" + api)).status(), 401);
        if (source === "pages") {
          await settled.promise;
          await flush(tabs.at(-1));
        }
        assert.equal(downloads, 0);
        await Promise.all(tabs.map((tab) => tab.close()));
      }
    }
    await signIn();
    const delayed = await open("inbox");
    const remote = await open("pages");
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    await delayed.route(
      "**/api/crm/inbox?folder=**",
      async (route) => {
        const response = await route.fetch();
        started.resolve(response.status());
        await gate.promise;
        await route.fulfill({ response }).catch(() => {});
      },
      { times: 1 },
    );
    await delayed.getByRole("button", { name: "Refresh", exact: true }).click();
    assert.equal(await started.promise, 200);
    await signOut(remote);
    await delayed.getByLabel("Password").waitFor();
    gate.resolve();
    await flush(delayed);
    assert.equal(await delayed.getByText(address, { exact: true }).count(), 0);
    await delayed.getByLabel("Password").waitFor();
    await Promise.all([delayed.close(), remote.close()]);
    async function revoke() {
      const result = await context.request.post(origin + "/api/cms/auth/sign-out", {
        headers: { origin },
        data: {},
      });
      assert.ok(result.ok());
    }
    for (const [path, api] of [
      ["pages", "/api/cms/edit"],
      ["inbox", "/api/crm/inbox"],
      ["analytics", "/api/analytics/stats"],
    ]) {
      await signIn();
      let reads = 0;
      const releaseCheck = Promise.withResolvers();
      const tab = await open(
        path,
        async (tab) => {
          await tab.route(
            "**/api/cms/auth/get-session",
            async (route) => {
              await releaseCheck.promise;
              await route.abort().catch(() => {});
            },
            { times: 1 },
          );
          await tab.addInitScript(() => {
            window.BroadcastChannel = undefined;
          });
          tab.on("request", (request) => {
            if (new URL(request.url()).pathname === api && request.method() === "GET") reads++;
          });
          await tab.route(
            (url) => url.pathname === api,
            async (route) => {
              const response = await route.fetch();
              assert.equal(response.status(), 200);
              await revoke();
              await tab.evaluate(() =>
                localStorage.setItem("7ovr:cms:sign-out", crypto.randomUUID()),
              );
              await route.fulfill({ response });
            },
            { times: 1 },
          );
        },
        true,
      );
      try {
        assert.equal(await tab.locator(".ovr-workspace").isVisible(), false);
        await tab.evaluate(() => {
          const key = "7ovr:cms:sign-out";
          const newValue = localStorage.getItem(key);
          window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
          window.dispatchEvent(new Event("focus"));
        });
        await tab.getByLabel("Password").waitFor();
      } finally {
        releaseCheck.resolve();
      }
      assert.equal(await tab.locator(".ovr-workspace").count(), 0);
      assert.equal(reads, 2, path);
      await tab.route(
        "**/api/cms/auth/password",
        async (route) => {
          const response = await route.fetch();
          assert.equal(response.status(), 200);
          await context.clearCookies();
          await route.fulfill({ status: 200, json: await response.json() });
        },
        { times: 1 },
      );
      await tab.getByLabel("Password").fill(password);
      await tab.getByRole("button", { name: "Sign in" }).click();
      await tab.getByText("Could not start a session. Check that cookies are allowed.").waitFor();
      assert.equal(await tab.getByLabel("Password").getAttribute("aria-invalid"), null);
      await tab.close();
    }

    await signIn();
    const fallback = await open("inbox", async (tab) => {
      await tab.addInitScript(() => {
        window.BroadcastChannel = undefined;
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("Blocked", "SecurityError");
          },
        });
      });
    });
    const resume = () => resumeTab(fallback);
    const record = fallback.getByRole("button", { name: address, exact: true });
    await record.waitFor();
    await fallback.route("**/api/cms/auth/get-session", (route) => route.abort(), { times: 1 });
    await resume();
    await fallback.getByText("Could not check your session.").waitFor();
    assert.equal(await record.isVisible(), false);
    await fallback.getByRole("button", { name: "Retry" }).click();
    await record.waitFor();
    await fallback.getByRole("button", { name: "Export CSV" }).click();
    const download = fallback.getByRole("button", { name: "Download CSV" });
    await download.focus();
    async function checkWhileOpen(start, fail) {
      const release = Promise.withResolvers();
      await fallback.route(
        "**/api/cms/auth/get-session",
        async (route) => {
          await release.promise;
          if (fail) await route.abort();
          else await route.continue();
        },
        { times: 1 },
      );
      try {
        await start();
        await fallback.waitForFunction(
          () => document.activeElement?.getAttribute("role") === "alertdialog",
        );
        await fallback.keyboard.press("Escape");
      } finally {
        release.resolve();
      }
    }
    await checkWhileOpen(resume, true);
    const failure = fallback.getByRole("alertdialog", { name: "Could not check your session." });
    const retry = failure.getByRole("button", { name: "Retry" });
    await retry.waitFor();
    assert.equal(await download.isVisible(), false);
    await fallback.waitForFunction(() => document.activeElement?.textContent === "Retry");
    await checkWhileOpen(() => fallback.keyboard.press("Enter"), false);
    await download.waitFor();
    await fallback.waitForFunction(() => document.activeElement?.textContent === "Download CSV");
    await fallback.keyboard.press("Escape");
    await record.waitFor();
    await revoke();
    await resume();
    await fallback.getByLabel("Password").waitFor();
    assert.equal(await record.count(), 0);
    await fallback.close();

    await signIn();
    const history = await open("inbox");
    await history.getByRole("button", { name: address, exact: true }).click();
    await history.getByText(message, { exact: true }).waitFor();
    await revoke();
    await history.goBack();
    await history.getByText("Your session ended. Sign in again to continue.").waitFor();
    assert.equal(await history.getByLabel("Password").getAttribute("aria-invalid"), null);
    await history.getByLabel("Password").fill("invalid");
    await history.getByRole("button", { name: "Sign in" }).click();
    await history.getByText("Incorrect password.").waitFor();
    await history.getByRole("combobox", { name: "Interface language" }).click();
    await history.getByRole("option", { name: "Polish", exact: true }).click();
    await history.getByText("Nieprawidłowe hasło.").waitFor();
    assert.equal(
      await history.getByLabel("Hasło", { exact: true }).getAttribute("aria-invalid"),
      "true",
    );
    await context.close();
  } finally {
    await browser.close();
  }
}
