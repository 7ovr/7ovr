import { z } from "zod";
import { createAdminAuth, type AuthorizeAdmin } from "@7ovr/core/auth";
import { openDatabase, type Pool } from "@7ovr/core/postgres";
import {
  AccessError,
  BodyTimeoutError,
  BodyTooLargeError,
  createOriginGuard,
  createRequestGate,
  privateJson as json,
  readBody,
  type ClientAddress,
  type TrafficPolicy,
} from "@7ovr/core/security";
import type { AnalyticsPage } from "@/client";
import { reportCsv, exportLimit } from "@/report-csv";
import { localPathLimit, reportQuery, type Report } from "@/contract";
import { createCollector, storageState } from "@/collector";
import { defaultPreset, localDay, resolveRange, retentionCutoff, validateTimeZone } from "@/day";
import { canonicalPath, excludedPathList, isExcluded } from "@/path";
import {
  bounded,
  eraseVisitor,
  visitorDigest,
  recordMeasuredView,
  purgeBefore,
  createReportReader,
  recordView,
  refreshStatistics,
  within,
  type RetentionCleanup,
  type RetentionResult,
  type View,
} from "@/postgres";
import {
  deriveKeys,
  issueVisitor,
  readCookie,
  signaturePattern,
  signPage,
  verifyPage,
  readGrant,
  type Grant,
  visitorCookie,
  visitorCookieName,
  type SigningKeys,
} from "@/signing";
import { createWorkLimit, type HoldWork } from "@/work";

export { migrate, type RetentionCleanup, type RetentionResult } from "@/postgres";
export type { AnalyticsPage } from "@/client";
export type { Report, ReportQuery, GapReason } from "@/contract";

export type AnalyticsOperation = "view" | "consent" | "report";

export interface AnalyticsTraffic {
  allow?: (request: Request, operation: AnalyticsOperation) => boolean | Promise<boolean>;
  concurrentRequests?: number;
}

export interface AnalyticsTimeouts {
  collectionMs?: number;
  reportMs?: number;
}

export type AnalyticsOptions = {
  origin?: string;
  secret?: string;
  previousSecret?: string;
  timeZone?: string;
  retentionDays?: number;
  consentDays?: number;
  consentVersion?: number;
  storageBudgetMb?: number;
  enabled?: boolean;
  excludedPaths?: readonly `/${string}`[];
  isBot?: false | ((userAgent: string) => boolean);
  traffic?: AnalyticsTraffic;
  timeouts?: AnalyticsTimeouts;
  loginTraffic?: TrafficPolicy;
  clientAddress?: ClientAddress;
  onWarning?: (message: string) => void;
} & ({ pool: Pool; databaseUrl?: never } | { pool?: never; databaseUrl?: string }) &
  (
    | { authorizeAdmin: AuthorizeAdmin; authNamespace: "cms" | "crm"; passwordHash?: never }
    | { authorizeAdmin?: never; authNamespace?: never; passwordHash?: string }
  );

const maxBodyBytes = 1024;
const disabledRetrySeconds = 3600;
const misconfiguredRetrySeconds = 300;
const consentSignal = "x-7ovr-analytics";
const botPattern =
  /bot\b|bot\/|crawl|spider|slurp|scrape|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|whatsapp|telegram|discord|pingdom|uptime|monitor|curl\/|wget\/|python-|go-http-client|java\/|okhttp|axios|node-fetch|undici|httpclient|libwww|phantomjs|selenium|playwright|puppeteer/i;

export function isLikelyBot(userAgent: string) {
  return !userAgent.trim() || botPattern.test(userAgent);
}

function integerSetting(
  value: number | undefined,
  variable: string,
  fallback: number,
  min: number,
  max: number,
) {
  const raw = value ?? (process.env[variable] ? Number(process.env[variable]) : fallback);
  if (!Number.isSafeInteger(raw) || raw < min || raw > max)
    throw new RangeError(`Expected ${variable} between ${min} and ${max}`);
  return raw;
}

function boundedSetting(value: number | undefined, name: string, fallback: number, max: number) {
  const raw = value ?? fallback;
  if (!Number.isSafeInteger(raw) || raw < 100 || raw > max)
    throw new RangeError(`Expected ${name} between 100 and ${max}`);
  return raw;
}

const viewInput = z.strictObject({
  path: z.string().min(1).max(512),
  signature: z.string().regex(signaturePattern),
});
const consentInput = z.strictObject({
  decision: z.literal("granted"),
  version: z.number().int().positive().default(1),
});

function empty(status: number, headers: Record<string, string> = {}) {
  return new Response(null, {
    status,
    headers: { "cache-control": "private, no-store", ...headers },
  });
}

function paused(retryAfterMs: number, status = 204) {
  return empty(status, {
    [consentSignal]: "paused",
    "retry-after": String(Math.ceil(retryAfterMs / 1000)),
  });
}

function isJson(request: Request) {
  return (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json"
  );
}

function crossSite(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  return site !== null && site !== "same-origin";
}

function prefetch(request: Request) {
  return ["sec-purpose", "purpose"].some((name) =>
    /(?:^|[,;])\s*(?:prefetch|prerender)\s*(?:[,;]|$)/i.test(request.headers.get(name) ?? ""),
  );
}

export function createAnalytics(options: AnalyticsOptions = {}) {
  if (options.pool !== undefined && options.databaseUrl !== undefined)
    throw new Error("Provide either a database URL or a pool");
  if (options.authorizeAdmin && options.passwordHash !== undefined)
    throw new Error("Choose one admin authentication mode");
  if (Object.hasOwn(options, "authorizeAdmin") && typeof options.authorizeAdmin !== "function")
    throw new Error("Expected an authorizeAdmin function");
  if (options.authorizeAdmin && options.authNamespace !== "cms" && options.authNamespace !== "crm")
    throw new Error('Set authNamespace to "cms" or "crm" for shared sign-in');
  if (!options.authorizeAdmin && options.authNamespace !== undefined)
    throw new Error("authNamespace requires authorizeAdmin");
  const timeZone = validateTimeZone(options.timeZone ?? process.env.ANALYTICS_TIME_ZONE ?? "UTC");
  const retentionDays = integerSetting(
    options.retentionDays,
    "ANALYTICS_RETENTION_DAYS",
    365,
    1,
    3650,
  );
  const consentDays = integerSetting(options.consentDays, "ANALYTICS_CONSENT_DAYS", 365, 1, 400);
  const consentVersion = integerSetting(
    options.consentVersion,
    "ANALYTICS_CONSENT_VERSION",
    1,
    1,
    2147483647,
  );
  const budgetBytes =
    integerSetting(options.storageBudgetMb, "ANALYTICS_STORAGE_BUDGET_MB", 250, 1, 1048576) *
    1048576;
  const collectionMs = boundedSetting(
    options.timeouts?.collectionMs,
    "timeouts.collectionMs",
    2000,
    10000,
  );
  const reportMs = boundedSetting(options.timeouts?.reportMs, "timeouts.reportMs", 5000, 30000);
  const excludedPaths = excludedPathList(options.excludedPaths);
  const isBot = options.isBot === false ? () => false : (options.isBot ?? isLikelyBot);
  if (typeof isBot !== "function") throw new Error("Expected isBot to be a function or false");
  const concurrentRequests = options.traffic?.concurrentRequests ?? 4;
  const runWork = createWorkLimit(concurrentRequests);
  const warn = options.onWarning ?? ((message: string) => console.warn(message));
  const mode = options.authorizeAdmin ? options.authNamespace! : "analytics";
  const rejected = new WeakSet<Request>();
  function gate(operation: AnalyticsOperation) {
    const allow = options.traffic?.allow;
    return createRequestGate("submission", {
      concurrentSubmissions: concurrentRequests,
      ...(allow && {
        allow: async (request: Request) => {
          const result = await allow(request, operation);
          if (result !== true) rejected.add(request);
          return result;
        },
      }),
    });
  }
  const admitView = gate("view");
  const admitConsent = gate("consent");
  const admitReport = gate("report");
  const collector = createCollector({ budgetBytes, warn, clock: Date.now });
  const warned = new Set<string>();
  function warnOnce(message: string) {
    if (warned.has(message) || warned.size > 32) return;
    warned.add(message);
    warn(message);
  }

  function required(value: string | undefined, name: string) {
    if (!value) {
      warnOnce("7Ovr Analytics: configure " + name + " on the server.");
      throw new Error("Missing " + name);
    }
    return value;
  }
  let database: ReturnType<typeof openDatabase> | undefined;
  function pool() {
    database ??= openDatabase(
      options.pool ?? required(options.databaseUrl ?? process.env.DATABASE_URL, "DATABASE_URL"),
    );
    return database.pool;
  }
  function origin() {
    const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const fallback =
      mode === "cms" ? (production ? "https://" + production : process.env.CMS_ORIGIN) : undefined;
    return required(options.origin ?? process.env.SITE_URL ?? fallback, "SITE_URL");
  }
  function secret() {
    const value = required(options.secret ?? process.env.BETTER_AUTH_SECRET, "BETTER_AUTH_SECRET");
    if (value.length < 32) {
      warnOnce("7Ovr Analytics: set BETTER_AUTH_SECRET to at least 32 characters.");
      throw new Error("Expected a secret of at least 32 characters");
    }
    return value;
  }
  let cached: { secret: string; previous: string | undefined; keys: SigningKeys } | undefined;
  function keys() {
    const current = secret();
    const previous = options.previousSecret ?? (process.env.ANALYTICS_PREVIOUS_SECRET || undefined);
    if (cached?.secret !== current || cached.previous !== previous)
      cached = { secret: current, previous, keys: deriveKeys(current, previous) };
    return cached.keys;
  }
  let guard: { origin: string; check: (request: Request) => void } | undefined;
  function checkOrigin(request: Request) {
    const site = origin();
    if (guard?.origin !== site) {
      try {
        guard = { origin: site, check: createOriginGuard(site) };
      } catch (error) {
        warnOnce("7Ovr Analytics: set SITE_URL to the canonical origin without a path.");
        throw error;
      }
    }
    guard.check(request);
    return site;
  }
  function enabled() {
    return options.enabled ?? process.env.ANALYTICS_ENABLED?.trim().toLowerCase() !== "false";
  }
  let standalone: ReturnType<typeof createAdminAuth> | undefined;
  function auth() {
    if (standalone) return standalone;
    const connection = pool();
    const settings = {
      namespace: "analytics",
      ...(options.loginTraffic && { traffic: options.loginTraffic }),
      ...(options.clientAddress && { clientAddress: options.clientAddress }),
      origin: origin(),
      secret: secret(),
      passwordHash: required(
        options.passwordHash ?? process.env.ANALYTICS_ADMIN_PASSWORD_HASH,
        "ANALYTICS_ADMIN_PASSWORD_HASH",
      ),
    };
    try {
      standalone = createAdminAuth(connection, settings);
    } catch (error) {
      warnOnce("7Ovr Analytics: check SITE_URL, ANALYTICS_ADMIN_PASSWORD_HASH and login limits.");
      throw error;
    }
    return standalone;
  }
  const authorizeAdmin: AuthorizeAdmin = (request, method) =>
    options.authorizeAdmin
      ? options.authorizeAdmin(request, method)
      : auth().authorize(request, method);
  function today() {
    return localDay(new Date(), timeZone);
  }
  function secure(site: string) {
    return site.startsWith("https:");
  }
  function overloaded(response: Response, request: Request, gapDay: string) {
    if (response.status === 429 && !rejected.has(request)) collector.noteGap(gapDay, "overloaded");
    return response;
  }

  function page(pathname: string): AnalyticsPage | null {
    if (!enabled()) return null;
    try {
      const path = canonicalPath(pathname);
      if (isExcluded(path, excludedPaths)) return null;
      return { path, signature: signPage(keys(), path) };
    } catch (error) {
      warnOnce(
        "7Ovr Analytics skipped a page: " + (error instanceof Error ? error.message : "error"),
      );
      return null;
    }
  }

  let pending: { day: string; views: View[]; result: Promise<Response> } | undefined;

  async function record(day: string, path: string, grant: Grant, hold: HoldWork) {
    const view = { day, path, ...grant, digest: visitorDigest(grant.visitor) };
    if (pending?.day === day) {
      pending.views.push(view);
      return (await pending.result).clone();
    }
    const views = [view];
    const result = flush(day, views, hold);
    pending = { day, views, result };
    try {
      return await result;
    } finally {
      if (pending?.views === views) pending = undefined;
    }
  }

  async function flush(day: string, views: View[], hold: HoldWork) {
    function sealBatch() {
      if (pending?.views === views) pending = undefined;
      return views.map((view) => view.digest);
    }
    let recorded = false;
    const reason = await collector.admit(Date.now(), day, async (gaps) => {
      const measurement = await bounded(
        pool(),
        Date.now() + collectionMs,
        (client) => recordMeasuredView(client, views, gaps, budgetBytes),
        { hold, visitorLock: sealBatch },
      );
      recorded = measurement.used < budgetBytes;
      return measurement;
    });
    if (recorded) {
      collector.succeeded();
      return empty(204);
    }
    if (reason) {
      collector.noteGap(day, reason);
      return paused(collector.retryAfterMs(Date.now()));
    }
    const gaps = collector.takeGaps();
    try {
      await bounded(
        pool(),
        Date.now() + collectionMs,
        (client) => recordView(client, views, gaps),
        { hold, visitorLock: sealBatch },
      );
      collector.succeeded();
      return empty(204);
    } catch {
      collector.restoreGaps(gaps);
      collector.failed(Date.now(), day);
      return paused(collector.retryAfterMs(Date.now()), 503);
    }
  }

  async function viewHandler(request: Request): Promise<Response> {
    if (request.method !== "POST") return empty(405, { allow: "POST" });
    if (!enabled()) return paused(disabledRetrySeconds * 1000);
    let site: string;
    let signing: SigningKeys;
    try {
      signing = keys();
      site = checkOrigin(request);
    } catch (error) {
      return error instanceof AccessError
        ? empty(403)
        : paused(misconfiguredRetrySeconds * 1000, 503);
    }
    if (crossSite(request)) return empty(403);
    if (!isJson(request)) return empty(415);
    if (prefetch(request)) return empty(204);
    const now = Date.now();
    const visitor = readGrant(
      signing,
      readCookie(request.headers.get("cookie"), visitorCookieName(secure(site))),
      now,
    );
    if (!visitor || visitor.version !== consentVersion)
      return empty(204, { [consentSignal]: "consent-required" });
    if (isBot(request.headers.get("user-agent") ?? "")) return empty(204);
    const day = localDay(new Date(now), timeZone);
    const response = await admitView(request, async () => {
      let input: z.infer<typeof viewInput>;
      try {
        const body = await readBody(request, maxBodyBytes, collectionMs);
        input = viewInput.parse(JSON.parse(body.toString("utf8")));
      } catch (error) {
        if (error instanceof BodyTooLargeError) return empty(413);
        if (error instanceof BodyTimeoutError) return empty(408);
        return empty(400);
      }
      let path: string;
      try {
        path = canonicalPath(input.path);
      } catch {
        return empty(400);
      }
      if (path !== input.path || !verifyPage(signing, path, input.signature)) return empty(400);
      if (isExcluded(path, excludedPaths)) return empty(400);
      return runWork(
        "view",
        (hold) => record(day, path, visitor, hold),
        () => empty(429),
      );
    });
    return overloaded(response, request, day);
  }

  async function withdraw(request: Request) {
    let site: string | undefined;
    try {
      site = checkOrigin(request);
    } catch (error) {
      if (error instanceof AccessError) return empty(403);
    }
    if (crossSite(request)) return empty(403);
    const https = secure(site ?? new URL(request.url).origin);
    const name = visitorCookieName(https);
    const clear = () => empty(204, { "set-cookie": visitorCookie(name, "", 0, https) });
    const value = readCookie(request.headers.get("cookie"), name);
    if (!value) return clear();
    try {
      if (!site) return empty(503);
      const grant = readGrant(keys(), value, Date.now());
      if (!grant) return clear();
      return await runWork(
        "view",
        async (hold) => {
          await eraseVisitor(pool(), grant, hold);
          return clear();
        },
        () => empty(429),
      );
    } catch {
      // Keep the lookup credential until erasure commits. The browser has
      // already stopped tracking and will retry on reconnect or the next visit.
      return empty(503);
    }
  }

  async function consentHandler(request: Request): Promise<Response> {
    if (request.method === "DELETE") return withdraw(request);
    if (request.method !== "POST") return empty(405, { allow: "POST, DELETE" });
    let site: string;
    let signing: SigningKeys;
    try {
      signing = keys();
      site = checkOrigin(request);
    } catch (error) {
      return empty(error instanceof AccessError ? 403 : 503);
    }
    if (crossSite(request)) return empty(403);
    if (!isJson(request)) return empty(415);
    return admitConsent(request, async () => {
      try {
        const body = await readBody(request, maxBodyBytes, collectionMs);
        const input = consentInput.parse(JSON.parse(body.toString("utf8")));
        if (input.version !== consentVersion) return empty(409);
      } catch (error) {
        if (error instanceof BodyTooLargeError) return empty(413);
        if (error instanceof BodyTimeoutError) return empty(408);
        return empty(400);
      }
      if (!enabled()) return paused(disabledRetrySeconds * 1000, 503);
      const now = Date.now();
      const current = readCookie(request.headers.get("cookie"), visitorCookieName(secure(site)));
      const previous = readGrant(signing, current, now);
      const issued = issueVisitor(signing, now, consentDays, consentVersion, previous);
      const response = json({ consent: "granted", expiresAt: issued.expiresAt });
      response.headers.set(
        "set-cookie",
        visitorCookie(
          visitorCookieName(secure(site)),
          issued.value,
          Math.floor(issued.expiresAt / 1000) - Math.floor(now / 1000),
          secure(site),
        ),
      );
      return response;
    });
  }

  const readReport = createReportReader();
  let prunedSinceAnalyze = 0;

  async function report(request: Request, hold: HoldWork): Promise<Response> {
    const deadline = Date.now() + reportMs;
    const query = reportQuery.parse(
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    const current = today();
    const retainedFrom = retentionCutoff(current, retentionDays);
    const range = resolveRange(
      query.from && query.to
        ? { from: query.from, to: query.to }
        : { preset: query.preset ?? defaultPreset },
      current,
      retainedFrom,
    );
    if (request.signal.aborted) return empty(204);
    const authorization = Promise.resolve().then(() => authorizeAdmin(request, "GET"));
    hold(authorization);
    if ((await within(authorization, deadline)) !== undefined) throw new AccessError(403);
    if (request.signal.aborted) return empty(204);
    const data = await bounded(
      pool(),
      deadline,
      (client) =>
        readReport(client, {
          retainedFrom,
          from: range.from,
          to: range.to,
          sort: query.sort,
          direction: query.direction,
          pageSize: query.pageSize,
          offset: (query.page - 1) * query.pageSize,
          filter: query.filter
            ?.trim()
            .normalize("NFC")
            .replace(/\P{ASCII}+/gu, encodeURIComponent),
          comparePages: query.comparePages === "1" || query.format === "csv",
          localLimit: query.format === "csv" ? exportLimit : localPathLimit,
          budgetBytes,
        }),
      { readOnly: true, hold },
    );
    collector.observe(data.storage, Date.now());
    const result: Report = {
      auth: mode,
      enabled: enabled(),
      timeZone,
      today: current,
      retentionDays,
      retainedFrom,
      range,
      totals: data.totals,
      comparison: data.comparison,
      days: data.days,
      paths: data.paths,
      gaps: data.gaps,
      storage: {
        bytes: data.storage.used,
        allocatedBytes: data.storage.allocated,
        budgetBytes,
        state: storageState(data.storage.used, budgetBytes),
      },
    };
    if (query.format === "csv") {
      if (!data.paths.complete) return json({ error: "too_many_paths" }, 413);
      if (request.signal.aborted) return empty(204);
      const recheck = Promise.resolve().then(() => authorizeAdmin(request, "GET"));
      hold(recheck);
      if ((await within(recheck, deadline)) !== undefined) throw new AccessError(403);
      if (request.signal.aborted) return empty(204);
      return new Response(reportCsv(result), {
        headers: {
          "cache-control": "private, no-store",
          "content-type": "text/csv; charset=utf-8",
          "content-disposition":
            'attachment; filename="analytics-' + range.from + "-" + range.to + '.csv"',
          "x-content-type-options": "nosniff",
        },
      });
    }
    return json(result);
  }

  async function adminHandler(request: Request): Promise<Response> {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    if (request.signal.aborted || prefetch(request)) return empty(204);
    try {
      checkOrigin(request);
    } catch (error) {
      if (error instanceof AccessError)
        return json({ error: "request_denied", auth: mode }, error.status);
      return json({ error: "unavailable" }, 503);
    }
    return admitReport(request, () =>
      runWork(
        "report",
        async (hold) => {
          try {
            return await report(request, hold);
          } catch (error) {
            if (error instanceof AccessError)
              return json({ error: "request_denied", auth: mode }, error.status);
            if (error instanceof z.ZodError || error instanceof RangeError)
              return json({ error: "invalid_request" }, 400);
            return json({ error: "unavailable" }, 503);
          }
        },
        () => json({ error: "rate_limited" }, 429),
      ),
    );
  }

  return {
    page,
    viewHandler,
    consentHandler,
    adminHandler,
    authorizeAdmin,
    async authHandler(request: Request) {
      if (options.authorizeAdmin) return json({ error: "not_found" }, 404);
      try {
        return await auth().handler(request);
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    },
    async purgeExpired(
      policy: RetentionCleanup = {},
    ): Promise<RetentionResult & { analyzed: boolean }> {
      const result = await purgeBefore(pool(), retentionCutoff(today(), retentionDays), policy);
      if (!policy.apply) return { ...result, analyzed: false };
      prunedSinceAnalyze += result.deleted;
      if (result.more || prunedSinceAnalyze === 0) return { ...result, analyzed: false };
      const analyzed = await refreshStatistics(pool());
      if (analyzed) prunedSinceAnalyze = 0;
      return { ...result, analyzed };
    },
    settings: () => ({
      timeZone,
      retentionDays,
      consentDays,
      consentVersion,
      budgetBytes,
      excludedPaths,
      timeouts: { collectionMs, reportMs },
      enabled: enabled(),
    }),
    async close() {
      await database?.close();
    },
  };
}
