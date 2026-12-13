import { z } from "zod";

const label = z.string().trim().min(1).max(500);
const field = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.enum(["text", "email", "textarea", "tel"]),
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
