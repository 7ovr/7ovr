import assert from "node:assert/strict";
import { chromium } from "playwright";

export async function checkFollowUp(origin, password, client, schema) {
  await client.query(`INSERT INTO ${schema}.crm_submissions(form,label,answers)
     SELECT 'contact','Contact',jsonb_build_array(
       jsonb_build_object('name','email','label','Email','value','queue'||lpad(n::text,2,'0')||'@example.test'),
       jsonb_build_object('name','message','label','Message','value','Question '||n::text))
     FROM generate_series(1,32) AS n`);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const login = await page.request.post(origin + "/api/cms/auth/password", {
      headers: { origin },
      data: { password },
    });
    assert.ok(login.ok());
    await page.goto(origin + "/admin/inbox?status=unread&sort=submission&direction=asc");
    const searched = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().includes("/api/crm/inbox?"),
    );
    await page.getByRole("searchbox").fill("queue");
    await searched;
    assert.equal(new URL(page.url()).searchParams.has("q"), false);
    await page.getByRole("button", { name: "queue01@example.test", exact: true }).click();
    for (let n = 1; n <= 11; n++) {
      await page.getByText("Question " + n, { exact: true }).waitFor();
      if (n < 11) await page.keyboard.press("Alt+ArrowDown");
    }
    await page.goBack();
    await page.getByText("Question 10", { exact: true }).waitFor();
    await page.keyboard.press("Alt+ArrowDown");
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Previous enquiry" }).click();
    await page.getByText("Question 10", { exact: true }).waitFor();
    await page.keyboard.press("Alt+ArrowDown");
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.keyboard.press("Alt+ArrowUp");
    await page.getByText("Question 10", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Follow-up" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Follow-up", pressed: true }).waitFor();
    assert.equal(
      await page
        .getByRole("button", { name: "Follow-up" })
        .evaluate((el) => el === document.activeElement),
      true,
    );
    await page.keyboard.press("Alt+ArrowDown");
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 12", { exact: true }).waitFor();
  } finally {
    await browser.close();
  }
}
