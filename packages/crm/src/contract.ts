import { z } from "zod";

export const csvLimits = { rows: 5000, mebibytes: 10 } as const;
export const answer = z.strictObject({
  name: z.string(),
  label: z.string(),
  value: z.union([z.string(), z.boolean()]),
});
export type Answer = z.infer<typeof answer>;
export const pageSizes = [10, 25, 50, 100] as const;
export type PageSize = (typeof pageSizes)[number];
export const folder = z.enum([
  "inbox",
  "unread",
  "read",
  "archived",
  "flagged",
  "awaiting",
  "all",
  "contacts",
]);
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
    "uncontacted",
    "flag",
    "unflag",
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
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
function knownTimeZone(timeZone: string) {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone }));
  } catch {
    return false;
  }
}
const filters = {
  status: inboxStatus,
  query: search.shape.query.optional(),
  form: key.optional(),
  direction,
  delimiter: z.enum([",", ";"]),
  language: z.enum(["en", "pl"]).optional(),
  timeZone: z.string().max(64).refine(knownTimeZone).optional(),
};
export const exportOptions = z.discriminatedUnion("kind", [
  z.strictObject({ ...filters, kind: z.literal("enquiries"), sort: submissionSort }),
  z.strictObject({ ...filters, kind: z.literal("contacts"), sort: contactSort }),
  z.strictObject({
    ...filters,
    kind: z.literal("consent"),
    sort: submissionSort,
    form: key,
    field: key,
    email: key,
  }),
]);
export type ExportOptions = z.infer<typeof exportOptions>;
const exportCsv = z.strictObject({ action: z.literal("export"), options: exportOptions });
const fieldInfo = z.object({ name: key, label: z.string() });
export const command = z.discriminatedUnion("action", [
  mutation,
  search,
  deleteContact,
  setOwnerAlerts,
  exportCsv,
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
  flagged: z.boolean().optional(),
  lastContactAt: z.iso.datetime().nullable().optional(),
  retentionMonths: z.number().optional(),
  retentionHold: z.boolean().optional(),
});
export const detail = summary.extend({
  answers: z.array(answer),
  phoneFields: z.array(z.string()).optional(),
  linkFields: z.array(z.string()).optional(),
  messageField: z.string().nullable().optional(),
});
export type Detail = z.infer<typeof detail>;
export const listing = z.object({
  locatedPage: z.int().positive().optional(),
  ownerAlerts: z.boolean().optional(),
  forms: z.array(
    fieldInfo.extend({
      consent: z.array(fieldInfo).optional(),
      emails: z.array(fieldInfo).optional(),
    }),
  ),
  items: z.array(summary),
  next: z.string().nullable(),
  unread: unreadCount.shape.unread,
  auth: z.enum(["cms", "crm"]),
});
export type Listing = z.infer<typeof listing>;
