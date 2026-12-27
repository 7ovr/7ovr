import type { Fields } from "@/schema";
import { z } from "zod";
import { api, recoveryKeyTimeout } from "@/admin/client";
import { responses } from "@/admin/responses";

const lifetime = 15 * 60 * 1000;
const maxBytes = 1024 * 1024;
const pair = z.object({ local: responses.draft, shared: responses.draft });
const snapshot = z.object({ baseline: pair, drafts: pair, expiresAt: z.int() });
const credentials = z.object({ key: z.string(), expiresAt: z.int() });
const encoder = new TextEncoder();
export type RecoveryData = Omit<z.infer<typeof snapshot>, "expiresAt">;
export type RecoverySession = Awaited<ReturnType<typeof recoverySession>>;

export function recoveryFields(fields: Fields): unknown[] {
  return Object.keys(fields)
    .sort()
    .map((name) => {
      const field = fields[name]!;
      return [
        name,
        field.type,
        !!field.localized,
        !!field.required,
        field.type === "text" && field.format,
        field.type === "select" && field.options.map((option) => option.value).sort(),
        field.type === "array" && [field.minRows, field.maxRows],
        (field.type === "group" || field.type === "array") && recoveryFields(field.fields),
      ];
    });
}

function decode(value: string) {
  const native = Uint8Array as typeof Uint8Array & {
    fromBase64?: (input: string) => Uint8Array<ArrayBuffer>;
  };
  if (typeof native.fromBase64 === "function") return native.fromBase64(value);
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function encode(bytes: Uint8Array) {
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (typeof native.toBase64 === "function") return native.toBase64();
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export async function recoverySession(
  signal: AbortSignal = AbortSignal.timeout(recoveryKeyTimeout),
) {
  const { key, expiresAt } = await api(credentials, "/api/cms/auth/recovery-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
    signal,
  });
  return {
    key: await crypto.subtle.importKey("raw", decode(key), "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]),
    expiresAt,
  };
}

export async function sealRecovery(session: RecoverySession, scope: string, data: RecoveryData) {
  const expiresAt = Math.min(Date.now() + lifetime, session.expiresAt);
  const bytes = encoder.encode(JSON.stringify({ ...data, expiresAt }));
  if (bytes.length > maxBytes || expiresAt <= Date.now()) throw new Error("Recovery unavailable");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const result = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(scope) },
    session.key,
    bytes,
  );
  return { value: encode(iv) + encode(new Uint8Array(result)), expiresAt };
}

export async function openRecovery(session: RecoverySession, scope: string, value: string) {
  if (value.length > 2 * maxBytes) return null;
  try {
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(value.slice(0, 16)), additionalData: encoder.encode(scope) },
      session.key,
      decode(value.slice(16)),
    );
    const data = snapshot.parse(JSON.parse(new TextDecoder().decode(bytes)));
    if (data.expiresAt <= Date.now() || data.expiresAt > session.expiresAt || !data.baseline.local)
      return null;
    for (const key of ["local", "shared"] as const)
      if (data.baseline[key]?.revision !== data.drafts[key]?.revision) return null;
    return data;
  } catch {
    return null;
  }
}
