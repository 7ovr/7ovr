import assert from "node:assert/strict";
import { chromium } from "playwright";

async function recordControls(page, act) {
  await page.evaluate(() => {
    const controls = [
      ...document.querySelectorAll("aside a, header button, header a, article button, article a"),
    ];
    const frames = new Set();
    const recording = { active: true, frames };
    window.recording = recording;
    function sample() {
      if (!recording.active) return;
      frames.add(
        JSON.stringify(
          controls.map((control) => {
            const { x, y, width, height } = control.getBoundingClientRect();
            const pressed = control.matches(":active");
            return [x, y, width, height, pressed ? "1" : getComputedStyle(control).opacity];
          }),
        ),
      );
      requestAnimationFrame(sample);
    }
    sample();
  });
  await act();
  return page.evaluate(() => {
    window.recording.active = false;
    return [...window.recording.frames];
  });
}

async function checkSteadyActions(page) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.mouse.move(0, 0);
  const copied = await recordControls(page, async () => {
    await page.getByRole("button", { name: "Copy email" }).press("Enter");
    await page.getByRole("status").filter({ hasText: "Copied" }).waitFor();
  });
  assert.equal(copied.length, 1, "Copying the address moves or fades a control");
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /@queue\.test$/);
  await page.route("**/api/crm/inbox**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.continue();
  });
  const pressed = page.getByRole("button", { name: "Follow-up", pressed: true });
  const flagged = await recordControls(page, async () => {
    await page.getByRole("button", { name: "Follow-up" }).press("Enter");
    await page.locator('[aria-busy="true"]').first().waitFor();
    await pressed.waitFor();
  });
  assert.equal(flagged.length, 1, "Flagging an enquiry moves or fades a control");
  await page.unroute("**/api/crm/inbox**");
  await pressed.click();
  await page.getByRole("button", { name: "Follow-up", pressed: false }).waitFor();
}

export async function checkFollowUp(origin, password, client, schema) {
  await client.query(`SET search_path TO ${schema}`);
  await client.query(`INSERT INTO ${schema}.crm_submissions(form,label,answers)
     SELECT 'contact','Contact',jsonb_build_array(
       jsonb_build_object('name','email','label','Email','value','queue'||lpad(n::text,2,'0')||'@queue.test'),
       jsonb_build_object('name','message','label','Message','value','Question '||n::text))
     FROM generate_series(1,32) AS n`);
  await client.query(
    `INSERT INTO crm_submissions(form,label,answers) VALUES ('contact','Contact','[{"name":"email","label":"Email","value":"queue10x@other.test"},{"name":"message","label":"Message","value":"Other"}]')`,
  );
  await client.query("RESET search_path");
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
    await page.getByRole("searchbox").fill("@queue.test");
    await searched;
    assert.equal(new URL(page.url()).searchParams.has("q"), false);
    await page.getByRole("button", { name: "queue01@queue.test", exact: true }).click();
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
    await checkSteadyActions(page);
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
    await page.getByRole("link", { name: "View contact" }).click();
    await page.getByText("Contact information", { exact: true }).first().waitFor();
    await page.goBack();
    await page.getByText("Question 11", { exact: true }).waitFor();
    assert.equal(
      JSON.stringify(await page.evaluate(() => history.state)).includes("@queue.test"),
      false,
    );
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 12", { exact: true }).waitFor();
    await page.goBack();
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Other", { exact: true }).waitFor();
    await client.query(
      `UPDATE ${schema}.crm_submissions SET follow_up=true WHERE answers->0->>'value' LIKE '%@queue.test'`,
    );
    await client.query(
      `UPDATE ${schema}.crm_submissions SET is_read=true,created_at=now()+substring(answers->0->>'value' from 6 for 2)::int * interval '1 second' WHERE answers->0->>'value' LIKE '%@queue.test'`,
    );
    await page.goto(origin + "/admin/inbox?status=flagged&sort=status&direction=asc&page=2");
    await page.getByRole("button", { name: "queue15@queue.test", exact: true }).click();
    await page.getByText("Question 15", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 16", { exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get("page"), "2");
    await page.getByRole("link", { name: "View contact" }).click();
    await page.getByText("Contact information", { exact: true }).first().waitFor();
    await page.goBack();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 17", { exact: true }).waitFor();
    await page.goto(origin + "/admin/inbox?status=flagged&sort=submission&direction=asc&page=2");
    await page.getByRole("button", { name: "queue15@queue.test", exact: true }).click();
    await page.getByText("Question 15", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 16", { exact: true }).waitFor();
    await page.getByRole("link", { name: "View contact" }).click();
    await page.getByText("Contact information", { exact: true }).first().waitFor();
    await page.goBack();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 17", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Follow-up", pressed: true }).click();
    await page.getByRole("button", { name: "Follow-up", pressed: false }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "Follow-up", pressed: false }).click();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 18", { exact: true }).waitFor();
    await page.goto(origin + "/admin/inbox?status=flagged&sort=submission&direction=asc");
    await page.getByRole("button", { name: "queue01@queue.test", exact: true }).click();
    for (let n = 1; n <= 10; n++) {
      await page.getByText("Question " + n, { exact: true }).waitFor();
      await page.getByRole("button", { name: "Follow-up", pressed: true }).click();
      await page.getByRole("button", { name: "Follow-up", pressed: false }).waitFor();
      await page.getByRole("button", { name: "Next enquiry" }).click();
    }
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Question 11", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Next enquiry" }).click();
    await page.getByText("Question 12", { exact: true }).waitFor();
    await client.query(
      `UPDATE ${schema}.crm_submissions SET is_read=false,created_at=now()+substring(answers->0->>'value' from 6 for 2)::int * interval '1 second' WHERE answers->0->>'value' LIKE '%@queue.test'`,
    );
    await page.goto(origin + "/admin/inbox?status=flagged&sort=status&direction=asc");
    await page.getByRole("button", { name: "queue11@queue.test", exact: true }).click();
    for (let n = 11; n <= 32; n++) {
      await page.getByText("Question " + n, { exact: true }).waitFor();
      if (n < 32) await page.getByRole("button", { name: "Next enquiry" }).click();
    }
  } finally {
    await browser.close();
  }
}
