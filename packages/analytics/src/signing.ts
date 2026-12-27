import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const signatureLength = 22;
export const signaturePattern = /^[A-Za-z0-9_-]{22}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface SigningKeys {
  page: Buffer;
  previousPage?: Buffer;
  visitor: Buffer;
  previousVisitor?: Buffer;
}

function derive(secret: string, purpose: string) {
  if (typeof secret !== "string" || secret.length < 32)
    throw new Error("Expected a secret of at least 32 characters");
  return createHmac("sha256", secret)
    .update("7ovr-analytics/" + purpose + "/v1")
    .digest();
}

export function deriveKeys(secret: string, previousSecret?: string): SigningKeys {
  return {
    page: derive(secret, "page"),
    visitor: derive(secret, "visitor"),
    ...(previousSecret !== undefined && {
      previousPage: derive(previousSecret, "page"),
      previousVisitor: derive(previousSecret, "visitor"),
    }),
  };
}

function sign(key: Buffer, value: string) {
  return createHmac("sha256", key).update(value).digest("base64url").slice(0, signatureLength);
}

function matches(key: Buffer, value: string, signature: unknown) {
  if (typeof signature !== "string" || !signaturePattern.test(signature)) return false;
  return timingSafeEqual(Buffer.from(sign(key, value)), Buffer.from(signature));
}

export function signPage(keys: SigningKeys, path: string) {
  return sign(keys.page, path);
}

export function verifyPage(keys: SigningKeys, path: string, signature: unknown) {
  return (
    matches(keys.page, path, signature) ||
    (keys.previousPage !== undefined && matches(keys.previousPage, path, signature))
  );
}

export function visitorCookieName(secure: boolean) {
  return secure ? "__Host-7ovr-analytics" : "7ovr-analytics";
}

export function issueVisitor(
  keys: SigningKeys,
  now: number,
  lifetimeDays: number,
  version = 1,
  previous?: Grant,
) {
  // A repeated Allow cannot erase history or extend an existing token's lifetime.
  const visitor = previous?.visitor ?? randomUUID();
  const expires = previous?.expires ?? Math.floor(now / 1000) + lifetimeDays * 86400;
  const payload = [visitor, expires, Math.floor(now / 1000), version].join(".");
  return { visitor, expiresAt: expires * 1000, value: payload + "." + sign(keys.visitor, payload) };
}

export function readCookie(header: string | null, name: string) {
  if (!header || header.length > 8192) return undefined;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator > 0 && part.slice(0, separator).trim() === name)
      return part.slice(separator + 1).trim();
  }
  return undefined;
}

// Pre-receipt cookies are accepted for erasure only.
export function readGrant(keys: SigningKeys, value: string | undefined, now: number) {
  if (!value || value.length > 128) return undefined;
  const fields = value.split(".");
  const signature = fields.pop();
  if (fields.length !== 2 && fields.length !== 4) return undefined;
  const [visitor, expiry, issued, revision] = fields;
  if (!visitor || !uuidPattern.test(visitor) || !expiry || !/^\d{1,12}$/.test(expiry))
    return undefined;
  const expires = Number(expiry);
  if (expires * 1000 <= now) return undefined;
  const payload = fields.join(".");
  if (
    !matches(keys.visitor, payload, signature) &&
    !(keys.previousVisitor && matches(keys.previousVisitor, payload, signature))
  )
    return undefined;
  return { visitor, expires, grantedAt: Number(issued ?? 0), version: Number(revision ?? 0) };
}

export type Grant = NonNullable<ReturnType<typeof readGrant>>;

export function verifyVisitor(keys: SigningKeys, value: string | undefined, now: number) {
  const grant = readGrant(keys, value, now);
  return grant?.version ? grant.visitor : undefined;
}

export function visitorCookie(name: string, value: string, maxAge: number, secure: boolean) {
  return (
    name +
    "=" +
    value +
    "; Path=/; Max-Age=" +
    maxAge +
    "; HttpOnly; SameSite=Lax" +
    (secure ? "; Secure" : "")
  );
}
