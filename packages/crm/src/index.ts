import { isIP } from "node:net";
import { z } from "zod";
import { createAdminAuth } from "@7ovr/core/auth";
import { openDatabase, type Pool } from "@7ovr/core/postgres";
import { AccessError, BodyTooLargeError, createOriginGuard, readBody } from "@7ovr/core/security";
import { defineForms, localPath, type Forms } from "@/forms";
import { folder, command } from "@/contract";
import {
  acceptAttempt,
  change,
  countUnread,
  get,
  list,
  saveSubmission,
  type RateLimit,
} from "@/postgres";
import { InvalidInput, parseAnswers, readInput } from "@/submission";

export { defineForms, type FormValues, type Form, type Field, type Forms } from "@/forms";
export { migrate } from "@/postgres";

const attempts = z.number().int().positive().max(2147483647);
const rateLimits = z.strictObject({
  sitePerMinute: attempts.default(60),
  clientPerMinute: attempts.default(5),
});
export type CrmOptions = {
  rateLimit?: Partial<RateLimit>;
  origin?: string;
  secret?: string;
  clientAddress?: (request: Request) => string | undefined;
} & ({ pool: Pool; databaseUrl?: never } | { pool?: never; databaseUrl?: string }) &
  (
    | {
        authorizeAdmin: (request: Request, method: "GET" | "POST") => Promise<void>;
        passwordHash?: never;
      }
    | { authorizeAdmin?: never; passwordHash?: string }
  );

function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "cache-control": "private, no-store",
      ...(status === 429 ? { "retry-after": "60" } : {}),
    },
  });
}
function required(value: string | undefined, name: string) {
  if (!value) throw new Error("Missing " + name);
  return value;
}
function address(request: Request, options: CrmOptions) {
  const value = options.clientAddress
    ? options.clientAddress(request)
    : process.env.VERCEL === "1"
      ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
      : undefined;
  return value && isIP(value) ? value : undefined;
}

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);

export function createCrm<const F extends Forms>(definitions: F, options: CrmOptions = {}) {
  const forms = defineForms(definitions);
  const rateLimit = rateLimits.parse(options.rateLimit === undefined ? {} : options.rateLimit);
  if (options.pool !== undefined && options.databaseUrl !== undefined)
    throw new Error("Provide either a database URL or a pool");
  if (options.authorizeAdmin && options.passwordHash !== undefined)
    throw new Error("Choose one admin authentication mode");
  if (Object.hasOwn(options, "authorizeAdmin") && typeof options.authorizeAdmin !== "function")
    throw new Error("Expected the CMS authorizeAdmin function");
  const mode = options.authorizeAdmin ? "cms" : "crm";
  let database: ReturnType<typeof openDatabase> | undefined;
  function pool() {
    database ??= openDatabase(
      options.pool ?? required(options.databaseUrl ?? process.env.DATABASE_URL, "DATABASE_URL"),
    );
    return database.pool;
  }
  function origin() {
    return required(options.origin ?? process.env.SITE_URL, "SITE_URL");
  }
  function secret() {
    const value = required(options.secret ?? process.env.BETTER_AUTH_SECRET, "BETTER_AUTH_SECRET");
    if (value.length < 32) throw new Error("Expected a secret of at least 32 characters");
    return value;
  }
  let standalone: ReturnType<typeof createAdminAuth> | undefined;
  function auth() {
    return (standalone ??= createAdminAuth(pool(), {
      namespace: "crm",
      origin: origin(),
      secret: secret(),
      passwordHash: required(
        options.passwordHash ?? process.env.CRM_ADMIN_PASSWORD_HASH,
        "CRM_ADMIN_PASSWORD_HASH",
      ),
    }));
  }

  function submit(name: keyof F & string, settings: { successPath?: `/${string}` } = {}) {
    const form = forms[name];
    if (!Object.hasOwn(forms, name) || !form) throw new Error("Unknown form");
    const path = settings.successPath;
    if (path !== undefined) localPath(path);
    return async function handler(request: Request): Promise<Response> {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      try {
        const site = origin();
        createOriginGuard(site)(request);
        if (!(await acceptAttempt(pool(), secret(), address(request, options), rateLimit)))
          return json({ error: "rate_limited" }, 429);
        const input = await readInput(request);
        if (!input.values.get("_website")) {
          const answers = parseAnswers(form, input);
          await saveSubmission(pool(), secret(), name, form.label, answers);
        }
        if (path && request.headers.get("accept") !== "application/json")
          return new Response(null, {
            status: 303,
            headers: { location: new URL(path, site).href, "cache-control": "no-store" },
          });
        return json({ accepted: true }, 202);
      } catch (error) {
        if (error instanceof AccessError) return json({ error: "request_denied" }, error.status);
        if (error instanceof BodyTooLargeError) return json({ error: "body_too_large" }, 413);
        if (error instanceof InvalidInput)
          return json(
            {
              error: "invalid_submission",
              fields: Object.keys(error.fieldErrors),
              fieldErrors: error.fieldErrors,
            },
            error.status,
          );
        return json({ error: "unavailable" }, 503);
      }
    };
  }

  async function adminHandler(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "POST")
      return json({ error: "method_not_allowed" }, 405);
    try {
      createOriginGuard(origin())(request);
      const authorize = options.authorizeAdmin ?? auth().authorize;
      if ((await authorize(request, request.method)) !== undefined) throw new AccessError(403);
      let search: string | undefined;
      if (request.method === "POST") {
        if (
          request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
          "application/json"
        )
          return json({ error: "expected_json" }, 415);
        const body = await readBody(request, 1024);
        const input = command.parse(JSON.parse(body.toString("utf8")));
        if (input.action === "search") search = input.query;
        else
          return (await change(pool(), input))
            ? json({ ok: true })
            : json({ error: "not_found" }, 404);
      }
      const query = new URL(request.url).searchParams;
      if (query.has("view")) {
        if (search || query.get("view") !== "unread")
          return json({ error: "invalid_request" }, 400);
        return json({ unread: await countUnread(pool()) });
      }
      const id = query.get("id");
      if (id !== null) {
        if (search) return json({ error: "invalid_request" }, 400);
        const item = await get(pool(), z.uuid().parse(id));
        return item ? json(item) : json({ error: "not_found" }, 404);
      }
      const selected = query.get("form") ?? undefined;
      if (selected !== undefined && !Object.hasOwn(forms, selected))
        return json({ error: "unknown_form" }, 400);
      const cursor = query.get("before");
      const [time, key] = cursor === null ? [] : cursorSchema.parse(cursor.split("_"));
      const page = await list(
        pool(),
        folder.parse(query.get("folder") ?? "inbox"),
        selected,
        time && key ? { time, id: key } : undefined,
        search,
      );
      return json({
        ...page,
        auth: mode,
        forms: Object.entries(forms).map(([name, config]) => ({ name, label: config.label })),
      });
    } catch (error) {
      if (error instanceof AccessError)
        return json({ error: "request_denied", auth: mode }, error.status);
      if (error instanceof BodyTooLargeError) return json({ error: "body_too_large" }, 413);
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        return json({ error: "invalid_request" }, 400);
      return json({ error: "unavailable" }, 503);
    }
  }
  return {
    submit,
    adminHandler,
    async authHandler(request: Request) {
      if (options.authorizeAdmin) return json({ error: "not_found" }, 404);
      try {
        return await auth().handler(request);
      } catch {
        return json({ error: "unavailable" }, 503);
      }
    },
    async close() {
      await database?.close();
    },
  };
}
