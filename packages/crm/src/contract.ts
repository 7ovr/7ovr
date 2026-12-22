import { z } from "zod";

export const answer = z.strictObject({
  name: z.string(),
  label: z.string(),
  value: z.union([z.string(), z.boolean()]),
});
export type Answer = z.infer<typeof answer>;
export const pageSizes = [10, 25, 50, 100] as const;
export type PageSize = (typeof pageSizes)[number];
export const folder = z.enum(["inbox", "unread", "read", "archived", "all", "contacts"]);
export type Folder = z.infer<typeof folder>;
export const inboxStatus = folder.exclude(["contacts"]);
export const submissionSort = z.enum(["form", "submission", "received", "status"]);
export const historySort = z.enum(["form", "message", "received", "status"]);
export const contactSort = z.enum(["name", "email", "submissions", "received"]);
export const direction = z.enum(["asc", "desc"]);
export type Sort = {
  column:
    | z.infer<typeof submissionSort>
    | z.infer<typeof contactSort>
    | z.infer<typeof historySort>;
  direction: z.infer<typeof direction>;
};
export const mutation = z.strictObject({
  id: z.uuid(),
  action: z.enum([
    "read",
    "unread",
    "archive",
    "restore",
    "delete",
    "hold",
    "release",
    "contacted",
  ]),
});
export type Mutation = z.infer<typeof mutation>;
export const search = z.strictObject({
  action: z.literal("search"),
  query: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\p{Cc}\ud800-\udfff]+$/u),
});
export type Search = z.infer<typeof search>;
export const deleteContact = z.strictObject({
  action: z.literal("deleteContact"),
  id: z.uuid(),
  email: z.string().min(1).max(254),
  submissions: z.number().int().positive(),
});
export type DeleteContact = z.infer<typeof deleteContact>;
export const setOwnerAlerts = z.strictObject({
  action: z.literal("setOwnerAlerts"),
  enabled: z.boolean(),
  revision: z.string().max(100),
});
export type SetOwnerAlerts = z.infer<typeof setOwnerAlerts>;
export const alertSettings = z.strictObject({
  recipient: z.string(),
  enabled: z.boolean(),
  revision: z.string(),
  suppressed: z.number(),
  status: z.enum(["changed", "off", "failed", "limit", "pending", "accepted", "ready"]),
});
export type AlertSettings = z.infer<typeof alertSettings>;
export const command = z.discriminatedUnion("action", [
  mutation,
  search,
  deleteContact,
  setOwnerAlerts,
]);
export const unreadCount = z.strictObject({ unread: z.number().int().nonnegative() });
export const summary = z.object({
  id: z.uuid(),
  form: z.string(),
  label: z.string(),
  preview: z.string(),
  submissions: z.number().int().positive().optional(),
  contactName: z.string().nullable().optional(),
  senderEmail: z.string().nullable().optional(),
  message: z.string().nullable().optional(),
  createdAt: z.iso.datetime(),
  read: z.boolean(),
  archived: z.boolean(),
});
export const detail = summary.extend({
  answers: z.array(answer),
  retentionMonths: z.number().optional(),
  retentionHold: z.boolean().optional(),
  lastContactAt: z.iso.datetime().nullable().optional(),
});
export type Detail = z.infer<typeof detail>;
export const listing = z.object({
  ownerAlerts: z.boolean().optional(),
  forms: z.array(z.object({ name: z.string(), label: z.string() })),
  items: z.array(summary),
  next: z.string().nullable(),
  unread: unreadCount.shape.unread,
  auth: z.enum(["cms", "crm"]),
});
export type Listing = z.infer<typeof listing>;
