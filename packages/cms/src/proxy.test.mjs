import assert from "node:assert/strict";
import test from "node:test";
import { createPublicationProxy } from "../dist/proxy.js";

test("page deferral skips ordinary lookups and keeps request-specific redirects intact", async () => {
  const paths = [];
  const proxy = createPublicationProxy({
    site: {},
    matchPath: async (path) => {
      paths.push(path);
      return { status: 308, location: "/new" };
    },
  });
  const options = { deferToPage: true };
  const visit = (path, init) => new Request("https://example.test" + path, init);
  const rsc = { headers: { rsc: "1" } };
  assert.equal(await proxy(visit("/"), options), undefined);
  assert.equal(await proxy(visit("/en/article", { method: "HEAD" }), options), undefined);
  assert.equal(await proxy(visit("/old?_rsc=token", rsc), options), undefined);
  assert.deepEqual(paths, []);
  for (const request of [
    visit("/old?ref=one&ref=two"),
    visit("/old?_rsc=token&ref=one", rsc),
    visit("/old?_rsc=token"),
    visit("/OLD"),
    visit("/%6Fld"),
    visit("/old", { method: "POST" }),
  ]) {
    const response = await proxy(request, options);
    assert.equal(response.status, 308);
    assert.equal(
      response.headers.get("location"),
      "https://example.test/new" + new URL(request.url).search,
    );
  }
  assert.equal((await proxy(visit("/old"))).status, 308);
  assert.equal(
    (await proxy(visit("/old"), { ...options, onMissing: () => new Response() })).status,
    308,
  );
});

test("the proxy leaves host paths and valid escaped filenames to Next", async () => {
  const requests = [];
  const proxy = createPublicationProxy({
    site: { reservedPaths: ["/art"] },
    matchPath: async (path) => {
      requests.push(path);
      return { status: 308, location: "/pl" };
    },
  });
  for (const path of [
    "/api/cms",
    "/admin",
    "/_next/static/file",
    "/art/a%20b.jpg",
    "/a%20b",
    "/one%2ftwo",
  ])
    assert.equal(await proxy(new Request("https://example.test" + path)), undefined);
  assert.equal((await proxy(new Request("https://example.test/%ff"))).status, 404);
  const response = await proxy(new Request("https://example.test/PL?x=1&x=2"));
  assert.deepEqual(requests, ["/PL"]);
  assert.equal(response.headers.get("location"), "https://example.test/pl?x=1&x=2");
});

test("an optional host fallback handles only missing CMS paths", async () => {
  const proxy = createPublicationProxy({
    site: { reservedPaths: ["/assets"] },
    matchPath: async (path) => ({ status: path === "/live" ? 200 : 404 }),
  });
  const options = { onMissing: () => new Response("Missing", { status: 404 }) };
  for (const path of ["/live", "/assets/logo.svg"]) {
    assert.equal(await proxy(new Request("https://example.test" + path), options), undefined);
  }
  const request = new Request("https://example.test/absent");
  assert.equal(await proxy(request), undefined);
  assert.equal((await proxy(request, options)).status, 404);
});
