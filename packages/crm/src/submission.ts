import { readBody } from "@7ovr/core/security";
import { z } from "zod";
import type { Form, FieldError } from "@/forms";
import type { Answer } from "@/contract";
import { webLink } from "@/link";

export class InvalidInput extends Error {
  constructor(
    readonly status: 400 | 415 | 422,
    readonly fieldErrors: Record<string, FieldError> = {},
  ) {
    super("Invalid submission");
  }
}

export async function readInput(request: Request) {
  const format = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (format !== "application/json" && format !== "application/x-www-form-urlencoded")
    throw new InvalidInput(415);
  const bytes = await readBody(request, 32 * 1024);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new InvalidInput(400);
  }
  if (format === "application/json") {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new InvalidInput(400);
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new InvalidInput(400);
    return { values: new Map<string, unknown>(Object.entries(data)), encoded: false };
  }
  const input = new Map<string, unknown>();
  for (const [key, value] of new URLSearchParams(text)) {
    if (input.has(key)) throw new InvalidInput(400);
    input.set(key, value);
  }
  return { values: input, encoded: true };
}

const defaultLengths = { text: 250, tel: 250, email: 254, url: 2048, textarea: 5000 };
const email = z.email();
export function parseAnswers(
  form: Form,
  { values: input, encoded }: Awaited<ReturnType<typeof readInput>>,
): Answer[] {
  for (const name of input.keys())
    if (name !== "_website" && !Object.hasOwn(form.fields, name)) throw new InvalidInput(422);
  const answers: Answer[] = [];
  const invalid: Record<string, FieldError> = {};
  for (const [name, field] of Object.entries(form.fields)) {
    const value = input.get(name);
    if (value === undefined || (typeof value === "string" && !value.trim())) {
      if (field.required)
        invalid[name] = field.type === "consent" ? "consent_required" : "required";
      continue;
    }
    const label = field.label;
    if (field.type === "consent") {
      if (value === true || (encoded && (value === "true" || value === "on")))
        answers.push({ name, label, value: true });
      else if (value !== false || field.required)
        invalid[name] = field.required ? "consent_required" : "invalid";
      continue;
    }
    const limit = field.maxLength ?? defaultLengths[field.type];
    if (
      typeof value !== "string" ||
      /[\ud800-\udfff]/u.test(value) ||
      /\p{Cc}/u.test(value.replace(/[\r\n\t]/g, "")) ||
      (field.type !== "textarea" && /[\r\n]/.test(value))
    ) {
      invalid[name] = "invalid";
      continue;
    }
    const text = value.trim();
    const normalized = field.type === "url" && text.length <= limit ? webLink(text) : text;
    if (normalized === undefined) invalid[name] = "invalid";
    else if (normalized.length > limit || (field.type === "email" && normalized.length > 254))
      invalid[name] = "too_long";
    else if (field.type === "email" && !email.safeParse(normalized).success)
      invalid[name] = "invalid_email";
    else answers.push({ name, label, value: normalized });
  }
  if (Object.keys(invalid).length || !answers.length) throw new InvalidInput(422, invalid);
  return answers;
}
