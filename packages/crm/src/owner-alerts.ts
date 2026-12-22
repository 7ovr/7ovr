import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { z } from "zod";
import type { Pool } from "@7ovr/core/postgres";
import { createOriginGuard, privateJson as json } from "@7ovr/core/security";
import { localPath, type Forms } from "@/forms";
import {
  health,
  cleanup,
  claim,
  maySend,
  finish,
  missingSchema,
  hasAlertAccess,
  maxAttempts,
  providerFailures,
} from "@/alert-store";
import type { AlertSettings, SetOwnerAlerts } from "@/contract";

export type AlertResult =
  | { status: "accepted"; id: string }
  | { status: "retry"; retryAfterMs?: number }
  | { status: "failed"; category: (typeof providerFailures)[number] };

export type AlertTransport = (
  message: { from: string; to: string; subject: string; text: string; html: string },
  options: { idempotencyKey: string; signal: AbortSignal },
) => Promise<AlertResult>;

export interface OwnerAlerts<K extends string = string> {
  forms: readonly K[];
  from: string;
  to: string;
  dailyCap: number;
  siteName?: string;
  locale?: "en" | "pl";
  inboxPath?: string;
  transport: AlertTransport;
  schedule?: (work: () => Promise<void>) => void;
}

const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function message(options: OwnerAlerts, site: string, url: string) {
  const pl = options.locale === "pl";
  const subject = (pl ? "Nowe zapytanie ze strony " : "New enquiry from ") + site;
  const notice = pl
    ? "Masz nową wiadomość w skrzynce odbiorczej."
    : "You have a new message in your inbox.";
  const link = pl ? "Otwórz zapytanie" : "Open enquiry";
  return {
    from: options.from,
    to: options.to,
    subject,
    text: subject + "\n\n" + notice + "\n" + link + "\n" + url,
    html:
      "<p>" +
      escapeHtml(subject) +
      "</p><p>" +
      notice +
      '</p><p><a href="' +
      escapeHtml(url) +
      '">' +
      link +
      "</a></p>",
  };
}

function configure(forms: Forms, options: OwnerAlerts, origin: string) {
  createOriginGuard(origin);
  const inbox = new URL(localPath(options.inboxPath ?? "/admin/inbox"), origin);
  if (inbox.origin !== origin || inbox.search || inbox.hash) throw new Error("Invalid inbox");
  z.email().max(254).parse(options.to);
  z.email().max(254).parse(options.from);
  z.int().positive().max(1000000).parse(options.dailyCap);
  if (!options.forms.length || typeof options.transport !== "function")
    throw new Error("Invalid owner alerts");
  for (const name of options.forms) {
    if (!Object.hasOwn(forms, name)) throw new Error("Unknown alert form");
    z.string()
      .min(1)
      .max(200)
      .regex(/^[^\p{Cc}]+$/u)
      .parse(options.siteName ?? forms[name]?.label);
  }
  const binding = createHash("sha256")
    .update(JSON.stringify([origin, options.to]))
    .digest("hex");
  return { binding, inbox, dailyCap: options.dailyCap };
}

function status(row: Awaited<ReturnType<typeof health>>): AlertSettings["status"] {
  if (row.changed) return "changed";
  if (!row.enabled) return "off";
  if (row.unhealthy || row.overdue) return "failed";
  if (row.suppressed) return "limit";
  if (row.pending) return "pending";
  return row.accepted ? "accepted" : "ready";
}

export function createOwnerAlerts(
  forms: Forms,
  inputOptions: OwnerAlerts,
  origin: string,
  pool: () => Pool,
) {
  let config;
  let options: OwnerAlerts;
  try {
    options = { ...inputOptions, forms: [...inputOptions.forms] };
    config = configure(forms, options, origin);
  } catch {
    console.error("CRM owner alert configuration is invalid");
    return;
  }
  const { binding, inbox, dailyCap } = config;
  let unavailableUntil = 0;
  const unavailable = () => {
    unavailableUntil = Date.now() + 30000;
  };
  const revision = (generation: number) => generation + "." + binding;
  async function settings(input?: SetOwnerAlerts) {
    try {
      if (!(await hasAlertAccess(pool()))) return json({ error: "alerts_unavailable" }, 503);
      let row = await health(pool(), binding);
      unavailableUntil = 0;
      if (input) {
        if (input.revision !== revision(row.generation))
          return json({ error: "settings_changed" }, 409);
        if (input.enabled !== row.enabled || row.changed) {
          const update = await pool().query(
            `UPDATE crm_alert_settings SET enabled=$1,binding=$2,generation=generation+1
            WHERE generation=$3`,
            [input.enabled, binding, row.generation],
          );
          if (update.rowCount !== 1) return json({ error: "settings_changed" }, 409);
          row = await health(pool(), binding);
        }
      }
      return json({
        recipient: options.to,
        enabled: row.enabled,
        revision: revision(row.generation),
        status: status(row),
        suppressed: row.suppressed,
      } satisfies AlertSettings);
    } catch (error) {
      if (!missingSchema(error)) throw error;
      return json({ error: "alerts_unavailable" }, 503);
    }
  }

  async function deliver(id: string, form: string): Promise<AlertResult> {
    const url = new URL(inbox);
    url.searchParams.set("submission", id);
    const signal = AbortSignal.timeout(5000);
    try {
      return await Promise.race([
        options.transport(message(options, options.siteName ?? forms[form]!.label, url.href), {
          idempotencyKey: "crm-alert/" + id,
          signal,
        }),
        new Promise<AlertResult>((resolve) =>
          signal.addEventListener("abort", () => resolve({ status: "retry" }), { once: true }),
        ),
      ]);
    } catch {
      return { status: "retry" };
    }
  }

  async function run(limit: number, deadline: number, priority?: string) {
    for (let i = 0; i < limit && Date.now() + 5500 < deadline; i++) {
      const job = await claim(pool(), binding, priority);
      if (!job) break;
      const { id, attempts, form } = job;
      if (!(await maySend(pool(), binding, id, attempts))) continue;
      if (!options.forms.includes(form)) {
        await finish(pool(), id, attempts, "failed", 0, null, "form_removed");
        continue;
      }
      const result = await deliver(id, form);
      if (result.status === "accepted") {
        await finish(pool(), id, attempts, "accepted", 0, result.id, null);
      } else if (result.status === "failed" || attempts >= maxAttempts) {
        const reason =
          result.status !== "failed"
            ? "exhausted"
            : providerFailures.includes(result.category)
              ? result.category
              : "unknown";
        await finish(pool(), id, attempts, "failed", 0, null, reason);
        console.error("CRM owner alert failed", { reason });
      } else {
        const delay = Math.max(
          result.retryAfterMs ?? 0,
          Math.min(1800000, 2000 * 4 ** (attempts - 1)) + Math.floor(Math.random() * 1000),
        );
        await finish(pool(), id, attempts, "pending", Math.min(delay, 86400000), null, "retry");
        if (priority && attempts === 1 && delay <= 5000 && Date.now() + delay + 5500 < deadline)
          await wait(delay + 10);
        else if (priority) break;
      }
      if (priority && result.status !== "retry") break;
    }
  }

  function wake(id: string) {
    const failed = () => console.error("CRM alert scheduling failed. Recovery is required.");
    try {
      const work = async () => {
        try {
          await run(2, Date.now() + 16000, id);
        } catch {
          failed();
        }
      };
      void Promise.resolve(options.schedule?.(work)).catch(failed);
    } catch {
      failed();
    }
  }

  async function drain({ limit = 20, budgetMs = 20000 } = {}) {
    const deadline = Date.now() + z.int().min(6000).max(300000).parse(budgetMs);
    if (!(await hasAlertAccess(pool()))) throw new Error("Missing CRM alert database privileges");
    await cleanup(pool(), binding);
    await run(z.int().min(1).max(100).parse(limit), deadline);
    const {
      enabled,
      changed,
      overdue,
      failed,
      expired,
      accepted,
      pending,
      oldestPendingSeconds,
      suppressed,
      unhealthy,
      newFailures,
      failureReasons,
    } = await health(pool(), binding, true);
    const ok = !newFailures && !changed && (!enabled || (!overdue && !unhealthy && !suppressed));
    if (!ok)
      console.error("CRM owner alerts require attention", {
        changed,
        newFailures,
        failureReasons,
        overdue,
        failed,
        expired,
        pending,
        suppressed,
      });
    return {
      ok,
      newFailures,
      failureReasons,
      changed,
      overdue,
      failed,
      expired,
      accepted,
      pending,
      oldestPendingSeconds,
      suppressed,
    };
  }

  return {
    settings,
    drain,
    wake,
    reservation: (name: string) =>
      Date.now() >= unavailableUntil && options.forms.includes(name)
        ? { binding, dailyCap, unavailable }
        : undefined,
  };
}
