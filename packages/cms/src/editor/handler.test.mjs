import assert from "node:assert/strict";
import test from "node:test";
import { createAdminHandler } from "../../dist/editor/handler.js";

test("the editor catalog includes nested definitions and row options", async () => {
  const project = {
    facts: {
      type: "group",
      localized: true,
      fields: { client: { type: "text", label: "Client" } },
    },
    faq: {
      type: "array",
      minRows: 1,
      maxRows: 4,
      rowLabel: "question",
      fields: { question: { type: "text", required: true } },
    },
  };
  const handler = createAdminHandler(
    { locales: ["en"], defaultLocale: "en", pages: { project } },
    { listEntries: async () => [], listPendingRefreshes: async () => [] },
    async () => {},
  );
  const response = await handler(new Request("https://studio.example/api/cms/edit"));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).site.pages.project, project);
});

test("a refresh retry keeps the committed revision and never republishes", async (t) => {
  const logs = t.mock.method(console, "error", () => {});
  let publications = 0;
  let refreshes = 0;
  let authorized = 0;
  let pending;
  const handler = createAdminHandler(
    {},
    {
      publish: async (_scope, _expected, token) => {
        publications++;
        pending = token;
        return 5;
      },
      pendingRefreshToken: async () => pending,
      completeRefresh: async (_scope, token) => {
        assert.ok(token);
        assert.equal(token, pending);
        pending = undefined;
      },
    },
    async () => {
      authorized++;
    },
    undefined,
    async () => {
      if (++refreshes < 3) throw new Error("Refresh unavailable");
    },
  );
  const scope = { entryId: "c9eacee4-92c6-4565-a33c-58cc22aed588", locale: "pl" };
  const send = (body) =>
    handler(
      new Request("https://studio.example/api/cms/edit", {
        method: "POST",
        body: JSON.stringify({ scope, ...body }),
      }),
    );
  const commit = await send({ operation: "publish", revision: 4 });
  assert.equal(commit.status, 200);
  assert.deepEqual(await commit.json(), { revision: 5, refreshPending: true });
  assert.equal((await send({ operation: "refresh" })).status, 503);
  assert.ok(pending);
  assert.equal((await send({ operation: "refresh" })).status, 200);
  assert.equal(pending, undefined);
  assert.equal(publications, 1);
  assert.equal(authorized, 3);
  assert.equal(logs.mock.callCount(), 2);
  assert.deepEqual(logs.mock.calls[0].arguments, ["CMS publication cache refresh failed", scope]);
});

test("editor JSON has a streaming size limit separate from uploads", async () => {
  const handler = createAdminHandler(
    {},
    {},
    async () => {},
    async () => ({ uploaded: true }),
  );
  const send = (path, body) =>
    handler(new Request("https://studio.example/api/cms/edit" + path, { method: "POST", body }));
  const large = " ".repeat(4 * 1024 * 1024 + 1);
  const result = await send("", large);
  assert.equal(result.status, 413);
  assert.match(result.headers.get("cache-control"), /no-store/);
  assert.equal((await send("", large.slice(1))).status, 400);
  assert.deepEqual(await (await send("?operation=upload", "image")).json(), { uploaded: true });
});
