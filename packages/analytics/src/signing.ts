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

export function issueVisitor(keys: SigningKeys, now: number, lifetimeDays: number) {
  const visitor = randomUUID();
  const expires = Math.floor(now / 1000) + lifetimeDays * 86400;
  const payload = visitor + "." + expires;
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

export function verifyVisitor(keys: SigningKeys, value: string | undefined, now: number) {
  if (!value || value.length > 128) return undefined;
  const [visitor, expires, signature, extra] = value.split(".");
  if (extra !== undefined || !visitor || !expires || !uuidPattern.test(visitor)) return undefined;
  if (!/^\d{1,12}$/.test(expires) || Number(expires) * 1000 <= now) return undefined;
  const payload = visitor + "." + expires;
  return matches(keys.visitor, payload, signature) ||
    (keys.previousVisitor !== undefined && matches(keys.previousVisitor, payload, signature))
    ? visitor
    : undefined;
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
