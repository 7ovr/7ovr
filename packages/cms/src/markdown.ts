import { createMarkdownParser } from "@/markdown-parser";
import { youtubeEmbedUrl } from "@/youtube";

const markdown = createMarkdownParser();

markdown.core.ruler.push("youtube", ({ tokens }) => {
  for (const [index, token] of tokens.entries()) {
    if (token.type !== "inline" || tokens[index - 1]?.type !== "paragraph_open") continue;
    const parts = token.children;
    if (!parts) continue;
    const [first, second, third] = parts;
    let url: string | null = null;
    if (parts.length === 1 && first?.type === "text") url = first.content.trim();
    if (
      parts.length === 3 &&
      first?.type === "link_open" &&
      second?.type === "text" &&
      third?.type === "link_close"
    )
      url = String(first.attrGet("href") ?? "");
    const src = url && youtubeEmbedUrl(url);
    if (!src) continue;
    token.type = "youtube";
    token.content = src;
  }
});

markdown.renderer.rules.youtube = (tokens, index) => {
  const token = tokens[index];
  if (!token) return "";
  return `<iframe src="${markdown.utils.escapeHtml(token.content)}" title="YouTube" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
};

export function renderMarkdown(source: string): string {
  return markdown.render(source);
}
