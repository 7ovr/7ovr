import assert from "node:assert/strict";
import test from "node:test";
import { createAdminHandler } from "../../dist/editor/handler.js";
import { OrderConflict } from "../../dist/postgres/index.js";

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

test("collections reach the editor with their schema, list values and item operations", async (t) => {
  t.mock.method(console, "error", () => {});
  const fields = {
    name: { type: "text", localized: true, required: true },
    setup: { type: "number" },
    printing: { type: "number" },
    price: {
      type: "computed",
      operation: "sum",
      operands: ["setup", "printing"],
      label: "Full price",
    },
    caption: { type: "computed", operation: "concat", operands: ["name"], separator: " " },
    secret: { type: "text" },
  };
  const products = {
    label: { singular: "Product", plural: "Products" },
    rowLabel: "name",
    columns: ["price"],
    fields,
  };
  const calls = [];
  let refreshes = 0;
  const id = "0b0e6d0e-7d0c-4a0e-9d55-2f1f5a2d8c11";
  const handler = createAdminHandler(
    { locales: ["en"], defaultLocale: "en", collections: { products } },
    {
      listEntries: async () => [],
      listPendingRefreshes: async () => [],
      listCollectionDrafts: async (name, locale) => {
        calls.push(["drafts", name, locale]);
        return [{ id, content: { name: "Gear", setup: 8, printing: 38, price: 46, secret: "x" } }];
      },
      listTrashedCollectionItems: async (name, locale, offset) => {
        calls.push(["trash", name, locale, offset]);
        return [{ id, title: "Gear" }];
      },
      createCollectionItem: async (name) => {
        calls.push(["create", name]);
        return id;
      },
      reorderCollection: async (name, ids, options) => {
        if (!options.expected.length) throw new OrderConflict();
        calls.push(["reorder", name, ids, options.expected, typeof options.refreshToken]);
      },
      trashCollectionItem: async (entryId, token) => {
        calls.push(["trash-item", entryId, typeof token]);
      },
      recoverCollectionItem: async (entryId) => {
        calls.push(["recover", entryId]);
      },
      completeRefresh: async () => {},
    },
    async () => {},
    async () => {},
    async () => {
      refreshes++;
    },
  );
  const url = "https://studio.example/api/cms/edit";
  const catalog = await (await handler(new Request(url))).json();
  assert.deepEqual(catalog.site.collections.products, products);
  const list = await handler(new Request(url + "?view=items&collection=products&locale=en"));
  assert.deepEqual(await list.json(), { items: [{ id, values: { name: "Gear", price: 46 } }] });
  assert.equal((await handler(new Request(url + "?view=items&collection=missing"))).status, 404);
  const trash = await handler(new Request(url + "?view=trash&collection=products&locale=en"));
  assert.deepEqual(await trash.json(), { items: [{ id, title: "Gear" }], more: false });
  const send = async (body) => {
    const response = await handler(
      new Request(url, { method: "POST", body: JSON.stringify(body) }),
    );
    return [response.status, await response.json()];
  };
  assert.deepEqual(await send({ operation: "create", kind: "collections", model: "products" }), [
    200,
    id,
  ]);
  const reorder = { operation: "reorder", collection: "products", ids: [id] };
  assert.deepEqual(await send({ ...reorder, expected: [id] }), [200, { refreshPending: false }]);
  assert.deepEqual(await send({ ...reorder, expected: [] }), [
    409,
    { error: "Another editor changed the order. Try again." },
  ]);
  assert.equal((await send(reorder))[0], 400);
  assert.deepEqual(await send({ operation: "deleteItem", entryId: id }), [
    200,
    { refreshPending: false },
  ]);
  assert.deepEqual(await send({ operation: "recoverItem", entryId: id }), [200, null]);
  assert.equal((await send({ ...reorder, ids: [], expected: [id] }))[0], 400);
  assert.equal(refreshes, 2);
  assert.deepEqual(calls, [
    ["drafts", "products", "en"],
    ["trash", "products", "en", 0],
    ["create", "products"],
    ["reorder", "products", [id], [id], "string"],
    ["trash-item", id, "string"],
    ["recover", id],
  ]);
});
