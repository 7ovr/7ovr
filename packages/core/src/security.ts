import { isIP, SocketAddress } from "node:net";

export function normalizeClientAddress(value: string | undefined) {
  if (!value) return undefined;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return undefined;
  const { address } = new SocketAddress({ address: value, family: "ipv6" });
  return address.replace(/^::ffff:(?=\d+\.)/, "");
}

export class AccessError extends Error {
  constructor(readonly status: 401 | 403 | 405) {
    super("Editor request denied");
  }
}

export function isLoopback(hostname: string) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

export function createOriginGuard(origin: string) {
  const site = new URL(origin);
  if (
    site.origin !== origin ||
    (site.protocol !== "https:" && !(site.protocol === "http:" && isLoopback(site.hostname)))
  )
    throw new Error("Configure the canonical HTTPS site origin or local HTTP origin");
  return function checkOrigin(request: Request) {
    const host = request.headers.get("host");
    if (
      new URL(request.url).origin !== origin ||
      (host !== null && host.toLowerCase() !== site.host) ||
      (request.method !== "GET" && request.headers.get("origin") !== origin)
    )
      throw new AccessError(403);
  };
}

export class BodyTooLargeError extends Error {
  constructor(readonly maxBytes: number) {
    super("Request body exceeds " + maxBytes + " bytes");
  }
}

export async function readBody(request: Request, maxBytes: number): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError("Invalid byte limit");
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(request.headers.get("content-length")) > maxBytes)
      throw new BodyTooLargeError(maxBytes);
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) throw new BodyTooLargeError(maxBytes);
      if (value.byteLength) chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } catch (error) {
    if (error instanceof BodyTooLargeError) void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
