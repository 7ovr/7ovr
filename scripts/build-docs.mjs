import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import MarkdownIt from "markdown-it";

const { name, version } = JSON.parse(readFileSync("package.json", "utf8"));
const slug = name.split("/").at(-1);
const product = "7Ovr " + ({ core: "Core", analytics: "Analytics" }[slug] ?? slug.toUpperCase());
const markdown = new MarkdownIt({ html: true });
const destination = resolve("dist/docs");
const registry = `https://www.npmjs.com/package/${name}/v/${version}`;
const files = ["README.md", ...globSync("docs/**/*.md")];
const pages = new Map(
  files.map((file) => {
    const name =
      file === "README.md" ? "quick-start.html" : relative("docs", file).replace(/\.md$/, ".html");
    return [resolve(file), resolve(destination, name)];
  }),
);

for (const [source, output] of pages) {
  const tokens = markdown.parse(readFileSync(source, "utf8"), {});
  const sections = [];
  for (const [i, token] of tokens.entries()) {
    if (token.type === "heading_open") {
      const id = tokens[i + 1].content
        .toLowerCase()
        .replace(/[^\w -]/g, "")
        .replace(/ +/g, "-");
      token.attrSet("id", id);
      if (token.tag === "h2") sections.push({ id, label: tokens[i + 1].content });
    }
    for (const child of token.children ?? []) {
      const href = child.attrGet("href");
      if (!href || !/^[^:#?]+\.md(?:#.*)?$/.test(href)) continue;
      const [file, fragment] = href.split("#");
      const target = pages.get(resolve(dirname(source), file));
      if (!target) throw new Error(`Missing documentation page: ${file} in ${source}`);
      const link = relative(dirname(output), target).split(sep).join("/");
      child.attrSet("href", fragment ? link + "#" + fragment : link);
    }
  }
  const home = relative(dirname(output), resolve(destination, "README.html")).split(sep).join("/");
  const start = relative(dirname(output), resolve(destination, "quick-start.html"))
    .split(sep)
    .join("/");
  const contents =
    sections.length < 3
      ? ""
      : `<details><summary>On This Page</summary><ul>${sections.map(({ id, label }) => `<li><a href="#${id}">${markdown.utils.escapeHtml(label)}</a></li>`).join("")}</ul></details>`;
  const title =
    tokens.find((token, i) => tokens[i - 1]?.tag === "h1" && token.type === "inline")?.content ??
    "Quick Start";
  const body = markdown.renderer.render(tokens, markdown.options, {});
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(
    output,
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${markdown.utils.escapeHtml(title)} | ${product} ${version}</title>
<style>
:root{color-scheme:light dark;--border:color-mix(in srgb,CanvasText 22%,Canvas);--tint:color-mix(in srgb,CanvasText 6%,Canvas)}
body{font:1rem/1.65 system-ui,sans-serif;max-width:48rem;margin:auto;padding:1.5rem 1rem 4rem;overflow-wrap:anywhere}
nav{display:flex;align-items:center;gap:.5rem 1rem;flex-wrap:wrap;border-bottom:1px solid var(--border);padding-bottom:1rem}
nav strong{margin-right:auto}nav a{font-size:.92rem}details{margin-top:1.25rem;padding:.65rem 1rem;background:var(--tint);border-radius:.5rem}
summary{cursor:pointer;font-weight:600}li+li{margin-top:.35rem}a{text-underline-offset:.18em}a:focus-visible,summary:focus-visible{outline:2px solid;outline-offset:3px}
pre,code{background:var(--tint);border-radius:.3rem}pre{overflow:auto;padding:1rem;line-height:1.5}pre code{background:none}
table{display:block;overflow-x:auto;border-collapse:collapse}th,td{border:1px solid var(--border);padding:.5rem .75rem;text-align:left;vertical-align:top}
th{background:var(--tint)}h1,h2,h3{line-height:1.2;scroll-margin-block-start:1rem}h2{margin-top:2rem}
</style>
</head><body><nav aria-label="Package"><strong>${product} ${version}</strong><a href="${home}">Guides</a><a href="${start}#quick-start">Quick Start</a><a href="${registry}">npm</a></nav>${contents}<main>${body}</main></body></html>\n`,
  );
}
