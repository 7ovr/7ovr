/** Resolve a standalone Markdown link to a privacy-enhanced YouTube player. */
export function youtubeEmbedUrl(value: string): string | undefined {
  if (!/^https:\/\//i.test(value) || /\s/.test(value)) return;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return;
  }
  if (url.username || url.password || url.port) return;
  let id: string | null | undefined;
  if (url.hostname === "youtu.be") id = url.pathname.slice(1);
  else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
    id =
      url.pathname === "/watch"
        ? url.searchParams.get("v")
        : /^\/(?:shorts|embed)\/([^/]+)$/.exec(url.pathname)?.[1];
  }
  if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  return "https://www.youtube-nocookie.com/embed/" + id;
}
