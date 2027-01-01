import { z } from "zod";
import { isDay, rangePresets, type RangePreset } from "@/day";

export const pageSizes = [10, 25, 50, 100] as const;
export type PageSize = (typeof pageSizes)[number];
export const sortColumns = z.enum(["visitors", "views", "path"]);
export type SortColumn = z.infer<typeof sortColumns>;
export const direction = z.enum(["asc", "desc"]);
export type Direction = z.infer<typeof direction>;
export const preset = z.enum(rangePresets);
export const day = z.string().refine(isDay, "Expected YYYY-MM-DD");
export const localPathLimit = 500;
export const gapReasons = z.enum(["overloaded", "unavailable", "storage"]);
export type GapReason = z.infer<typeof gapReasons>;

export const reportQuery = z
  .strictObject({
    filter: z
      .string()
      .max(512)
      .regex(/^[^\p{Cc}]*$/u)
      .optional(),
    comparePages: z.literal("1").optional(),
    format: z.literal("csv").optional(),
    delimiter: z.enum([",", ";"]).optional(),
    language: z.enum(["en", "pl"]).optional(),
    preset: preset.optional(),
    from: day.optional(),
    to: day.optional(),
    sort: sortColumns.default("views"),
    direction: direction.default("desc"),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().pipe(z.literal(pageSizes)).default(25),
  })
  .refine(
    (query) =>
      query.preset
        ? query.from === undefined && query.to === undefined
        : (query.from === undefined) === (query.to === undefined),
    "Use a preset or both from and to",
  );
type ReportRange =
  | { preset?: RangePreset; from?: never; to?: never }
  | { preset?: never; from: string; to: string };
type CompatibleQuery<Query extends z.input<typeof reportQuery>> = Query;
export type ReportQuery = CompatibleQuery<
  {
    filter?: string;
    comparePages?: "1";
    format?: "csv";
    delimiter?: "," | ";";
    language?: "en" | "pl";
    sort?: SortColumn;
    direction?: Direction;
    page?: number;
    pageSize?: PageSize;
  } & ReportRange
>;

const count = z.number().int().nonnegative();
const totals = z.object({ visitors: count, views: count });
const gaps = z.array(z.object({ day, reason: gapReasons }));
const comparison = z.discriminatedUnion("status", [
  z.object({ status: z.literal("retention") }),
  z.object({ status: z.literal("insufficient_history"), from: day, to: day }),
  z.object({ status: z.literal("available"), from: day, to: day, totals, gaps }),
]);
export type Comparison = z.infer<typeof comparison>;

export const report = z.object({
  auth: z.enum(["analytics", "cms", "crm"]),
  enabled: z.boolean(),
  timeZone: z.string(),
  today: day,
  retentionDays: z.number().int().positive(),
  retainedFrom: day,
  range: z.object({ from: day, to: day, preset: preset.nullable(), clamped: z.boolean() }),
  totals,
  comparison: comparison.optional(),
  days: z.array(z.object({ day, visitors: count, views: count })),
  paths: z.object({
    items: z.array(
      z.object({ path: z.string(), visitors: count, views: count, previous: totals.optional() }),
    ),
    total: count,
    complete: z.boolean(),
  }),
  gaps,
  storage: z.object({
    bytes: z.number().nonnegative(),
    allocatedBytes: z.number().nonnegative(),
    budgetBytes: z.number().positive(),
    state: z.enum(["ok", "warning", "full"]),
  }),
});
export type Report = z.infer<typeof report>;
