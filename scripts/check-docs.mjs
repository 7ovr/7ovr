import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const packages = fileURLToPath(new URL("../packages/", import.meta.url));
const installed = process.argv[2];
if (!installed) throw new Error("Pass the installed @7ovr directory");

const origin = "https://unpkg.com";
const prefix = "/@7ovr/";
let pages = 0;
let links = 0;

function read(path) {
  const content = readFileSync(join(installed, path), "utf8");
  assert(content.trim(), "Empty file: " + path);
  return content;
}

for (const manifest of globSync("*/package.json", { cwd: packages })) {
  const { name, version } = JSON.parse(readFileSync(join(packages, manifest), "utf8"));
  const slug = name.split("/").at(-1);
  const sources = globSync("docs/**/*.md", { cwd: join(packages, slug) }).map((path) =>
    path.replaceAll("\\", "/"),
  );
  assert(sources.includes("docs/README.md"), name + " needs a documentation index");
  assert(
    sources.some((path) => path.split("/").length > 2),
    name + " needs a topic guide",
  );

  for (const source of ["README.md", ...sources]) {
    read(slug + "/" + source);
    const page =
      source === "README.md" ? "docs/quick-start.html" : source.replace(/\.md$/, ".html");
    const path = slug + "/dist/" + page;
    const html = read(path);
    assert(
      html.includes(`href="https://www.npmjs.com/package/${name}/v/${version}"`),
      "Missing release link in " + path,
    );
    pages++;
    for (const [, href] of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      const url = new URL(href, origin + prefix + path);
      if (url.origin !== origin || !url.pathname.startsWith(prefix)) continue;
      const target = read(url.pathname.slice(prefix.length));
      if (url.hash) {
        const id = decodeURIComponent(url.hash.slice(1));
        assert(target.includes('id="' + id + '"'), "Missing anchor in " + path + ": " + href);
      }
      links++;
    }
  }
}

console.log("Verified " + pages + " documentation pages and " + links + " links.");
