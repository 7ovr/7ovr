import { z } from "zod";

const label = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .regex(/^[^\p{Cc}\ud800-\udfff]+$/u);
const field = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.enum(["text", "email", "textarea", "tel", "url"]),
    label,
    required: z.boolean().optional(),
    maxLength: z.number().int().min(1).max(10000).optional(),
  }),
  z.strictObject({ type: z.literal("consent"), label, required: z.boolean().optional() }),
]);

export type Field = z.infer<typeof field>;
export interface Form {
  label: string;
  fields: Readonly<Record<string, Field>>;
}
export type Forms = Readonly<Record<string, Form>>;
type Value<F extends Field> = F extends { type: "consent" }
  ? F extends { required: true }
    ? true
    : boolean
  : string;
export type FormValues<F extends Form> = {
  -readonly [
    K in keyof F["fields"] as F["fields"][K] extends { required: true } ? K : never
  ]: Value<F["fields"][K]>;
} & {
  -readonly [
    K in keyof F["fields"] as F["fields"][K] extends { required: true } ? never : K
  ]?: Value<F["fields"][K]>;
};

function checkNames(entries: object) {
  const names = Object.keys(entries);
  if (Object.getPrototypeOf(entries) !== Object.prototype || !names.length || names.length > 50)
    throw new Error("Expected between 1 and 50 definitions");
  for (const name of names)
    if (
      !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(name) ||
      name in Object.prototype ||
      name === "prototype"
    )
      throw new Error("Invalid form or field name");
}

export function defineForms<const F extends Forms>(forms: F): F {
  checkNames(forms);
  for (const form of Object.values(forms)) {
    label.parse(form.label);
    checkNames(form.fields);
    for (const entry of Object.values(form.fields)) field.parse(entry);
  }
  return forms;
}

const fieldError = z.enum(["required", "invalid", "invalid_email", "too_long", "consent_required"]);
export type FieldError = z.infer<typeof fieldError>;
export type FieldErrors<F extends Form> = Partial<Record<keyof F["fields"] & string, FieldError>>;
export type SubmissionResult<F extends Form> =
  | { ok: true }
  | { ok: false; error: "invalid_submission"; fieldErrors: FieldErrors<F> }
  | { ok: false; error: "rate_limited"; retryAfter: number }
  | { ok: false; error: "body_too_large" | "request_denied" | "unavailable" };

export function localPath(path: string) {
  if (typeof path !== "string" || !/^\/(?!\/)/.test(path) || /[\\\p{Cc}]/u.test(path))
    throw new Error("Expected a local path");
  return path;
}

function pickErrors<K extends string>(
  fields: Readonly<Record<K, Field>>,
  codes: Record<string, FieldError>,
) {
  const errors: Partial<Record<K, FieldError>> = {};
  for (const key in fields) {
    const code = codes[key];
    if (Object.hasOwn(fields, key) && Object.hasOwn(codes, key) && code) errors[key] = code;
  }
  return errors;
}

const validation = z.object({
  error: z.literal("invalid_submission"),
  fieldErrors: z.record(z.string(), fieldError),
});
const accepted = z.object({ accepted: z.literal(true) });

export function createSubmitter<const F extends Form>(form: F, path: `/${string}`) {
  localPath(path);
  return async function submit(
    values: FormValues<F>,
    signal?: AbortSignal,
  ): Promise<SubmissionResult<F>> {
    let response: Response;
    try {
      response = await fetch(path, {
        method: "POST",
        mode: "same-origin",
        credentials: "omit",
        redirect: "error",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(values),
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      return { ok: false, error: "unavailable" };
    }
    if (response.status === 429) {
      const retryAfter = Number(response.headers.get("retry-after"));
      return {
        ok: false,
        error: "rate_limited",
        retryAfter: Number.isSafeInteger(retryAfter) && retryAfter > 0 ? retryAfter : 60,
      };
    }
    if (response.status === 413) return { ok: false, error: "body_too_large" };
    if (response.status === 403) return { ok: false, error: "request_denied" };
    const body: unknown = await response.json().catch(() => null);
    signal?.throwIfAborted();
    if (response.status === 202 && accepted.safeParse(body).success) return { ok: true };
    if (response.status === 422) {
      const result = validation.safeParse(body);
      if (result.success) {
        const fieldErrors = pickErrors<keyof F["fields"] & string>(
          form.fields,
          result.data.fieldErrors,
        );
        return { ok: false, error: "invalid_submission", fieldErrors };
      }
    }
    return { ok: false, error: "unavailable" };
  };
}
