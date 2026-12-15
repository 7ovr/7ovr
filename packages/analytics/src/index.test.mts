import { connect } from "@7ovr/core/postgres";
import {
  createAnalytics,
  type AnalyticsOptions,
  type ReportQuery,
  type RetentionResult,
} from "@7ovr/analytics";
import { ConsentPanel, PageView } from "@7ovr/analytics/react";
import { createAnalyticsClient } from "@7ovr/analytics/client";
import type { ComponentProps } from "react";

type Assert<T extends true> = T;
type Accepts<Props, Value> = Value extends Props ? true : false;
type Rejects<Props, Value> = Value extends Props ? false : true;
const authorizeAdmin = async (_request: Request, _method: "GET" | "POST") => {};
const pool = connect("postgresql://localhost/analytics");
const analytics = createAnalytics({ pool, authorizeAdmin, authNamespace: "cms" });
const page = analytics.page("/");
const leave: () => void = createAnalyticsClient().track({ path: "/", signature: "a".repeat(22) });

export type Contracts = [
  Assert<Accepts<AnalyticsOptions, { pool: typeof pool }>>,
  Assert<Accepts<AnalyticsOptions, { databaseUrl: string; passwordHash: string }>>,
  Assert<Rejects<AnalyticsOptions, { pool: typeof pool; databaseUrl: string }>>,
  Assert<
    Rejects<
      AnalyticsOptions,
      { authorizeAdmin: typeof authorizeAdmin; passwordHash: string; authNamespace: "cms" }
    >
  >,
  Assert<
    Rejects<AnalyticsOptions, { authorizeAdmin: typeof authorizeAdmin; authNamespace: "analytics" }>
  >,
  Assert<Rejects<AnalyticsOptions, { authNamespace: "crm" }>>,
  Assert<
    Accepts<
      AnalyticsOptions,
      {
        previousSecret: string;
        excludedPaths: ["/private"];
        timeouts: { collectionMs: number; reportMs: number };
      }
    >
  >,
  Assert<Rejects<AnalyticsOptions, { excludedPaths: ["private"] }>>,
  Assert<Accepts<typeof leave, () => void>>,
  Assert<Accepts<ComponentProps<typeof PageView>, { page: typeof page }>>,
  Assert<Rejects<ComponentProps<typeof ConsentPanel>, { position: "center" }>>,
  Assert<Accepts<ReportQuery, {}>>,
  Assert<Accepts<ReportQuery, { preset: "7d"; page: 2; pageSize: 50; sort: "path" }>>,
  Assert<Accepts<ReportQuery, { from: string; to: string; direction: "asc" }>>,
  Assert<Rejects<ReportQuery, { preset: "7d"; from: string; to: string }>>,
  Assert<Rejects<ReportQuery, { from: string }>>,
  Assert<Rejects<ReportQuery, { preset: "14d" }>>,
  Assert<Rejects<ReportQuery, { pageSize: 30 }>>,
  Assert<Rejects<ReportQuery, { page: "2" }>>,
  Assert<Rejects<ReportQuery, { sort: "date" }>>,
  Assert<
    Accepts<
      RetentionResult & { analyzed: boolean },
      Awaited<ReturnType<typeof analytics.purgeExpired>>
    >
  >,
  Assert<
    Accepts<
      RetentionResult,
      {
        cutoff: string;
        matched: number;
        deleted: number;
        gaps: number;
        paths: number;
        more: boolean;
        remaining: boolean;
      }
    >
  >,
  Assert<
    Accepts<
      ComponentProps<typeof ConsentPanel>,
      { position: "top-left"; language: "pl"; copy: { accept: string } }
    >
  >,
];
