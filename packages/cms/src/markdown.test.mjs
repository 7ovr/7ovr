import assert from "node:assert/strict";
import test from "node:test";
import { renderMarkdown } from "@7ovr/cms/markdown";
import { markdownParser, markdownSerializer } from "../dist/admin/markdown-table.js";

test("preserves escaped cells and alignment through the editor and public renderer", () => {
  const source = ["| Plan | Price |", "| --- | ---: |", "| A\\|B | 42 |"].join("\n");
  const html = renderMarkdown(markdownSerializer.serialize(markdownParser.parse(source)));
  assert.match(html, /<td>A\|B<\/td>/);
  assert.match(html, /<td style="text-align:right">42<\/td>/);
});

test("embeds only standalone YouTube URLs and links in paragraphs", () => {
  const url = "https://youtu.be/0123456789A";
  for (const source of [url, `[Watch](${url})`, `<${url}>`]) {
    const html = renderMarkdown(source);
    assert.match(html, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/0123456789A"/);
    assert.match(html, /title="YouTube" loading="lazy"/);
  }
  for (const source of [
    `See [this](${url}).`,
    `## ${url}`,
    "`" + url + "`",
    `**${url}**`,
    `[Watch](${url}) [again](${url})`,
    `| Video |\n| --- |\n| ${url} |`,
  ])
    assert.doesNotMatch(renderMarkdown(source), /<iframe/);
});

test("escapes raw HTML and rejects executable links", () => {
  const html = renderMarkdown(
    '<iframe src="https://example.com"></iframe>\n\n[Bad](javascript:alert(1))',
  );
  assert.match(html, /&lt;iframe/);
  assert.doesNotMatch(html, /<iframe|href=/);
});
