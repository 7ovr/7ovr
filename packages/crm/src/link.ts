export function webLink(value: string) {
  const text = value.trim();
  if (!text || /[\s\\]/.test(text)) return;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : "https://" + text);
  } catch {
    return;
  }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
  if (!/[^.]\.[^.]/.test(url.hostname)) return;
  return url.href;
}
