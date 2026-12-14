import MarkdownIt from "markdown-it";

export function createMarkdownParser() {
  return new MarkdownIt("commonmark", { html: false }).enable("table");
}
