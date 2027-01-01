import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  answersOf,
  applyAction,
  entries,
  initial,
  overdue,
  readLocation,
  pageUrl,
} from "../../dist/admin/client.js";
import { Admin } from "@7ovr/crm/admin";
import { AdminProvider } from "@7ovr/ui/provider";
import { Timestamp } from "../../dist/admin/presentation.js";
import { InboxTable } from "../../dist/admin/inbox-table.js";
import { Submission } from "../../dist/admin/details.js";

test("the contact cell follows the inbox sender format without duplicating an address", () => {
  const email = "maya@example.test";
  for (const contactName of ["Maya Reed", email, null]) {
    const item = {
      id: "1",
      contactName,
      senderEmail: email,
      preview: email,
      submissions: 1,
      createdAt: "2026-03-19T14:37:00.000Z",
    };
    const markup = renderToStaticMarkup(
      createElement(
        AdminProvider,
        { lang: "en" },
        createElement(InboxTable, {
          folderLabel: "Contacts",
          page: { ...initial, folder: "contacts", status: "all" },
          data: { items: [item], forms: [] },
        }),
      ),
    );
    const row = markup.split(/<tbody[^>]*>/)[1].split("</tbody>")[0];
    const contact = row.split("</td>")[0].replace(/<[^>]*>/g, "");
    assert.equal(
      contact,
      contactName === "Maya Reed"
        ? "ContactMaya Reed (maya@example.test)"
        : "Contactmaya@example.test",
    );
  }
});

test("an enquiry shows its message once and keeps every answer missing from the heading", () => {
  const answer = (name, value) => ({ name, label: name, value });
  const item = {
    senderEmail: "maya@example.test",
    messageField: "message",
    answers: [
      answer("name", "Maya Reed"),
      answer("company", "Maya Reed"),
      answer("email", "Maya@example.test"),
      answer("message", "Hello"),
      answer("consent", true),
    ],
  };
  const { message, rest } = answersOf(item, "Maya Reed");
  assert.equal(message, "Hello");
  assert.deepEqual(
    rest.map(({ name }) => name),
    ["company", "consent"],
  );
  const blank = answersOf({ ...item, messageField: null }, "maya@example.test");
  assert.equal(blank.message, undefined);
  assert.deepEqual(
    blank.rest.map(({ name }) => name),
    ["name", "company", "message", "consent"],
  );
});

test("status switches map to reversible changes and warn before an overdue cleanup", (t) => {
  const item = { read: true, flagged: false, retentionHold: false, lastContactAt: null };
  assert.equal(applyAction(item, "unread").read, false);
  assert.equal(applyAction(item, "flag").flagged, true);
  assert.equal(applyAction(item, "hold").retentionHold, true);
  const replied = applyAction(item, "contacted");
  assert.ok(replied.lastContactAt);
  assert.equal(applyAction(replied, "uncontacted").lastContactAt, null);
  assert.equal(applyAction(item, "archive"), undefined);

  const now = new Date().toISOString();
  const old = { createdAt: "2020-01-01T00:00:00.000Z", retentionMonths: 12 };
  assert.equal(overdue(old), true);
  assert.equal(overdue({ ...old, lastContactAt: now }), false);
  assert.equal(overdue({ ...old, retentionMonths: undefined }), false);
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-02-28T09:00:00.000Z") });
  const monthEnd = { createdAt: "2026-01-31T09:00:00.000Z", retentionMonths: 1 };
  assert.equal(overdue(monthEnd), true);
  assert.equal(overdue({ ...monthEnd, createdAt: "2026-01-31T09:00:00.001Z" }), false);
});

test("only safe answers of link fields become clickable", () => {
  const answer = (name, value) => ({ name, label: name, value });
  const item = {
    id: "1",
    form: "quote",
    label: "Quote",
    preview: "Hello",
    read: true,
    archived: false,
    createdAt: "2026-03-19T14:37:00.000Z",
    messageField: "message",
    linkFields: ["file", "script"],
    answers: [
      answer("message", "Hello"),
      answer("file", "https://example.com/part.stl"),
      answer("script", "javascript:alert(1)"),
      answer("note", "https://example.com/plain"),
    ],
  };
  const markup = renderToStaticMarkup(
    createElement(AdminProvider, { lang: "en" }, createElement(Submission, { item, busy: false })),
  );
  const links = markup.match(/<a [^>]*>/g);
  assert.equal(links.length, 1);
  assert.match(links[0], /href="https:\/\/example\.com\/part\.stl"/);
  assert.match(links[0], /target="_blank"/);
  assert.match(links[0], /rel="noopener noreferrer nofollow"/);
  assert.match(markup, /javascript:alert\(1\)/);
  assert.match(markup, /https:\/\/example\.com\/plain/);
});

test("submission dates use the active admin language across renders", () => {
  const date = "2026-03-19T14:37:00.000Z";
  for (const lang of ["en", "pl", "en"]) {
    const markup = renderToStaticMarkup(
      createElement(AdminProvider, { lang }, createElement(Timestamp, { date })),
    );
    const expected = new Date(date).toLocaleString(lang, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    assert.ok(markup.includes(">" + expected + "</time>"));
  }
});

test("the inbox opens with a branded, localized workspace loading state", () => {
  const brand = { name: "Tall Order", logoSrc: "/logo.svg" };
  const markup = renderToStaticMarkup(createElement(Admin, { brand }));
  assert.match(markup, /role="status"/);
  assert.match(markup, /alt="Tall Order"/);

  const polish = renderToStaticMarkup(createElement(Admin, { defaultLanguage: "pl" }));
  assert.match(polish, /Wczytywanie panelu/);
  assert.match(polish, /skrzynkę oraz kontakty/);
});

test("CRM URLs round-trip filters and pagination without persisting personal data from records", () => {
  const base = new URL("https://example.test/admin/inbox?site=demo#list");
  const inbox = {
    ...initial,
    search: "123",
    form: "enquiry",
    status: "read",
    sort: { column: "submission", direction: "asc" },
    number: 2,
    pageSize: 25,
  };
  const link = pageUrl(base, inbox);
  assert.match(link.search, /q=123&type=enquiry&status=read/);
  assert.equal(pageUrl(base, readLocation(link).page).href, link.href);
  assert.equal(pageUrl(link, initial).href, base.href);
  const contacts = {
    ...initial,
    folder: "contacts",
    status: "all",
    search: "Zoë + Reed & Co",
    sort: { column: "name", direction: "asc" },
  };
  assert.equal(readLocation(pageUrl(base, contacts)).page.search, contacts.search);
  const contact = {
    id: "33cfd0c0-5490-44bb-b7d7-ae28804d7859",
    name: "Maya Reed",
    email: "maya@example.test",
  };
  const id = "40ac202a-90ae-4258-af10-acd229b2cbab";
  const history = pageUrl(
    base,
    {
      ...inbox,
      folder: "contacts",
      status: "inbox",
      sort: { column: "message", direction: "asc" },
      contact,
    },
    id,
  );
  assert.doesNotMatch(history.href, /maya|example\.test%/i);
  assert.match(history.search, /status=active/);
  assert.deepEqual(readLocation(history), {
    page: {
      ...inbox,
      folder: "contacts",
      status: "inbox",
      sort: { column: "message", direction: "asc" },
      before: undefined,
    },
    contact: contact.id,
    submission: id,
  });
});
test("malformed CRM URLs fall back to valid defaults for each list", () => {
  const bad = new URL(
    "https://example.test/admin/inbox?q=%00&type=../&status=bad&page=-5&pageSize=4&sort=name&direction=up&submission=123&contact=1",
  );
  const state = readLocation(bad);
  assert.equal(state.contact, undefined);
  assert.equal(state.submission, undefined);
  assert.equal(pageUrl(bad, state.page).search, "");
  bad.search = "?folder=contacts&sort=submission";
  assert.deepEqual(readLocation(bad).page.sort, initial.sort);
  assert.equal(readLocation(bad).page.status, "all");
});

test("CRM folder routes upgrade inbox bookmarks and restore filters on refresh", () => {
  const old = new URL(
    "https://site.test/admin/inbox?folder=contacts&q=maya&type=enquiry&status=read",
  );
  const { page } = readLocation(old, "/admin");
  const url = pageUrl(old, page, undefined, "/admin");
  assert.equal(url.href, "https://site.test/admin/contacts?q=maya&type=enquiry&status=read");
  assert.deepEqual(readLocation(url, "/admin").page, page);
  assert.equal(pageUrl(url, initial, undefined, "/admin").href, "https://site.test/admin/inbox");
  assert.equal(
    readLocation(new URL("https://site.test/team/contacts/"), "/team/").page.folder,
    "contacts",
  );
});

test("date sorting uses the stable cursor and other sorts survive a missing anchor", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 503 }));
  for (const column of ["received", "submission", "form", "status"]) {
    await assert.rejects(
      entries({ ...initial, number: 2, before: "cursor", sort: { column, direction: "asc" } }),
      /Inbox request failed/,
    );
    const params = new URL(fetch.mock.calls.at(-1).arguments[0], "https://example.test")
      .searchParams;
    assert.equal(params.get("before"), column === "received" ? "cursor" : null);
    assert.equal(params.get("page"), column === "received" ? null : "2");
  }
});
test("message navigation remembers previous IDs and corrects paging after replies and reads", async () => {
  const { EnquirySequence } = await import("../../dist/admin/client.js");
  const sequence = new EnquirySequence();
  const items = Array.from({ length: 10 }, (_, i) => ({ id: String(i + 1) }));
  sequence.remember(1, items, true);
  for (const item of items.slice(0, 7)) sequence.leave(item.id);
  assert.equal(sequence.offset(2, 10), 3);
  for (const item of items) sequence.leave(item.id);
  assert.equal(sequence.offset(2, 10), 0);
  sequence.remember(2, [{ id: "11" }, { id: "12" }], false);
  sequence.leave("11");
  assert.equal(sequence.get(1).ids.at(-1), "10");
  assert.equal(sequence.get(2).ids[0], "11");
  assert.equal(sequence.get(2).more, false);
  sequence.reset();
  assert.equal(sequence.offset(2, 10), 10);
  assert.equal(sequence.get(1), undefined);
  sequence.remember(1, items, true);
  sequence.move("1");
  sequence.leave("1");
  sequence.rejoin("1");
  assert.equal(sequence.offset(2, 10), 9);
  sequence.stay("1");
  assert.equal(sequence.offset(2, 10), 10);
  sequence.move("1");
  sequence.remember(2, [{ id: "11" }], true, null, ["1"]);
  assert.equal(sequence.offset(3, 10), 11);
  sequence.leave("1");
  assert.equal(sequence.offset(3, 10), 10);
  sequence.prepend("15");
  assert.equal(sequence.rejoin("15"), false);
  sequence.reset();
  assert.equal(sequence.rejoin("15"), true);
});

test("restore keeps matching enquiries and locates moved rows once regardless of sort", async (t) => {
  const { restoreListing, initial } = await import("../../dist/admin/client.js");
  const item = {
    id: crypto.randomUUID(),
    form: "contact",
    label: "Contact",
    preview: "Sender",
    read: true,
    archived: false,
    flagged: true,
    createdAt: new Date().toISOString(),
  };
  const urls = [];
  const fetch = t.mock.method(globalThis, "fetch", async (url) => {
    const params = new URL(url, "https://example.test").searchParams;
    urls.push(params);
    const located = params.has("locate");
    return Response.json({
      auth: "crm",
      forms: [],
      unread: 0,
      next: null,
      items: located || params.get("page") === "2" ? [item] : [],
      ...(located && { locatedPage: 3 }),
    });
  });
  for (const status of ["flagged", "awaiting", "read", "inbox"]) {
    const page = { ...initial, status, number: 2, sort: { column: "status", direction: "asc" } };
    assert.equal((await restoreListing(page, item)).page.number, 2);
    assert.equal((await restoreListing({ ...page, number: 1 }, item)).page.number, 3);
    assert.equal(urls.at(-1).get("locate"), item.id);
  }
  assert.equal(fetch.mock.callCount(), 12);
  for (const status of ["unread", "flagged", "awaiting"]) {
    const result = await restoreListing(
      { ...initial, status, number: 2 },
      { ...item, flagged: false, lastContactAt: new Date().toISOString() },
    );
    assert.equal(result.page.number, 1);
    assert.ok(!urls.at(-1).has("locate"));
  }
  assert.equal(fetch.mock.callCount(), 15);
});
