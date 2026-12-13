import { z } from "zod";

export const answer = z.strictObject({
  name: z.string(),
  label: z.string(),
  value: z.union([z.string(), z.boolean()]),
});
export type Answer = z.infer<typeof answer>;
export const folder = z.enum(["inbox", "unread", "archived"]);
export type Folder = z.infer<typeof folder>;
export const mutation = z.strictObject({
  id: z.uuid(),
  action: z.enum(["read", "unread", "archive", "restore", "delete"]),
});
export type Mutation = z.infer<typeof mutation>;
export const summary = z.object({
  id: z.uuid(),
  form: z.string(),
  label: z.string(),
  preview: z.string(),
  createdAt: z.iso.datetime(),
  read: z.boolean(),
  archived: z.boolean(),
});
export const detail = summary.extend({ answers: z.array(answer) });
export type Detail = z.infer<typeof detail>;
export const listing = z.object({
  forms: z.array(z.object({ name: z.string(), label: z.string() })),
  items: z.array(summary),
  next: z.string().nullable(),
  unread: z.number().int().nonnegative(),
  auth: z.enum(["cms", "crm"]),
});
export type Listing = z.infer<typeof listing>;
