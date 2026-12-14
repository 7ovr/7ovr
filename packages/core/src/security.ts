import { isIP, SocketAddress } from "node:net";

export function normalizeClientAddress(value: string | undefined) {
  if (!value) return undefined;
  const family = isIP(value);
  if (family === 4) return value;
  if (family !== 6) return undefined;
  const { address } = new SocketAddress({ address: value, family: "ipv6" });
  return address.replace(/^::ffff:(?=\d+\.)/, "");
}

export type ClientAddress = (request: Request) => string | undefined;

// Use the same key for each IPv6 /64, including compressed and mixed notation.
// normalizeClientAddress has already converted IPv4-mapped addresses to IPv4.
export function rateLimitAddress(request: Request, resolve?: ClientAddress) {
  const raw = resolve?.(request);
  const address = resolve ? normalizeClientAddress(raw) : vercelClientAddress(request.headers);
  if (raw !== undefined && !address) throw new TypeError("Invalid trusted client address");
  if (!address?.includes(":")) return address;
  const [left = "", right] = address.replace(/(?:\d+\.){3}\d+$/, "0:0").split("::");
  const prefix = left ? left.split(":") : [];
  if (right !== undefined) {
    const suffix = right ? right.split(":") : [];
    while (prefix.length + suffix.length < 8) prefix.push("0");
    prefix.push(...suffix);
  }
  return prefix.slice(0, 4).join(":") + "::/64";
}

export interface TrafficPolicy {
  allow?: (request: Request, operation: "login" | "submission") => boolean | Promise<boolean>;
  loginsPerMinute?: number;
  clientLoginsPerMinute?: number;
  concurrentLogins?: number;
  concurrentSubmissions?: number;
}

// Bound outstanding work per long-lived handler. Site-wide counters stay in PostgreSQL.
export function createRequestGate(operation: "login" | "submission", policy?: TrafficPolicy) {
  const capacity =
    operation === "login" ? (policy?.concurrentLogins ?? 4) : (policy?.concurrentSubmissions ?? 16);
  if (!Number.isSafeInteger(capacity) || capacity < 1)
    throw new RangeError("Invalid request concurrency");
  let active = 0;
  return async (request: Request, action: () => Promise<Response>): Promise<Response> => {
    if (active >= capacity) return privateJson({ error: "rate_limited" }, 429);
    active++;
    try {
      if (policy?.allow !== undefined) {
        let allowed;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const deadline = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Admission timeout")), 5000);
          });
          allowed = await Promise.race([policy.allow(request, operation), deadline]);
        } catch {
          return privateJson({ error: "unavailable" }, 503);
        } finally {
          clearTimeout(timer);
        }
        if (allowed !== true) return privateJson({ error: "rate_limited" }, 429);
      }
      return await action();
    } finally {
      active--;
    }
  };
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

export class BodyTimeoutError extends Error {}

export async function readBody(
  request: Request,
  maxBytes: number,
  timeoutMs = 15000,
): Promise<Buffer> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647)
    throw new RangeError("Invalid body deadline");
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError("Invalid byte limit");
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  let expired = false;
  const deadline = setTimeout(() => {
    expired = true;
    void reader.cancel().catch(() => {});
  }, timeoutMs);
  try {
    if (Number(request.headers.get("content-length")) > maxBytes)
      throw new BodyTooLargeError(maxBytes);
    for (;;) {
      const { value, done } = await reader.read();
      if (expired) throw new BodyTimeoutError("Request body timed out");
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
    clearTimeout(deadline);
    reader.releaseLock();
  }
}

export function vercelClientAddress(headers: Headers | undefined) {
  if (process.env.VERCEL !== "1") return undefined;
  return normalizeClientAddress(headers?.get("x-vercel-forwarded-for")?.split(",", 1)[0]?.trim());
}

export function privateJson(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "cache-control": "private, no-store",
      ...(status === 429 ? { "retry-after": "60" } : {}),
    },
  });
}
