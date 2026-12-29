import { createHmac } from "node:crypto";
import { adminMigration } from "@7ovr/core/auth";
import { openDatabase, runMigrations, consumeAttempts, type Pool } from "@7ovr/core/postgres";
import { alertMigration, reportingMigration, enqueueSql, schemaUnavailable } from "@/alert-store";
import type {
  Answer,
  ExportOptions,
  Folder,
  Mutation,
  PageSize,
  DeleteContact,
  Sort,
} from "@/contract";

const initial = {
  name: "001-inbox.sql",
  sql: `CREATE TABLE crm_submissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    form text NOT NULL,
    label text NOT NULL,
    answers jsonb NOT NULL,
    created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
    is_read boolean NOT NULL DEFAULT false,
    archived boolean NOT NULL DEFAULT false
  );
  CREATE INDEX crm_submission_order ON crm_submissions(archived,created_at DESC,id DESC);
  CREATE INDEX crm_submission_form ON crm_submissions(form,archived,created_at DESC,id DESC);
  CREATE TABLE crm_limits (
    key text PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
  );`,
};

// Store derived search data without tying historical records to a particular form schema.
const directory = {
  name: "002-directory.sql",
  sql: `CREATE FUNCTION crm_sender_name(answers jsonb) RETURNS text
    LANGUAGE sql IMMUTABLE STRICT AS $fn$ SELECT (SELECT coalesce(
             max(value) FILTER (WHERE key IN ('name','fullname')),
             nullif(concat_ws(' ',max(value) FILTER (WHERE key IN ('firstname','givenname')),
                                   max(value) FILTER (WHERE key IN ('lastname','familyname','surname'))),'')
           ) FROM (
             SELECT lower(translate(answer->>'name','_-','')) AS key, nullif(trim(answer->>'value'),'') AS value
             FROM jsonb_array_elements(answers) answer
             WHERE jsonb_typeof(answer->'value')='string'
           ) fields) $fn$;
  CREATE FUNCTION crm_email_candidates(answers jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE STRICT AS $fn$
    SELECT coalesce(jsonb_agg(jsonb_build_object('name',answer->>'name','value',lower(answer->>'value')) ORDER BY position),'[]'::jsonb)
    FROM jsonb_array_elements(answers) WITH ORDINALITY AS a(answer,position)
    WHERE jsonb_typeof(answer->'value')='string' AND length(answer->>'value')<=254
      AND strpos(answer->>'value','@')>0
    $fn$;
  ALTER TABLE crm_submissions ADD COLUMN sender_name text, ADD COLUMN email_candidates jsonb,
    ADD COLUMN archived_at timestamptz;
  CREATE FUNCTION crm_sync_fields() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN
    IF TG_OP='INSERT' OR OLD.answers IS DISTINCT FROM NEW.answers THEN
      NEW.sender_name:=crm_sender_name(NEW.answers);
      NEW.email_candidates:=crm_email_candidates(NEW.answers);
    END IF;
    NEW.archived_at:=CASE WHEN NEW.archived THEN coalesce(NEW.archived_at,clock_timestamp()) END;
    RETURN NEW;
  END $fn$;
  CREATE TRIGGER crm_sync_fields BEFORE INSERT OR UPDATE OF answers,archived ON crm_submissions
    FOR EACH ROW EXECUTE FUNCTION crm_sync_fields();`,
  online: {
    previousDigest: "ba9af89884734349d587ff287921f74513e927cf1d4f7f83e6772658bcf2f7bc",
    batch: `WITH batch AS MATERIALIZED (
      SELECT id FROM crm_submissions WHERE ($1::uuid IS NULL OR id>$1) AND email_candidates IS NULL
      ORDER BY id LIMIT 500
    ), updated AS (
      UPDATE crm_submissions s SET sender_name=crm_sender_name(answers),email_candidates=crm_email_candidates(answers),
        archived_at=CASE WHEN archived THEN coalesce(archived_at,clock_timestamp()) END
      FROM batch WHERE s.id=batch.id AND s.email_candidates IS NULL
    ) SELECT id FROM batch ORDER BY id DESC LIMIT 1`,
    indexes: [
      "CREATE INDEX crm_email_lookup ON crm_submissions USING gin(email_candidates jsonb_path_ops)",
      "CREATE INDEX crm_unread_order ON crm_submissions(created_at DESC,id DESC) WHERE NOT archived AND NOT is_read",
      "CREATE INDEX crm_received_order ON crm_submissions(created_at DESC,id DESC)",
      "CREATE INDEX crm_archive_age ON crm_submissions(archived_at,id) WHERE archived",
    ],
  },
};

const retention = {
  name: "003-retention.sql",
  sql: `ALTER TABLE crm_submissions
    ADD COLUMN retention_hold boolean NOT NULL DEFAULT false,
    ADD COLUMN last_contact_at timestamptz(3);`,
};

export async function migrate(
  source: string | Pool,
  options: { sharedAuth?: boolean; progress?: (message: string) => void } = {},
) {
  const { pool, close } = openDatabase(source);
  try {
    await runMigrations(
      pool,
      "crm",
      [initial, directory, retention, alertMigration, reportingMigration],
      options.progress,
    );
    for (let attempt = 0; ; attempt++) {
      try {
        await runMigrations(
          pool,
          "crm_followup",
          [
            {
              name: "001-follow-up.sql",
              sql: "SET LOCAL lock_timeout='500ms'; ALTER TABLE crm_submissions ADD COLUMN follow_up boolean NOT NULL DEFAULT false",
            },
          ],
          options.progress,
        );
        break;
      } catch (error) {
        if (attempt >= 3 || !(error instanceof Error && "code" in error && error.code === "55P03"))
          throw error;
        await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
      }
    }
    if (!options.sharedAuth) await runMigrations(pool, "crm_auth", [adminMigration("crm")]);
  } finally {
    await close();
  }
}

function digest(secret: string, value: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export interface RateLimit {
  sitePerMinute: number;
  clientPerMinute: number;
}

export function acceptAttempt(
  pool: Pool,
  secret: string,
  address: string | undefined,
  rateLimit: RateLimit,
) {
  return consumeAttempts(
    pool,
    "crm",
    "submission",
    rateLimit.sitePerMinute,
    address
      ? { key: "client:" + digest(secret, address), limit: rateLimit.clientPerMinute }
      : undefined,
  );
}

export async function saveSubmission(
  pool: Pool,
  secret: string,
  form: string,
  label: string,
  answers: Answer[],
  alerts?: { binding: string; dailyCap: number; unavailable: () => void },
) {
  const key = "duplicate:" + digest(secret, JSON.stringify([form, answers]));
  const accepted = `WITH accepted AS (
      INSERT INTO crm_limits(key,attempts,expires_at) VALUES ($1,1,now()+interval '1 minute')
      ON CONFLICT(key) DO UPDATE SET expires_at=excluded.expires_at
      WHERE crm_limits.expires_at<=now() RETURNING key
    )`;
  const insert = `INSERT INTO crm_submissions(form,label,answers) SELECT $2,$3,$4::jsonb FROM accepted`;
  const params = [key, form, label, JSON.stringify(answers)];
  if (alerts) {
    try {
      const result = await pool.query<{ submission_id: string | null; suppressed: boolean }>(
        accepted + enqueueSql(insert),
        [...params, alerts.binding, alerts.dailyCap],
      );
      const job = result.rows[0];
      if (job?.suppressed) console.warn("CRM owner alert skipped: daily cap reached");
      return job?.submission_id ?? undefined;
    } catch (error) {
      if (!(await schemaUnavailable(pool, error))) throw error;
      alerts.unavailable();
      console.error("CRM alert tables unavailable. Check migrations and database permissions.");
    }
  }
  await pool.query(accepted + " " + insert, params);
  return undefined;
}

const columns = `id,form,label,left(answers->0->>'value',140) AS preview,created_at AS "createdAt",is_read AS read,archived`;
type Row = {
  id: string;
  form: string;
  label: string;
  preview: string;
  contactName: string | null;
  senderEmail: string | null;
  createdAt: Date;
  lastContactAt?: Date | null;
  retentionHold?: boolean;
  read: boolean;
  archived: boolean;
};
export async function countUnread(pool: Pool) {
  const count = await pool.query<{ total: number }>(
    "SELECT count(*)::int AS total FROM crm_submissions WHERE NOT archived AND NOT is_read",
  );
  return count.rows[0]?.total ?? 0;
}

function statusFlags(status: Exclude<Folder, "contacts">) {
  return [
    status === "all" ? null : status === "archived",
    status === "read" || status === "unread" ? status === "read" : null,
  ] as const;
}

function followUp(status: Exclude<Folder, "contacts">) {
  return status === "flagged"
    ? " AND follow_up"
    : status === "awaiting"
      ? " AND last_contact_at IS NULL"
      : "";
}
function pageOrder(sort: Sort, source: "senders" | "ranked", locate: boolean) {
  const [time, id] = source === "ranked" ? ["$5", "$6"] : ["$4", "$5"];
  const direction = sort.direction === "asc" ? "ASC" : "DESC";
  const comparison = sort.direction === "asc" ? ">" : "<";
  const fields = {
    form: "lower(label)",
    submission: "lower(coalesce(sender,email,preview))",
    message: "lower(coalesce(message,''))",
    status: "CASE WHEN archived THEN 2 WHEN is_read THEN 1 ELSE 0 END",
    name: "lower(coalesce(contact_name,''))",
    email: "email",
    submissions: "submissions",
    received: null,
  } satisfies Record<Sort["column"], string | null>;
  const field = fields[sort.column];
  const keys = field ? [field, "created_at", "id"] : ["created_at", "id"];
  const values = [time, id + "::uuid"];
  if (field) values.unshift(`(SELECT ${field} FROM ${source} WHERE id=${id}::uuid)`);
  const predicate = `AND (${time}::timestamptz IS NULL OR (${keys.join(",")}) ${comparison} (${values.join(",")}))`;
  const order = "ORDER BY " + keys.map((key) => key + " " + direction).join(", ");
  const parameter = source === "ranked" ? "$10" : "$9";
  if (!locate)
    return { start: "", column: "", end: `${predicate} ${order} LIMIT $7 OFFSET ${parameter}` };
  return {
    start: ", numbered AS MATERIALIZED (",
    column: `,row_number() OVER (${order})-1 AS position`,
    end: `${predicate}
    ), target_page AS (SELECT coalesce((SELECT position FROM numbered WHERE id=${parameter}::uuid),0)/($7::int-1) AS n)
    SELECT numbered.*, n::int+1 AS "locatedPage" FROM numbered CROSS JOIN target_page
    WHERE position>=n*($7::int-1) ORDER BY position LIMIT $7`,
  };
}

function submissionQuery(
  folder: Exclude<Folder, "contacts">,
  form: string | undefined,
  cursor: { time: string; id: string } | undefined,
  search: string | undefined,
  limit: number,
  sort: Sort,
  emailFields: Record<string, string[]>,
  offset: number,
  includeAnswers = false,
  consentField?: string,
  locate?: string,
) {
  const order = pageOrder(sort, "senders", !!locate);
  const [archived, read] = statusFlags(folder);
  return {
    text: `WITH senders AS NOT MATERIALIZED (
        SELECT id,form,label,created_at,is_read,archived,follow_up,last_contact_at,retention_hold,${includeAnswers ? "answers," : ""}left(answers->0->>'value',140) AS preview,
               sender_name AS sender, ${contactEmail("$8")} AS email FROM crm_submissions
      WHERE ($1::boolean IS NULL OR archived=$1) AND ($2::text IS NULL OR form=$2)
      AND ($3::boolean IS NULL OR is_read=$3) ${followUp(folder)}
      ${consentField ? "AND answers @> jsonb_build_array(jsonb_build_object('name',$10::text,'value',true))" : ""}
      ) ${order.start} SELECT id,form,label,${includeAnswers ? "answers," : ""}preview,created_at AS "createdAt",is_read AS read,archived,follow_up AS flagged,
               last_contact_at AS "lastContactAt",retention_hold AS "retentionHold",sender AS "contactName",email AS "senderEmail" ${order.column}
        FROM senders WHERE ($6::text IS NULL OR strpos(lower(sender),lower($6))>0 OR strpos(email,lower($6))>0) ${order.end}`,
    values: [
      archived,
      form,
      read,
      cursor?.time,
      cursor?.id,
      search,
      limit,
      JSON.stringify(emailFields),
      locate ?? offset,
      ...(consentField ? [consentField] : []),
    ],
  };
}

export async function list(
  pool: Pool,
  folder: Exclude<Folder, "contacts">,
  form: string | undefined,
  cursor: { time: string; id: string } | undefined,
  search: string | undefined,
  pageSize: PageSize,
  sort: Sort,
  emailFields: Record<string, string[]>,
  offset: number,
  locate?: string,
) {
  const query = submissionQuery(
    folder,
    form,
    cursor,
    search,
    pageSize + 1,
    sort,
    emailFields,
    offset,
    false,
    undefined,
    locate,
  );
  const [page, unread] = await Promise.all([pool.query<Row>(query), countUnread(pool)]);
  return paginate(page.rows, unread, pageSize);
}

function contactEmail(fields: "$1" | "$2" | "$8") {
  // Most rows start with the actual sender address. Only expand the array when
  // an earlier field contains an @ or the form definition has changed.
  return `(CASE WHEN (${fields}::jsonb->form) ? (email_candidates->0->>'name')
    THEN email_candidates->0->>'value'
    ELSE (SELECT answer->>'value'
      FROM jsonb_array_elements(email_candidates) WITH ORDINALITY AS a(answer,position)
      WHERE (${fields}::jsonb->form) ? (answer->>'name')
      ORDER BY position LIMIT 1)
  END)`;
}

export async function removeContact(
  pool: Pool,
  emailFields: Record<string, string[]>,
  command: DeleteContact,
) {
  const result = await pool.query(
    `WITH matches AS (
      SELECT id FROM crm_submissions WHERE email_candidates @> jsonb_build_array(jsonb_build_object('value',$2::text))
        AND ${contactEmail("$1")}=$2 FOR UPDATE
    )
    DELETE FROM crm_submissions WHERE id IN (SELECT id FROM matches)
      AND EXISTS (SELECT 1 FROM matches WHERE id=$3::uuid)
      AND (SELECT count(*) FROM matches)=$4`,
    [JSON.stringify(emailFields), command.email, command.id, command.submissions],
  );
  return result.rowCount === command.submissions;
}

export async function contactProfile(
  pool: Pool,
  emailFields: Record<string, string[]>,
  id: string,
) {
  const result = await pool.query<{
    email: string;
    name: string | null;
    company: string | null;
    phone: string | null;
    submissions: number;
    lastSubmission: Date;
  }>(
    `WITH target AS MATERIALIZED (SELECT ${contactEmail("$1")} AS email FROM crm_submissions WHERE id=$2),
    history AS (
      SELECT id, created_at, answers, ${contactEmail("$1")} AS email, sender_name AS name
      FROM crm_submissions WHERE email_candidates @> jsonb_build_array(jsonb_build_object('value',(SELECT email FROM target)))
        AND ${contactEmail("$1")} = (SELECT email FROM target)
    ), fields AS (
      SELECT lower(translate(answer->>'name','_-','')) AS key, trim(answer->>'value') AS value,
             created_at, id
      FROM history CROSS JOIN LATERAL jsonb_array_elements(answers) answer
      WHERE jsonb_typeof(answer->'value')='string' AND trim(answer->>'value') <> ''
    )
    SELECT email, name, count(*) OVER ()::int AS submissions, max(created_at) OVER () AS "lastSubmission",
      (SELECT value FROM fields WHERE key IN ('company','companyname','organization','organisation')
       ORDER BY created_at DESC,id DESC LIMIT 1) AS company,
      (SELECT value FROM fields WHERE key IN ('phone','phonenumber','tel','telephone')
       ORDER BY created_at DESC,id DESC LIMIT 1) AS phone
    FROM history ORDER BY name IS NULL, created_at DESC, id DESC LIMIT 1`,
    [JSON.stringify(emailFields), id],
  );
  return result.rows[0];
}

// For the default directory, identify the newest distinct senders first.
// Expand only those contacts through the indexed email candidates. A short
// sample (e.g. repeat senders) falls back to the full directory query.
async function recentContacts(
  pool: Pool,
  fields: Record<string, string[]>,
  pageSize: number,
  offset: number,
  form: string | undefined,
  status: Exclude<Folder, "contacts">,
) {
  const email = contactEmail("$1");
  const { rows } = await pool.query<Row & { submissions: number; complete: boolean }>(
    `
    WITH recent AS MATERIALIZED (
      SELECT id,form,created_at,label,is_read,archived,follow_up,email_candidates FROM crm_submissions
      WHERE ($4::text IS NULL OR form=$4)
        AND ($5::boolean IS NULL OR archived=$5) AND ($6::boolean IS NULL OR is_read=$6) ${followUp(status)}
      ORDER BY created_at DESC,id DESC LIMIT 512
    ), latest AS (
      SELECT DISTINCT ON (address) * FROM (SELECT *,${email} AS address FROM recent) candidates
      WHERE address IS NOT NULL ORDER BY address,created_at DESC,id DESC
    ), page AS MATERIALIZED (
      SELECT * FROM latest ORDER BY created_at DESC,id DESC LIMIT $2 OFFSET $3
    )
    SELECT (SELECT count(*)<512 FROM recent) AS complete,p.id,p.form,p.label,p.address AS preview,p.address AS "senderEmail",
      p.created_at AS "createdAt",p.is_read AS read,p.archived,p.follow_up AS flagged, NULL::text AS message,
      stats.submissions,stats.sender AS "contactName" FROM page p
    CROSS JOIN LATERAL (
      SELECT count(*) OVER ()::int AS submissions, sender_name AS sender
      FROM crm_submissions
      WHERE email_candidates @> jsonb_build_array(jsonb_build_object('value',p.address))
        AND ${email}=p.address
      ORDER BY sender_name IS NULL,created_at DESC,id DESC LIMIT 1
    ) stats ORDER BY p.created_at DESC,p.id DESC`,
    [JSON.stringify(fields), pageSize + 1, offset, form, ...statusFlags(status)],
  );
  if (rows.length <= pageSize && !rows[0]?.complete) return null;
  return rows.map(({ complete, ...row }) => {
    // The sample's completeness is internal and must not enter the API response.
    void complete;
    return row;
  });
}

function contactQuery(
  emailFields: Record<string, string[]>,
  messageFields: Record<string, string | null>,
  contact: string | undefined,
  form: string | undefined,
  cursor: { time: string; id: string } | undefined,
  search: string | undefined,
  limit: number,
  status: Exclude<Folder, "contacts">,
  sort: Sort,
  offset: number,
  locate?: string,
) {
  const order = pageOrder(sort, "ranked", !!locate);
  return {
    text: `WITH target AS MATERIALIZED (SELECT ${contactEmail("$1")} AS email FROM crm_submissions WHERE id=$2::uuid),
       addresses AS NOT MATERIALIZED (
        SELECT id, form, label, created_at, is_read, archived, follow_up,last_contact_at,retention_hold,
          CASE WHEN $2::uuid IS NOT NULL THEN left(answers->0->>'value',140) END AS preview,
          ${contactEmail("$1")} AS email,
          CASE WHEN $2::uuid IS NOT NULL THEN (
            SELECT left(answer->>'value',180) FROM jsonb_array_elements(answers) answer
            WHERE answer->>'name'=($11::jsonb->>form) AND jsonb_typeof(answer->'value')='string'
            LIMIT 1
          ) END AS message,
          sender_name AS sender
        FROM crm_submissions
        WHERE email_candidates <> '[]'::jsonb AND ($2::uuid IS NULL OR
          email_candidates @> jsonb_build_array(jsonb_build_object('value',(SELECT email FROM target))))
      ), contacts AS (
        SELECT *, count(*) OVER history::int AS submissions, first_value(sender) OVER history AS contact_name
        FROM addresses
        WHERE email IS NOT NULL AND ($2::uuid IS NULL OR email=(SELECT email FROM target))
        WINDOW history AS (PARTITION BY email ORDER BY sender IS NULL,created_at DESC,id DESC
          ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
      ), ranked AS ${cursor ? "" : "NOT MATERIALIZED"} (
        SELECT *, row_number() OVER (PARTITION BY email ORDER BY created_at DESC,id DESC) AS rank
        FROM contacts WHERE ($3::text IS NULL OR form=$3)
          AND ($8::boolean IS NULL OR archived=$8) AND ($9::boolean IS NULL OR is_read=$9) ${followUp(status)}
          AND ($4::text IS NULL OR strpos(email,lower($4))>0 OR
               strpos(lower(CASE WHEN $2 IS NULL THEN contact_name ELSE sender END),lower($4))>0)
      ) ${order.start}
      SELECT id, form, label, message, CASE WHEN $2 IS NULL THEN email ELSE preview END AS preview,
        created_at AS "createdAt", is_read AS read, archived,follow_up AS flagged,
        last_contact_at AS "lastContactAt",retention_hold AS "retentionHold", submissions, email AS "senderEmail",
        CASE WHEN $2 IS NULL THEN contact_name ELSE sender END AS "contactName" ${order.column}
      FROM ranked WHERE ($2 IS NOT NULL OR rank=1)
      ${order.end}`,
    values: [
      JSON.stringify(emailFields),
      contact,
      form,
      search,
      cursor?.time,
      cursor?.id,
      limit,
      ...statusFlags(status),
      locate ?? offset,
      JSON.stringify(messageFields),
    ],
  };
}

export type ExportRow =
  | (Pick<Row, "id" | "form" | "label" | "createdAt" | "read" | "archived"> & { answers: Answer[] })
  | (Pick<Row, "createdAt" | "contactName"> & { senderEmail: string; submissions: number });
export function exportQuery(
  options: ExportOptions,
  emailFields: Record<string, string[]>,
  limit: number,
) {
  const { status, form, query, direction } = options;
  const sort = { column: options.sort, direction };
  return options.kind === "contacts"
    ? contactQuery(emailFields, {}, undefined, form, undefined, query, limit, status, sort, 0)
    : submissionQuery(
        status,
        form,
        undefined,
        query,
        limit,
        sort,
        emailFields,
        0,
        true,
        options.kind === "consent" ? options.field : undefined,
      );
}

export async function listContacts(
  pool: Pool,
  emailFields: Record<string, string[]>,
  messageFields: Record<string, string | null>,
  contact: string | undefined,
  form: string | undefined,
  cursor: { time: string; id: string } | undefined,
  search: string | undefined,
  pageSize: PageSize,
  status: Exclude<Folder, "contacts">,
  sort: Sort,
  offset: number,
  locate?: string,
) {
  let knownUnread: number | undefined;
  if (
    !contact &&
    !cursor &&
    !search &&
    sort.column === "received" &&
    sort.direction === "desc" &&
    offset + pageSize < 512
  ) {
    const [rows, unread] = await Promise.all([
      recentContacts(pool, emailFields, pageSize, offset, form, status),
      countUnread(pool),
    ]);
    if (rows) return paginate(rows, unread, pageSize);
    knownUnread = unread;
  }
  const query = contactQuery(
    emailFields,
    messageFields,
    contact,
    form,
    cursor,
    search,
    pageSize + 1,
    status,
    sort,
    offset,
    locate,
  );
  const [page, unread] = await Promise.all([
    pool.query<Row & { submissions: number }>(query),
    knownUnread ?? countUnread(pool),
  ]);
  return paginate(page.rows, unread, pageSize);
}

function paginate(rows: Row[], unread: number, pageSize: PageSize) {
  const located = rows as (Row & { locatedPage?: number; position?: string })[];
  const locatedPage = located[0]?.locatedPage;
  const items = located.slice(0, pageSize);
  if (locatedPage)
    for (const row of items) {
      delete row.position;
      delete row.locatedPage;
    }
  const last = items.at(-1);
  return {
    items,
    ...(locatedPage && { locatedPage }),
    unread,
    next: rows.length > pageSize && last ? last.createdAt.toISOString() + "_" + last.id : null,
  };
}

export async function get(pool: Pool, id: string, emailFields: Record<string, string[]>) {
  const result = await pool.query<
    Row & { answers: Answer[]; retentionHold: boolean; lastContactAt: Date | null }
  >(
    `SELECT ${columns},follow_up AS flagged,answers,retention_hold AS "retentionHold",last_contact_at AS "lastContactAt",sender_name AS "contactName",${contactEmail("$2")} AS "senderEmail" FROM crm_submissions WHERE id=$1`,
    [id, JSON.stringify(emailFields)],
  );
  return result.rows[0];
}

export async function change(pool: Pool, command: Mutation) {
  const statements = {
    hold: "UPDATE crm_submissions SET retention_hold=true WHERE id=$1",
    release: "UPDATE crm_submissions SET retention_hold=false WHERE id=$1",
    flag: "UPDATE crm_submissions SET follow_up=true WHERE id=$1",
    unflag: "UPDATE crm_submissions SET follow_up=false WHERE id=$1",
    contacted: "UPDATE crm_submissions SET last_contact_at=clock_timestamp() WHERE id=$1",
    uncontacted: "UPDATE crm_submissions SET last_contact_at=NULL WHERE id=$1",
    read: "UPDATE crm_submissions SET is_read=true WHERE id=$1",
    unread: "UPDATE crm_submissions SET is_read=false WHERE id=$1",
    archive:
      "UPDATE crm_submissions SET archived=true,archived_at=coalesce(archived_at,clock_timestamp()) WHERE id=$1",
    restore: "UPDATE crm_submissions SET archived=false,archived_at=NULL WHERE id=$1",
    delete: "DELETE FROM crm_submissions WHERE id=$1",
  };
  return (await pool.query(statements[command.action], [command.id])).rowCount === 1;
}

export interface ArchiveCleanup {
  olderThanDays: number;
  limit?: number;
  apply?: boolean;
}

export async function purgeArchived(
  pool: Pool,
  { olderThanDays, limit = 100, apply = false }: ArchiveCleanup,
) {
  if (
    !Number.isSafeInteger(olderThanDays) ||
    olderThanDays < 1 ||
    olderThanDays > 36500 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 1000 ||
    typeof apply !== "boolean"
  )
    throw new RangeError("Invalid archive cleanup policy");
  const eligible = `SELECT id FROM crm_submissions WHERE archived AND NOT retention_hold AND
    archived_at < now() - $1::int * interval '24 hours' ORDER BY archived_at,id LIMIT $2`;
  const result = await pool.query(
    apply
      ? `WITH eligible AS (${eligible} FOR UPDATE SKIP LOCKED)
       DELETE FROM crm_submissions WHERE id IN (SELECT id FROM eligible) RETURNING id`
      : eligible,
    [olderThanDays, limit],
  );
  return { matched: result.rows.length, deleted: apply ? result.rows.length : 0 };
}

export interface RetentionCleanup {
  limit?: number;
  apply?: boolean;
}

// Contact history groups by the first configured sender address, within one
// form. A missing address must never group unrelated submissions together.
export async function purgeExpired(
  pool: Pool,
  emailFields: Record<string, string[]>,
  form: string,
  months: number,
  { limit = 100, apply = false }: RetentionCleanup,
) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000 || typeof apply !== "boolean")
    throw new RangeError("Invalid retention cleanup policy");
  const latest = "greatest(created_at,last_contact_at)";
  // Add months to the contact time (including leap-day and month-end clamping).
  const due =
    "((" +
    latest +
    " AT TIME ZONE 'UTC') + make_interval(months => $3::int)) AT TIME ZONE 'UTC' <= now()";
  const eligible = `SELECT s.id FROM crm_submissions s
      CROSS JOIN LATERAL (SELECT ${contactEmail("$1")} AS sender) who
      WHERE s.form=$2 AND NOT s.retention_hold AND ${due}
        AND (who.sender IS NULL OR NOT EXISTS (
          SELECT 1 FROM crm_submissions recent
          WHERE recent.form=$2
            AND recent.email_candidates @> jsonb_build_array(jsonb_build_object('value',who.sender))
            AND ${contactEmail("$1")}=who.sender AND NOT (${due})
        ))
      ORDER BY s.created_at,s.id LIMIT $4::int + 1`;
  const result = await pool.query<{ matched: number; more: boolean }>(
    `WITH candidates AS MATERIALIZED (${eligible} ${apply ? "FOR UPDATE OF s SKIP LOCKED" : ""}),
      batch AS (SELECT id FROM candidates LIMIT $4)
      ${apply ? ", removed AS (DELETE FROM crm_submissions WHERE id IN (SELECT id FROM batch) RETURNING id)" : ""}
    SELECT (SELECT count(*) FROM ${apply ? "removed" : "batch"})::int AS matched,
      (SELECT count(*) FROM candidates)>$4 AS more`,
    [JSON.stringify(emailFields), form, months, limit],
  );
  const { matched, more } = result.rows[0]!;
  return { matched, deleted: apply ? matched : 0, more };
}
