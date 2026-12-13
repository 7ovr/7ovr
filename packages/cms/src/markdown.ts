import { createMarkdownParser } from "@/markdown-parser";
import { youtubeEmbedUrl } from "@/youtube";

const markdown = createMarkdownParser();

markdown.core.ruler.push("youtube", ({ tokens }) => {
  for (const [index, token] of tokens.entries()) {
    if (token.type !== "inline" || tokens[index - 1]?.type !== "paragraph_open") continue;
    const parts = token.children;
    if (!parts) continue;
    let url: string | null = null;
    if (parts.length === 1 && parts[0].type === "text") url = parts[0].content.trim();
    if (
      parts.length === 3 &&
      parts[0].type === "link_open" &&
      parts[1].type === "text" &&
      parts[2].type === "link_close"
    )
      url = String(parts[0].attrGet("href") ?? "");
    const src = url && youtubeEmbedUrl(url);
    if (!src) continue;
    token.type = "youtube";
    token.content = src;
  }
});

markdown.renderer.rules.youtube = (tokens, index) =>
  `<iframe src="${markdown.utils.escapeHtml(tokens[index].content)}" title="YouTube" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;

export function renderMarkdown(source: string): string {
  return markdown.render(source);
}
