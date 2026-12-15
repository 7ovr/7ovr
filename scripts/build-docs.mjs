import { globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import MarkdownIt from "markdown-it";

const { name } = JSON.parse(readFileSync("package.json", "utf8"));
const slug = name.split("/").at(-1);
const product = "7Ovr " + ({ core: "Core", analytics: "Analytics" }[slug] ?? slug.toUpperCase());
const markdown = new MarkdownIt({ html: true });
const destination = resolve("dist/docs");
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
  for (const [i, token] of tokens.entries()) {
    if (token.type === "heading_open") {
      const id = tokens[i + 1].content
        .toLowerCase()
        .replace(/[^\w -]/g, "")
        .replace(/ +/g, "-");
      token.attrSet("id", id);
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
  const title =
    tokens.find((token, i) => tokens[i - 1]?.tag === "h1" && token.type === "inline")?.content ??
    "Quick Start";
  const body = markdown.renderer.render(tokens, markdown.options, {});
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(
    output,
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${markdown.utils.escapeHtml(title)} | ${product}</title>
<style>:root{color-scheme:light dark}body{font:1rem/1.6 system-ui,sans-serif;max-width:48rem;margin:auto;padding:2rem 1rem}nav{border-bottom:1px solid GrayText;padding-bottom:1rem}pre{overflow:auto;padding:1rem}pre,code{background:color-mix(in srgb,CanvasText 7%,Canvas)}table{border-collapse:collapse}th,td{border:1px solid GrayText;padding:.4rem;text-align:left}h1,h2,h3{line-height:1.2}</style>
</head><body><nav><a href="${home}">${product} documentation</a></nav><main>${body}</main></body></html>\n`,
  );
}
