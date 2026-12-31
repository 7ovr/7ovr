import { AccessError, privateJson as json } from "@7ovr/core/security";
import type { AuthorizeAdmin } from "@7ovr/core/auth";
import type { Forms } from "@/forms";
import type { Pool } from "@7ovr/core/postgres";
import { csvLimits, type ExportOptions } from "@/contract";
import { exportQuery, type ExportRow } from "@/postgres";

const maxRows = csvLimits.rows;
const maxBytes = csvLimits.mebibytes * 1024 * 1024;
const timeoutMs = 15000;
const batchSize = 64;

class TooLarge extends Error {}

function cell(value: string) {
  const prefix = /^[\s\p{C}]*[=+@\-＝＋＠－\t\r\n]/u.test(value) ? "'" : "";
  return '"' + prefix + value.replaceAll('"', '""') + '"';
}

const readable = {
  en: {
    contacts: ["Name", "Email", "All submissions", "Last matching submission"],
    consent: ["Submission ID", "Form", "Field", "Email", "Consent wording", "Received"],
    enquiries: ["Submission ID", "Form", "Received", "Status"],
    unread: "Unread",
    read: "Read",
    archived: "Archived",
    true: "Yes",
    false: "No",
  },
  pl: {
    contacts: ["Imię i nazwisko", "E-mail", "Wszystkie zgłoszenia", "Ostatnie pasujące zgłoszenie"],
    consent: ["ID zgłoszenia", "Formularz", "Pole", "E-mail", "Treść zgody", "Otrzymano"],
    enquiries: ["ID zgłoszenia", "Formularz", "Otrzymano", "Status"],
    unread: "Nieprzeczytane",
    read: "Przeczytane",
    archived: "Archiwum",
    true: "Tak",
    false: "Nie",
  },
};

function csvFile(options: ExportOptions) {
  const words = options.language && readable[options.language];
  const clock = new Intl.DateTimeFormat("sv-SE", {
    dateStyle: "short",
    timeStyle: "medium",
    timeZone: options.timeZone ?? "UTC",
  });
  const names = new Map<string, string>();
  const headers =
    words?.[options.kind] ??
    {
      contacts: ["name", "email", "all_time_submissions", "latest_matching_submission_utc"],
      consent: ["submission_id", "form", "field", "email", "consent_label", "received_utc"],
      enquiries: ["submission_id", "form", "form_label", "received_utc", "status"],
    }[options.kind];
  const fields = new Set<string>();
  const rows: { base: string; answers: Map<string, string> }[] = [];
  const join = (values: string[]) => values.map(cell).join(options.delimiter);
  const bom = "\uFEFF";
  const newline = "\r\n";
  const empty = cell("");
  let bytes = Buffer.byteLength(bom);
  const size = () => bytes + (1 + empty.length) * fields.size * rows.length;

  function add(row: ExportRow) {
    if (rows.length === maxRows) throw new TooLarge();
    const date = words ? clock.format(row.createdAt) : row.createdAt.toISOString();
    const answers = new Map<string, string>();
    let base: string;
    if ("submissions" in row) {
      base = join([row.contactName ?? "", row.senderEmail, String(row.submissions), date]);
    } else if (options.kind === "consent") {
      const field = row.answers.find((a) => a.name === options.field && a.value === true);
      if (!field) throw new Error("Missing consent evidence");
      const email = row.answers.find((a) => a.name === options.email)?.value;
      base = join([
        row.id,
        words ? row.label : row.form,
        field.name,
        typeof email === "string" ? email : "",
        field.label,
        date,
      ]);
    } else {
      const status = row.archived ? "archived" : row.read ? "read" : "unread";
      base = join(
        words
          ? [row.id, row.label, date, words[status]]
          : [row.id, row.form, row.label, date, status],
      );
      for (const answer of row.answers) {
        const key = row.form + "." + answer.name;
        const text = cell(
          words && typeof answer.value === "boolean"
            ? words[answer.value ? "true" : "false"]
            : String(answer.value),
        );
        fields.add(key);
        if (!names.has(key)) names.set(key, row.label + ": " + (answer.label ?? answer.name));
        answers.set(key, text);
        bytes += Buffer.byteLength(text) - empty.length;
      }
    }
    rows.push({ base, answers });
    bytes += Buffer.byteLength(base) + newline.length;
    if (size() > maxBytes) throw new TooLarge();
  }

  function finish() {
    if (!rows.length) return null;
    const columns = [...fields].sort();
    const titles = columns.map((key) => names.get(key) ?? key);
    const shown = words
      ? titles.map((title, index) =>
          titles.indexOf(title) === titles.lastIndexOf(title)
            ? title
            : title + " (" + columns[index] + ")",
        )
      : columns;
    const header = join([...headers, ...shown]) + newline;
    if (size() + Buffer.byteLength(header) > maxBytes) throw new TooLarge();
    const lines = [bom, header];
    for (const { base, answers } of rows) {
      lines.push(base);
      if (columns.length)
        lines.push(
          options.delimiter,
          columns.map((key) => answers.get(key) ?? empty).join(options.delimiter),
        );
      lines.push(newline);
    }
    return new Blob(lines, { type: "text/csv;charset=utf-8" });
  }
  return { add, finish };
}

async function collect(
  pool: Pool,
  options: ExportOptions,
  emails: Record<string, string[]>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const client = await pool.connect();
  let completed = false;
  const discard = () => client.release(true);
  if (signal.aborted) {
    client.release();
    signal.throwIfAborted();
  }
  signal.addEventListener("abort", discard, { once: true });
  try {
    await client.query(
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL statement_timeout = " + timeoutMs,
    );
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_xact_lock('crm_submissions'::regclass::oid::bigint) AS locked",
    );
    if (!lock.rows[0]?.locked) {
      await client.query("ROLLBACK");
      completed = true;
      return json({ error: "export_busy" }, 429);
    }
    const query = exportQuery(options, emails, maxRows + 1);
    const file = csvFile(options);
    await client.query("DECLARE crm_export NO SCROLL CURSOR FOR " + query.text, query.values);
    for (;;) {
      signal.throwIfAborted();
      const batch = await client.query<ExportRow>(
        "FETCH FORWARD " + batchSize + " FROM crm_export",
      );
      for (const row of batch.rows) file.add(row);
      if (batch.rows.length < batchSize) break;
    }
    await client.query("COMMIT");
    completed = true;
    return file.finish();
  } finally {
    signal.removeEventListener("abort", discard);
    if (!signal.aborted) client.release(!completed);
  }
}

export function createCsvExporter(
  pool: () => Pool,
  forms: Forms,
  emails: Record<string, string[]>,
  authorize: AuthorizeAdmin,
) {
  let active = false;
  return async function exportCsv(request: Request, options: ExportOptions) {
    if (new URL(request.url).search || (options.form && !Object.hasOwn(forms, options.form)))
      return json({ error: "invalid_request" }, 400);
    if (options.kind === "consent") {
      const fields = forms[options.form]!.fields;
      if (fields[options.field]?.type !== "consent" || fields[options.email]?.type !== "email")
        return json({ error: "invalid_request" }, 400);
    }
    if (active) return json({ error: "export_busy" }, 429);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]);
    async function prepare() {
      active = true;
      try {
        const file = await collect(pool(), options, emails, signal);
        if (file instanceof Response) return file;
        if (!file) return json({ error: "empty_export" }, 404);
        signal.throwIfAborted();
        if ((await authorize(request, "POST")) !== undefined) throw new AccessError(403);
        signal.throwIfAborted();
        return new Response(file, {
          headers: {
            "Content-Disposition": 'attachment; filename="7ovr-' + options.kind + '.csv"',
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      } finally {
        active = false;
      }
    }
    let cancel: () => void;
    const stopped = new Promise<never>((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
    });
    try {
      return await Promise.race([prepare(), stopped]);
    } catch (error) {
      if (error instanceof TooLarge) return json({ error: "export_too_large" }, 413);
      if (signal.aborted || (error instanceof Error && "code" in error && error.code === "57014"))
        return json({ error: "export_cancelled" }, 504);
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel!);
    }
  };
}
