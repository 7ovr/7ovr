import assert from "node:assert/strict";
import { chromium } from "playwright";

export async function checkAnalytics(origin, password, screenshots, history) {
  const browser = await chromium.launch({ headless: true });
  try {
    const userAgent = (
      await browser.newContext().then(async (probe) => {
        const page = await probe.newPage();
        const value = await page.evaluate(() => navigator.userAgent);
        await probe.close();
        return value;
      })
    ).replace("HeadlessChrome", "Chrome");
    const context = await browser.newContext({ userAgent });
    context.setDefaultTimeout(15000);
    const page = await context.newPage();
    const views = [];
    const consent = [];
    const unread = [];
    const referrers = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/analytics/")) referrers.push(request.headers().referer);
      if (url.pathname === "/api/analytics/view") views.push(JSON.parse(request.postData()).path);
      if (url.pathname === "/api/analytics/consent") consent.push(request.method());
      if (url.searchParams.get("view") === "unread") unread.push(url.pathname);
    });
    const soft = async (name, counted) => {
      await page.evaluate(() => (window.softNavigation = true));
      const link = page.getByRole("navigation").getByRole("link", { name, exact: true });
      const href = await link.getAttribute("href");
      const sent =
        counted &&
        page.waitForResponse((response) => response.url().endsWith("/api/analytics/view"));
      await link.click();
      await page.waitForURL((url) => url.pathname + url.search === href);
      await sent;
      assert.equal(await page.evaluate(() => window.softNavigation), true, "soft " + href);
    };
    await page.goto(origin + "/");
    const panel = page.getByRole("region", { name: "Statystyki odwiedzin" });
    await panel.waitFor();
    assert.equal(await panel.getAttribute("data-position"), "bottom-right");
    const settings = page.getByRole("button", { name: "Ustawienia statystyk" });
    assert.equal(await panel.locator(".ovr-consent-active").count(), 0);
    assert.equal(await panel.locator("a.privacy-link").count(), 1);
    async function checkPolicy(region, href, heading) {
      assert.equal(await region.locator("a.privacy-link").getAttribute("href"), href);
      const response = await context.request.get(origin + href);
      assert.equal(response.status(), 200);
      assert.ok((await response.text()).includes(heading));
      assert.ok(
        await region
          .locator("button.choice")
          .evaluateAll(
            (buttons) =>
              buttons.length === 2 && buttons.every((button) => button.offsetHeight >= 44),
          ),
      );
    }
    await checkPolicy(panel, "/privacy", "Polityka prywatności");
    await settings.click();
    await panel.getByRole("button", { name: "Zamknij" }).waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.classList.contains("settings-button"));
    assert.deepEqual(consent, []);
    await settings.click();
    await panel.waitFor();
    const allow = panel.getByRole("button", { name: "Zezwól" });
    const decline = panel.getByRole("button", { name: "Odrzuć" });
    const [allowBox, declineBox] = [await allow.boundingBox(), await decline.boundingBox()];
    assert.equal(Math.round(allowBox.height), Math.round(declineBox.height));
    assert.ok(Math.abs(allowBox.width - declineBox.width) < 1);
    assert.equal(
      await allow.evaluate((el) => getComputedStyle(el).backgroundColor),
      await decline.evaluate((el) => getComputedStyle(el).backgroundColor),
    );
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [360, 740],
    ]) {
      await page.setViewportSize({ width, height });
      for (const choice of [decline, allow]) {
        await choice.focus();
        const box = await choice.boundingBox();
        assert.ok(
          box &&
            box.x >= 0 &&
            box.y >= 0 &&
            box.x + box.width <= width &&
            box.y + box.height <= height,
        );
      }
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    assert.deepEqual(views, []);
    assert.deepEqual(
      (await context.cookies()).filter((cookie) => cookie.name.includes("analytics")),
      [],
    );
    await allow.click();
    await panel.waitFor({ state: "hidden" });
    await page.waitForFunction(() =>
      performance.getEntriesByType("resource").some((e) => e.name.endsWith("/api/analytics/view")),
    );
    const [visitor] = (await context.cookies()).filter(
      (cookie) => cookie.name === "7ovr-analytics",
    );
    assert.ok(visitor.httpOnly);
    assert.equal(visitor.sameSite, "Lax");
    assert.equal(visitor.path, "/");
    assert.ok(visitor.expires * 1000 > Date.now() + 364 * 86400000);
    assert.equal(
      await page
        .evaluate(() => localStorage.getItem("7ovr-analytics-consent"))
        .then((v) => JSON.parse(v).decision),
      "granted",
    );
    const counted = (navigate) =>
      Promise.all([
        page.waitForResponse((response) => response.url().endsWith("/api/analytics/view")),
        navigate(),
      ]);
    await counted(() => page.goto(origin + "/en?utm_source=newsletter#top"));
    await page.evaluate(() => {
      location.hash = "later";
      history.pushState(null, "", "/en?page=2");
    });
    await counted(() => page.goto(origin + "/wpis"));
    await counted(() => page.goBack());
    assert.equal(page.url(), origin + "/en?page=2");
    await page.goto(origin + "/blog");
    await page.goto(origin + "/admin");
    await counted(() => page.goto(origin + "/"));
    assert.deepEqual(views, ["/", "/en", "/wpis", "/en", "/"]);
    await soft("English", true);
    await soft("News", false);
    await soft("English", true);
    await soft("English tab", false);
    await soft("Start", true);
    assert.deepEqual(views, ["/", "/en", "/wpis", "/en", "/", "/en", "/en", "/"]);
    await page.getByRole("button", { name: "Ustawienia statystyk" }).click();
    await panel.waitFor();
    assert.equal(await panel.evaluate((el) => el === document.activeElement), true);
    assert.equal(await allow.getAttribute("aria-pressed"), "true");
    assert.equal(await allow.locator(".ovr-consent-active").textContent(), "Aktywne");
    assert.equal(await decline.locator(".ovr-consent-active").count(), 0);
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Ustawienia statystyk" }).click();
    const [withdrawal] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/analytics/consent") &&
          response.request().method() === "DELETE",
      ),
      decline.click(),
    ]);
    assert.ok(withdrawal.ok());
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem("7ovr-analytics-consent"))?.pending === false,
    );
    assert.deepEqual(consent, ["POST", "DELETE"]);
    assert.equal(
      (await context.cookies()).some((cookie) => cookie.name === "7ovr-analytics"),
      false,
    );
    await page.goto(origin + "/en");
    assert.equal(views.length, 8);
    assert.equal(await panel.count(), 0);
    await soft("News", false);
    await page.getByRole("button", { name: "Analytics settings" }).click();
    const english = page.getByRole("region", { name: "Visit statistics" });
    await english.locator("article[data-card] h2[data-heading]").waitFor();
    await checkPolicy(english, "/privacy/en", "Privacy policy");
    assert.equal(
      await english.locator("button[data-choice=no] strong[data-badge]").textContent(),
      "Active",
    );
    assert.equal(
      await english.locator("button[data-choice=yes]").getAttribute("aria-pressed"),
      "false",
    );
    assert.equal(await english.locator(".ovr-consent-button").count(), 0);
    await Promise.all([
      page.waitForResponse((response) => response.url().endsWith("/api/analytics/consent")),
      english.getByRole("button", { name: "Allow" }).click(),
    ]);
    await english.waitFor({ state: "hidden" });
    assert.equal(views.length, 8);
    await soft("English", true);
    assert.deepEqual(consent, ["POST", "DELETE", "POST"]);

    // A server cookie can outlive the browser's local consent record.
    await page.evaluate(() => localStorage.removeItem("7ovr-analytics-consent"));
    await page.reload();
    await english.waitFor();
    assert.ok((await context.cookies()).some((cookie) => cookie.name === "7ovr-analytics"));
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/analytics/consent") &&
          response.request().method() === "DELETE",
      ),
      english.getByRole("button", { name: "Decline" }).click(),
    ]);
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem("7ovr-analytics-consent"))?.pending === false,
    );
    assert.ok(!(await context.cookies()).some((cookie) => cookie.name === "7ovr-analytics"));
    await page.reload();
    await page.getByRole("button", { name: "Analytics settings" }).waitFor();
    assert.equal(views.length, 9);
    assert.deepEqual(consent, ["POST", "DELETE", "POST", "DELETE"]);

    const robot = await browser.newContext({
      userAgent: "ExampleBot/1.0 (+https://example.test/bot)",
    });
    const crawler = await robot.newPage();
    await crawler.goto(origin + "/");
    await Promise.all([
      crawler.waitForResponse((response) => response.url().endsWith("/api/analytics/view")),
      crawler.getByRole("button", { name: "Zezwól" }).click(),
    ]);
    await robot.close();

    const stats = await context.request.get(origin + "/api/analytics/stats");
    assert.equal(stats.status(), 401);
    assert.equal((await stats.json()).auth, "cms");
    const login = await context.request.post(origin + "/api/cms/auth/password", {
      headers: { origin },
      data: { password },
    });
    assert.equal(login.status(), 200);
    const cleared = await (
      await context.request.get(origin + "/api/analytics/stats?preset=7d")
    ).json();
    assert.deepEqual(cleared.totals, { visitors: 0, views: 0 });
    await page.goto(origin + "/admin/analytics");
    await page.getByText("No page views recorded in this range").waitFor();
    assert.equal(await page.locator('[data-slot="chart"]').count(), 0);
    if (screenshots) await page.screenshot({ path: screenshots + "/analytics-empty.png" });
    await page.route(
      "**/api/analytics/stats?*",
      (route) => route.fulfill({ json: { ...cleared, enabled: false } }),
      { times: 1 },
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByText("Collection is turned off").waitFor();
    assert.equal(await page.getByText("No page views recorded in this range").count(), 0);
    await page.route(
      "**/api/analytics/stats?*",
      (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }),
      { times: 1 },
    );
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByText("Could not load the statistics. Try again.").waitFor();
    await page.getByRole("button", { name: "Refresh" }).click();
    await page.getByText("No page views recorded in this range").waitFor();
    // Seed a separate consenting browser for the dashboard checks.
    for (const paths of [
      ["/", "/en", "/wpis", "/", "/en", "/"],
      ["/en", "/en", "/en"],
    ]) {
      const viewer = await browser.newContext({ userAgent });
      try {
        const tab = await viewer.newPage();
        for (const [index, path] of paths.entries()) {
          const counted = tab.waitForResponse((r) => r.url().endsWith("/api/analytics/view"));
          await tab.goto(origin + path);
          if (index === 0) await tab.getByRole("button", { name: /^(Zezwól|Allow)$/ }).click();
          assert.equal((await counted).status(), 204);
        }
      } finally {
        await viewer.close();
      }
    }
    const report = await (
      await context.request.get(origin + "/api/analytics/stats?preset=7d")
    ).json();
    assert.deepEqual(report.totals, { visitors: 2, views: 9 });
    assert.deepEqual(
      report.paths.items.map((item) => [item.path, item.visitors, item.views]),
      [
        ["/en", 2, 5],
        ["/", 1, 3],
        ["/wpis", 1, 1],
      ],
    );
    const today = await (
      await context.request.get(origin + "/api/analytics/stats?preset=today")
    ).json();
    assert.deepEqual(today.days, [{ day: today.today, visitors: 2, views: 9 }]);

    await page.route(
      "**/api/analytics/stats?*",
      async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.gaps = [{ day: json.today, reason: "overloaded" }];
        await route.fulfill({ response, json });
      },
      { times: 1 },
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin + "/admin/analytics");
    await page.getByRole("heading", { name: "Analytics", level: 1 }).waitFor();
    await page.waitForFunction(() => document.title === "Analytics - 7Ovr");
    const sidebar = page.locator("aside");
    const checkToolbar = async () => {
      const range = await page.getByRole("combobox", { name: "Date range" }).boundingBox();
      const refresh = page.getByRole("button", { name: "Refresh" });
      const button = await refresh.boundingBox();
      assert.ok(range && button);
      assert.ok(Math.abs(range.y + range.height / 2 - button.y - button.height / 2) < 1);
    };
    await checkToolbar();
    assert.deepEqual(
      await sidebar
        .locator("nav[aria-label]")
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label"))),
      ["Collections", "Folders", "Reports"],
    );
    for (const name of ["Pages", "Inbox", "Analytics"])
      await sidebar.getByRole("link", { name, exact: true }).waitFor();
    assert.equal(
      await sidebar.getByRole("link", { name: "Analytics" }).getAttribute("aria-current"),
      "page",
    );
    const table = page.getByRole("table", { name: "Pages" });
    await table.getByRole("link", { name: "/en" }).waitFor();
    let statsLoads = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/analytics/stats") statsLoads++;
    });
    await page.getByText(report.timeZone, { exact: true }).waitFor();
    await page.getByText(`${report.retentionDays}-day retention`).waitFor();
    const storage = page.getByRole("button", { name: /^Storage/ });
    await storage.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog", { name: /MB allocated/ }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: /MB allocated/ }).waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Page", exact: true }).click();
    await page.waitForURL(/sort=path&direction=asc/);
    await page.goBack();
    await table.locator('th[aria-sort="descending"]').filter({ hasText: "Page views" }).waitFor();
    await page.goForward();
    await table.locator('th[aria-sort="ascending"]').filter({ hasText: "Page" }).waitFor();
    assert.equal(statsLoads, 0, "table-only history should stay local");
    assert.equal(await table.locator("tbody tr").first().getByRole("link").textContent(), "/");
    const chart = page.getByRole("group", { name: /Daily chart/ });
    await chart.focus();
    await page.keyboard.press("End");
    await chart
      .getByText(/Unique visitors\s*2/)
      .first()
      .waitFor();
    await chart.getByText("Incomplete · overload", { exact: true }).first().waitFor();
    const marker = chart.locator(".ovr-gap line").first();
    await marker.waitFor({ state: "attached" });
    assert.ok(
      await marker.evaluate(
        (line) => line.getTotalLength() > 0 && getComputedStyle(line).stroke !== "none",
      ),
    );
    if (screenshots)
      await page.screenshot({ path: screenshots + "/analytics-gap.png", fullPage: true });
    await chart.locator(".recharts-area-area").first().waitFor();
    await page.getByRole("button", { name: "Table", exact: true }).click();
    const daily = page.getByRole("table", { name: "Daily traffic" });
    await daily.waitFor();
    await daily.getByText("Incomplete · overload", { exact: true }).waitFor();
    assert.equal(await daily.locator("tbody tr").count(), 5);
    await page.getByRole("button", { name: "Next page of days" }).click();
    await page.getByText("6–10 of 30 days").waitFor();
    await daily.getByRole("button", { name: "Page views" }).click();
    await page.getByText("1–5 of 30 days").waitFor();
    assert.equal(await daily.locator("tbody tr").first().locator("td").last().textContent(), "9");
    await page.getByRole("button", { name: "Chart", exact: true }).click();
    await chart.waitFor();
    assert.equal(statsLoads, 0);
    await page.getByRole("combobox", { name: "Date range" }).click();
    await page.getByRole("option", { name: "Today" }).click();
    await page.waitForURL(/range=today/);
    assert.equal(statsLoads, 1, "a different range should load fresh data");
    await page.getByRole("button", { name: "Refresh" }).waitFor();
    await chart.focus();
    await page.keyboard.press("End");
    await chart
      .getByText(/Page views\s*9/)
      .first()
      .waitFor();
    if (screenshots)
      await page.screenshot({ path: screenshots + "/analytics-today.png", fullPage: true });
    await page.getByRole("combobox", { name: "Date range" }).click();
    await page.getByRole("option", { name: "Last 90 days" }).click();
    await page.waitForURL(/range=90d/);
    await page.getByRole("button", { name: "Refresh" }).waitFor();
    if (screenshots)
      await page.screenshot({ path: screenshots + "/analytics-desktop.png", fullPage: true });
    await page.getByRole("combobox", { name: "Date range" }).click();
    await page.getByRole("option", { name: "Custom range" }).click();
    const customRange = page.getByRole("form", { name: "Custom range" });
    const fromDate = customRange.getByLabel("From");
    const toDate = customRange.getByLabel("To");
    const apply = customRange.getByRole("button", { name: "Apply" });
    const refresh = page.getByRole("button", { name: "Refresh" });
    const shareLine = async (...controls) => {
      const elements = await Promise.all(controls.map((control) => control.elementHandle()));
      return page
        .waitForFunction(
          (targets) => {
            const middles = targets.map((target) => {
              const box = target.getBoundingClientRect();
              return box.top + box.height / 2;
            });
            return Math.max(...middles) - Math.min(...middles) < 1;
          },
          elements,
          { timeout: 5000 },
        )
        .then(
          () => true,
          () => false,
        );
    };
    const rangeSelect = page.getByRole("combobox", { name: "Date range" });
    assert.ok(
      await shareLine(rangeSelect, fromDate, toDate, apply, refresh),
      "Date controls share one line",
    );
    for (const width of [768, 640, 600, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await shareLine(fromDate, toDate), "Dates share a line at " + width);
      assert.ok(await shareLine(apply, refresh), "Apply and Refresh share a line at " + width);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    assert.ok(
      await page.locator('[data-slot="card-header"]').evaluateAll((headers) =>
        headers.every((header) => {
          const card = header.parentElement.getBoundingClientRect();
          const middle = (card.top + header.nextElementSibling.getBoundingClientRect().top) / 2;
          return [...header.children].every((child) => {
            const box = child.getBoundingClientRect();
            return Math.abs(box.top + box.height / 2 - middle) < 1.5;
          });
        }),
      ),
      "Card headers stay vertically centred",
    );
    await page.setViewportSize({ width: 320, height: 720 });
    await page.reload();
    await page.getByRole("heading", { name: "Analytics", level: 1 }).waitFor();
    await chart.locator(".recharts-area-area").first().waitFor();
    await chart.hover();
    await checkToolbar();
    await chart
      .locator(".recharts-tooltip-wrapper")
      .getByText("Unique visitors", { exact: true })
      .waitFor();
    await page.mouse.move(0, 0);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      true,
    );
    if (screenshots)
      await page.screenshot({ path: screenshots + "/analytics-mobile.png", fullPage: true });
    await page.goBack();
    await page.waitForURL((url) => !url.search.includes("range=90d"));
    await history.seed(report.today);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(origin + "/admin/analytics?range=365d");
    await page.getByText(/previous period extends beyond retained history/).waitFor();
    await page.getByRole("searchbox", { name: "Search paths" }).fill("no-such-path");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByText("No matching pages", { exact: true }).waitFor();
    assert.equal(await table.count(), 0);
    await page.getByRole("button", { name: "Clear filter", exact: true }).click();
    await table.waitFor();
    await page.getByRole("combobox", { name: "Date range" }).click();
    await page.getByRole("option", { name: "Last 7 days" }).click();
    await page.waitForURL(/range=7d/);
    const changes = page.locator('[data-slot="metric-change"]');
    await page.getByText(/Previous period ·/).waitFor();
    assert.equal(await changes.count(), 0);
    await page.getByText(/Change is hidden while today/).waitFor();
    const beforeShift = statsLoads;
    const about = page.getByRole("button", { name: "About today's numbers" });
    await about.focus();
    await page.keyboard.press("Enter");
    const shift = page.getByRole("button", { name: "Show up to yesterday" });
    await shift.waitFor();
    await page.getByRole("dialog", { name: "About today's numbers", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await shift.waitFor({ state: "detached" });
    await page.waitForFunction(
      () => document.activeElement?.getAttribute("aria-label") === "About today's numbers",
    );
    await page.keyboard.press("Enter");
    await shift.focus();
    await page.keyboard.press("Enter");
    await page.getByText("+20 (+20%)", { exact: true }).waitFor();
    assert.deepEqual(await changes.allTextContents(), ["+20 (+20%)", "0 (0%)"]);
    assert.equal(statsLoads, beforeShift + 1);
    const end = new Date(report.today);
    end.setUTCDate(end.getUTCDate() - 1);
    assert.equal(new URL(page.url()).searchParams.get("to"), end.toISOString().slice(0, 10));
    await chart.locator(".recharts-area-area").first().waitFor();
    for (const language of ["en", "pl"]) {
      if (language === "pl") {
        await page.setViewportSize({ width: 320, height: 844 });
        await page.getByRole("button", { name: "Account settings" }).click();
        await page.getByRole("combobox", { name: "Interface language" }).click();
        await page.getByRole("option", { name: "Polish" }).click();
        await page.getByRole("heading", { name: "Statystyki", level: 1 }).waitFor();
        await page.getByText("Poprzednio 100", { exact: true }).waitFor();
        await page.keyboard.press("Escape");
      }
      for (const theme of screenshots ? ["dark", "light"] : ["light"]) {
        await page.emulateMedia({ colorScheme: theme });
        for (const width of [320, 390, 768, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          assert.ok(
            await page
              .locator("main, [data-slot=traffic] dd")
              .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
          );
          if (screenshots)
            await page.screenshot({
              path: screenshots + "/comparison-" + language + "-" + theme + "-" + width + ".png",
            });
        }
      }
    }
    assert.equal(statsLoads, beforeShift + 1);
    await history.gap(report.today);
    await page.getByRole("button", { name: "Odśwież", exact: true }).click();
    await page.getByText("Niepełne dane w poprzednim okresie").waitFor();
    await page.getByText(/dane z części dni są niepełne/).waitFor();
    await page.getByText(/Osiągnięto limit miejsca/).waitFor();
    assert.equal(await changes.count(), 0);
    assert.equal(await page.locator(".ovr-gap").count(), 0);
    await page.getByText("Poprzednio 100", { exact: true }).waitFor();
    if (screenshots) await page.screenshot({ path: screenshots + "/previous-gap.png" });
    await page.getByRole("button", { name: /^Miejsce/ }).click();
    await page.getByRole("dialog", { name: /Przydzielone miejsce/ }).waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const name of ["Strony", "Skrzynka", "Statystyki"])
      await sidebar.getByRole("link", { name, exact: true }).waitFor();
    assert.deepEqual(unread, []);
    const polishPages = page.getByRole("table", { name: "Strony" });
    const comparePages = page.getByRole("button", { name: "Porównaj strony", exact: true });
    await comparePages.click();
    await polishPages
      .getByText(/Poprzednio/)
      .first()
      .waitFor();
    await page.getByRole("searchbox", { name: "Szukaj ścieżek" }).fill("/en");
    await page.getByRole("button", { name: "Szukaj", exact: true }).click();
    await page.getByText(/Filtr stron/).waitFor();
    assert.equal(
      await polishPages.getByRole("link", { name: "Edytuj w CMS" }).getAttribute("href"),
      "/admin/pages?editPath=%2Fen",
    );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Eksport CSV", exact: true }).click(),
    ]);
    assert.match(download.suggestedFilename(), /^analytics-.*\.csv$/);
    if (screenshots) await page.screenshot({ path: screenshots + "/page-filter.png" });
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const toolbar = page.getByRole("searchbox", { name: "Szukaj ścieżek" });
      await toolbar.scrollIntoViewIfNeeded();
      const controls = await toolbar.evaluate((el) => {
        const form = el.closest("form");
        const style = getComputedStyle(form);
        return {
          height: [...form.children].map((node) => node.getBoundingClientRect().height),
          gap: style.gap,
          overflow: form.scrollWidth > form.clientWidth + 1,
        };
      });
      assert.equal(new Set(controls.height).size, 1);
      assert.equal(controls.overflow, false);
      assert.equal(controls.gap, "8px");
      if (width === 320 && screenshots)
        await page.screenshot({ path: screenshots + "/page-filter-mobile.png" });
    }
    const other = await context.newPage();
    await other.goto(
      new URL(
        await polishPages.getByRole("link", { name: "Edytuj w CMS" }).getAttribute("href"),
        origin,
      ).href,
    );
    const title = other.locator("#cms-field-title:enabled");
    await title.waitFor();
    assert.equal(await title.inputValue(), "Welcome");
    await other.getByRole("button", { name: /Account settings|Ustawienia konta/ }).waitFor();
    const cookie = (await context.cookies())
      .map(({ name, value }) => name + "=" + value)
      .join("; ");
    const paths = ["/api/cms/edit", "/api/crm/inbox", "/api/analytics/stats"];
    async function checkSession(status) {
      for (const path of paths) {
        const response = await fetch(origin + path, { headers: { cookie } });
        assert.equal(response.status, status, path);
      }
    }
    await checkSession(200);
    await page.getByRole("button", { name: "Ustawienia konta" }).click();
    await page.getByText(/Przed wylogowaniem zapisz zmiany/).waitFor();
    await page.getByRole("button", { name: "Wyloguj się" }).click();
    await page.locator('input[type="password"]').waitFor();
    await checkSession(401);
    await page.goBack();
    await page.locator('input[type="password"]').waitFor();
    await other.reload();
    await other.locator('input[type="password"]').waitFor();
    await other.close();
    assert.ok(referrers.length > 10);
    assert.ok(referrers.every((referrer) => !referrer));
  } finally {
    await browser.close();
  }
}
