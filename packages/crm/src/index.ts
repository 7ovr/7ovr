import { createCsvExporter } from "@/csv";
import { createOwnerAlerts, type OwnerAlerts } from "@/owner-alerts";
export type { OwnerAlerts, AlertResult, AlertTransport } from "@/owner-alerts";
import { z } from "zod";
import { createAdminAuth, type AuthorizeAdmin } from "@7ovr/core/auth";
import { openDatabase, type Pool } from "@7ovr/core/postgres";
import {
  AccessError,
  BodyTooLargeError,
  BodyTimeoutError,
  createOriginGuard,
  rateLimitAddress,
  type ClientAddress,
  type TrafficPolicy,
  createRequestGate,
  privateJson as json,
  readBody,
} from "@7ovr/core/security";
import { defineForms, localPath, type Forms } from "@/forms";
import {
  folder,
  command,
  pageSizes,
  inboxStatus,
  submissionSort,
  contactSort,
  historySort,
  direction,
} from "@/contract";
import {
  acceptAttempt,
  change,
  countUnread,
  contactProfile,
  get,
  list,
  listContacts,
  removeContact,
  purgeArchived,
  purgeExpired,
  type RetentionCleanup,
  type ArchiveCleanup,
  saveSubmission,
  type RateLimit,
} from "@/postgres";
import { InvalidInput, parseAnswers, readInput } from "@/submission";

export { defineForms, type FormValues, type Form, type Field, type Forms } from "@/forms";
export { migrate, type RetentionCleanup } from "@/postgres";

const attempts = z.number().int().positive().max(2147483647);
const rateLimits = z.strictObject({
  sitePerMinute: attempts.default(60),
  clientPerMinute: attempts.default(5),
});
export type CrmOptions<F extends Forms = Forms> = {
  ownerAlerts?: OwnerAlerts<keyof F & string>;
  retentionMonths?: Partial<Record<keyof F & string, number>>;
  rateLimit?: Partial<RateLimit>;
  origin?: string;
  secret?: string;
  clientAddress?: ClientAddress;
  traffic?: TrafficPolicy;
} & ({ pool: Pool; databaseUrl?: never } | { pool?: never; databaseUrl?: string }) &
  (
    | {
        authorizeAdmin: AuthorizeAdmin;
        passwordHash?: never;
      }
    | { authorizeAdmin?: never; passwordHash?: string }
  );

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);

export function createCrm<const F extends Forms>(
  definitions: F,
  options: CrmOptions<NoInfer<F>> = {},
) {
  const forms = defineForms(definitions);
  const retention = new Map<string, number>();
  if (options.retentionMonths !== undefined) {
    for (const [form, months] of Object.entries(
      z.record(z.string(), z.number().int().min(1).max(1200)).parse(options.retentionMonths),
    )) {
      if (!Object.hasOwn(forms, form)) throw new RangeError("Unknown retention form");
      retention.set(form, months);
    }
  }
  const admit = createRequestGate("submission", options.traffic);
  const rateLimit = rateLimits.parse(options.rateLimit === undefined ? {} : options.rateLimit);
  if (options.pool !== undefined && options.databaseUrl !== undefined)
    throw new Error("Provide either a database URL or a pool");
  if (options.authorizeAdmin && options.passwordHash !== undefined)
    throw new Error("Choose one admin authentication mode");
  if (Object.hasOwn(options, "authorizeAdmin") && typeof options.authorizeAdmin !== "function")
    throw new Error("Expected the CMS authorizeAdmin function");
  const emailFields = Object.fromEntries(
    Object.entries(forms).map(([name, form]) => [
      name,
      Object.entries(form.fields)
        .filter(([, field]) => field.type === "email")
        .map(([key]) => key),
    ]),
  );
  const messageFields = Object.fromEntries(
    Object.entries(forms).map(([name, form]) => {
      const fields = Object.entries(form.fields);
      const message =
        fields.find(
          ([key, field]) =>
            key.toLowerCase() === "message" && (field.type === "text" || field.type === "textarea"),
        ) ?? fields.find(([, field]) => field.type === "textarea");
      return [name, message?.[0] ?? null];
    }),
  );
  const mode = options.authorizeAdmin ? "cms" : "crm";
  const warned = new Set<string>();
  function warnOnce(message: string) {
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(message);
  }
  function required(value: string | undefined, name: string) {
    if (!value) {
      warnOnce("7Ovr CRM: configure " + name + " on the server.");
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
    // Shared installs follow the CMS public origin, never an incoming Host header.
    const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const fallback =
      mode === "cms" ? (production ? "https://" + production : process.env.CMS_ORIGIN) : undefined;
    return required(options.origin ?? process.env.SITE_URL ?? fallback, "SITE_URL");
  }
  function checkOrigin(request: Request) {
    const site = origin();
    let check;
    try {
      check = createOriginGuard(site);
    } catch (error) {
      warnOnce("7Ovr CRM: set SITE_URL to the canonical origin without a path.");
      throw error;
    }
    check(request);
    return site;
  }
  let owner: ReturnType<typeof createOwnerAlerts> | null;
  function alerts() {
    if (!options.ownerAlerts) return;
    if (owner === undefined)
      owner = createOwnerAlerts(forms, options.ownerAlerts, origin(), pool) ?? null;
    return owner;
  }
  function secret() {
    const value = required(options.secret ?? process.env.BETTER_AUTH_SECRET, "BETTER_AUTH_SECRET");
    if (value.length < 32) {
      warnOnce("7Ovr CRM: set BETTER_AUTH_SECRET to at least 32 characters.");
      throw new Error("Expected a secret of at least 32 characters");
    }
    return value;
  }
  let standalone: ReturnType<typeof createAdminAuth> | undefined;
  function auth() {
    if (standalone) return standalone;
    const connection = pool();
    const settings = {
      namespace: "crm",
      ...(options.traffic && { traffic: options.traffic }),
      ...(options.clientAddress && { clientAddress: options.clientAddress }),
      origin: origin(),
      secret: secret(),
      passwordHash: required(
        options.passwordHash ?? process.env.CRM_ADMIN_PASSWORD_HASH,
        "CRM_ADMIN_PASSWORD_HASH",
      ),
    };
    try {
      standalone = createAdminAuth(connection, settings);
    } catch (error) {
      warnOnce("7Ovr CRM: check SITE_URL, CRM_ADMIN_PASSWORD_HASH and login limits.");
      throw error;
    }
    return standalone;
  }

  function submit(name: keyof F & string, settings: { successPath?: `/${string}` } = {}) {
    const form = forms[name];
    if (!Object.hasOwn(forms, name) || !form) throw new Error("Unknown form");
    const path = settings.successPath;
    if (path !== undefined) localPath(path);
    return async function handler(request: Request): Promise<Response> {
      if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
      try {
        const site = checkOrigin(request);
        return await admit(request, async () => {
          const input = await readInput(request);
          if (!input.values.get("_website")) {
            if (
              !(await acceptAttempt(
                pool(),
                secret(),
                rateLimitAddress(request, options.clientAddress),
                rateLimit,
              ))
            )
              return json({ error: "rate_limited" }, 429);
            const answers = parseAnswers(form, input);
            const notifications = alerts();
            const job = await saveSubmission(
              pool(),
              secret(),
              name,
              form.label,
              answers,
              notifications?.reservation(name),
            );
            if (job) notifications?.wake(job);
          }
          if (path && request.headers.get("accept") !== "application/json")
            return new Response(null, {
              status: 303,
              headers: { location: new URL(path, site).href, "cache-control": "no-store" },
            });
          return json({ accepted: true }, 202);
        });
      } catch (error) {
        if (error instanceof AccessError) return json({ error: "request_denied" }, error.status);
        if (error instanceof BodyTimeoutError) return json({ error: "request_timeout" }, 408);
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

  const formList = Object.entries(forms).map(([name, config]) => {
    const fields = (type: "email" | "consent") =>
      Object.entries(config.fields)
        .filter(([, field]) => field.type === type)
        .map(([name, field]) => ({ name, label: field.label }));
    const consent = fields("consent");
    const emails = fields("email");
    return {
      name,
      label: config.label,
      ...(consent.length && emails.length ? { consent, emails } : {}),
    };
  });
  async function adminHandler(request: Request): Promise<Response> {
    if (request.method !== "GET" && request.method !== "POST")
      return json({ error: "method_not_allowed" }, 405);
    try {
      checkOrigin(request);
      if ((await authorizeAdmin(request, request.method)) !== undefined) throw new AccessError(403);
      let search: string | undefined;
      if (request.method === "POST") {
        if (
          request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
          "application/json"
        )
          return json({ error: "expected_json" }, 415);
        const body = await readBody(request, 1024);
        const input = command.parse(JSON.parse(body.toString("utf8")));
        if (input.action === "export") return await exportCsv(request, input.options);
        if (input.action === "setOwnerAlerts")
          return (await alerts()?.settings(input)) ?? json({ error: "not_found" }, 404);
        if (input.action === "deleteContact") {
          const removed = await removeContact(pool(), emailFields, input);
          return removed ? json({ ok: true }) : json({ error: "contact_changed" }, 409);
        }
        if (input.action === "search") search = input.query;
        else
          return (await change(pool(), input))
            ? json({ ok: true })
            : json({ error: "not_found" }, 404);
      }
      const query = new URL(request.url).searchParams;
      if (query.get("view") === "notifications" && request.method === "GET")
        return (await alerts()?.settings()) ?? json({ error: "not_found" }, 404);
      if (query.get("view") === "contact" && !search) {
        const profile = await contactProfile(pool(), emailFields, z.uuid().parse(query.get("id")));
        return profile ? json(profile) : json({ error: "not_found" }, 404);
      }
      if (query.has("view")) {
        if (search || query.get("view") !== "unread")
          return json({ error: "invalid_request" }, 400);
        return json({ unread: await countUnread(pool()) });
      }
      const id = query.get("id");
      if (id !== null) {
        if (search) return json({ error: "invalid_request" }, 400);
        const item = await get(pool(), z.uuid().parse(id), emailFields);
        if (!item) return json({ error: "not_found" }, 404);
        const { retentionHold, lastContactAt, ...data } = item;
        const retentionMonths = retention.get(item.form);
        const fieldsOf = (type: "tel" | "url") =>
          Object.entries(forms[item.form]?.fields ?? {})
            .filter(([, field]) => field.type === type)
            .map(([name]) => name);
        return json({
          ...data,
          phoneFields: fieldsOf("tel"),
          linkFields: fieldsOf("url"),
          messageField: messageFields[item.form] ?? null,
          lastContactAt,
          ...(retentionMonths && { retentionMonths, retentionHold }),
        });
      }
      const selected = query.get("form") ?? undefined;
      if (selected !== undefined && !Object.hasOwn(forms, selected))
        return json({ error: "unknown_form" }, 400);
      const cursor = query.get("before");
      const [time, key] = cursor === null ? [] : cursorSchema.parse(cursor.split("_"));
      const selectedFolder = folder.parse(query.get("folder") ?? "inbox");
      const pageSize = z.literal(pageSizes).parse(Number(query.get("pageSize") ?? 25));
      const pageNumber = z
        .int()
        .min(1)
        .max(1000000)
        .parse(Number(query.get("page") ?? 1));
      if (cursor && pageNumber !== 1) return json({ error: "invalid_request" }, 400);
      const offset = query.has("offset")
        ? z.coerce.number().int().min(0).max(100000000).parse(query.get("offset"))
        : (pageNumber - 1) * pageSize;
      if (query.has("offset") && (cursor || query.has("page")))
        return json({ error: "invalid_request" }, 400);
      const before = time && key ? { time, id: key } : undefined;
      const contact = query.has("contact") ? z.uuid().parse(query.get("contact")) : undefined;
      if (contact && selectedFolder !== "contacts") return json({ error: "invalid_request" }, 400);
      if (query.has("status") && selectedFolder !== "contacts")
        return json({ error: "invalid_request" }, 400);
      const locate = query.has("locate") ? z.uuid().parse(query.get("locate")) : undefined;
      if (
        locate &&
        (cursor ||
          query.has("offset") ||
          query.has("page") ||
          (selectedFolder === "contacts" && !contact))
      )
        return json({ error: "invalid_request" }, 400);
      const columns = contact
        ? historySort
        : selectedFolder === "contacts"
          ? contactSort
          : submissionSort;
      const sort = {
        column: columns.parse(query.get("sort") ?? "received"),
        direction: direction.parse(query.get("direction") ?? "desc"),
      };
      const page =
        selectedFolder === "contacts"
          ? await listContacts(
              pool(),
              emailFields,
              messageFields,
              contact,
              selected,
              before,
              search,
              pageSize,
              inboxStatus.parse(query.get("status") ?? "all"),
              sort,
              offset,
              locate,
            )
          : await list(
              pool(),
              selectedFolder,
              selected,
              before,
              search,
              pageSize,
              sort,
              emailFields,
              offset,
              locate,
            );
      const directory = selectedFolder === "contacts" && !contact;
      return json({
        ...page,
        items: page.items.map(({ retentionHold, lastContactAt, ...item }) => {
          if (directory) return item;
          const retentionMonths = retention.get(item.form);
          return {
            ...item,
            lastContactAt,
            ...(retentionMonths && { retentionMonths, retentionHold }),
          };
        }),
        ...(alerts() && { ownerAlerts: true }),
        auth: mode,
        forms: formList,
      });
    } catch (error) {
      if (error instanceof AccessError)
        return json({ error: "request_denied", auth: mode }, error.status);
      if (error instanceof BodyTimeoutError) return json({ error: "request_timeout" }, 408);
      if (error instanceof BodyTooLargeError) return json({ error: "body_too_large" }, 413);
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        return json({ error: "invalid_request" }, 400);
      return json({ error: "unavailable" }, 503);
    }
  }
  const authorizeAdmin: AuthorizeAdmin = (request, method) =>
    options.authorizeAdmin
      ? options.authorizeAdmin(request, method)
      : auth().authorize(request, method);

  const exportCsv = createCsvExporter(pool, forms, emailFields, authorizeAdmin);
  return {
    submit,
    async drainAlerts(settings?: { limit?: number; budgetMs?: number }) {
      return (await alerts()?.drain(settings)) ?? null;
    },
    authorizeAdmin,
    async purgeExpired(form: keyof F & string, policy: RetentionCleanup = {}) {
      const months = retention.get(form);
      if (!months) throw new RangeError("Configure retentionMonths for this form before cleanup");
      return purgeExpired(pool(), emailFields, form, months, policy);
    },
    purgeArchived: (policy: ArchiveCleanup) => purgeArchived(pool(), policy),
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
