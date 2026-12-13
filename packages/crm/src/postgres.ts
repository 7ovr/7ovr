import { createHmac } from "node:crypto";
import { adminMigration } from "@7ovr/core/auth";
import { openDatabase, runMigrations, transaction, type Pool } from "@7ovr/core/postgres";
import type { Answer, Folder, Mutation } from "@/contract";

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

export async function migrate(source: string | Pool, options: { sharedAuth?: boolean } = {}) {
  const { pool, close } = openDatabase(source);
  try {
    await runMigrations(pool, "crm", [initial]);
    if (!options.sharedAuth) await runMigrations(pool, "crm_auth", [adminMigration("crm")]);
  } finally {
    await close();
  }
}

function digest(secret: string, value: string) {
  return createHmac("sha256", secret).update(value).digest("hex");
}

class LimitReached extends Error {}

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
  return transaction(pool, async (client) => {
    const limits: [string, number][] = [["site", rateLimit.sitePerMinute]];
    if (address) limits.push(["client:" + digest(secret, address), rateLimit.clientPerMinute]);
    for (const [key, limit] of limits) {
      const result = await client.query<{ attempts: number }>(
        `INSERT INTO crm_limits AS counter(key,attempts,expires_at) VALUES($1,1,now()+interval '1 minute')
        ON CONFLICT(key) DO UPDATE SET
          attempts=CASE WHEN counter.expires_at<=now() THEN 1 ELSE counter.attempts+1 END,
          expires_at=CASE WHEN counter.expires_at<=now() THEN excluded.expires_at ELSE counter.expires_at END
        WHERE counter.expires_at<=now() OR counter.attempts<$2
        RETURNING attempts`,
        [key, limit],
      );
      const counter = result.rows[0];
      if (!counter) throw new LimitReached();
      if (key === "site" && counter.attempts === 1)
        await client.query("DELETE FROM crm_limits WHERE expires_at<=now()");
    }
    return true;
  }).catch((error: unknown) => {
    if (error instanceof LimitReached) return false;
    throw error;
  });
}

export function saveSubmission(
  pool: Pool,
  secret: string,
  form: string,
  label: string,
  answers: Answer[],
) {
  const key = "duplicate:" + digest(secret, JSON.stringify([form, answers]));
  return transaction(pool, async (client) => {
    const inserted = await client.query(
      `INSERT INTO crm_limits(key,attempts,expires_at) VALUES ($1,1,now()+interval '1 minute')
      ON CONFLICT(key) DO UPDATE SET expires_at=excluded.expires_at
       WHERE crm_limits.expires_at<=now()`,
      [key],
    );
    if (inserted.rowCount)
      await client.query("INSERT INTO crm_submissions(form,label,answers) VALUES ($1,$2,$3)", [
        form,
        label,
        JSON.stringify(answers),
      ]);
  });
}

const columns = `id,form,label,left(answers->0->>'value',140) AS preview,created_at AS "createdAt",is_read AS read,archived`;
type Row = {
  id: string;
  form: string;
  label: string;
  preview: string;
  createdAt: Date;
  read: boolean;
  archived: boolean;
};
export async function countUnread(pool: Pool) {
  const count = await pool.query<{ total: number }>(
    "SELECT count(*)::int AS total FROM crm_submissions WHERE NOT archived AND NOT is_read",
  );
  return count.rows[0]?.total ?? 0;
}

export async function list(
  pool: Pool,
  folder: Folder,
  form: string | undefined,
  cursor: { time: string; id: string } | undefined,
  search: string | undefined,
) {
  const [page, unread] = await Promise.all([
    pool.query<Row>(
      `SELECT ${columns} FROM crm_submissions
      WHERE archived=$1 AND ($2::text IS NULL OR form=$2)
      AND (NOT $3::boolean OR NOT is_read)
      AND ($4::timestamptz IS NULL OR (created_at,id)<($4,$5::uuid))
      AND ($6::text IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(answers) answer WHERE strpos(lower(answer->>'value'),lower($6))>0))
      ORDER BY created_at DESC,id DESC LIMIT 26`,
      [folder === "archived", form, folder === "unread", cursor?.time, cursor?.id, search],
    ),
    countUnread(pool),
  ]);
  const items = page.rows.slice(0, 25);
  const last = items.at(-1);
  return {
    items,
    unread,
    next: page.rows.length > 25 && last ? last.createdAt.toISOString() + "_" + last.id : null,
  };
}

export async function get(pool: Pool, id: string) {
  const result = await pool.query<Row & { answers: Answer[] }>(
    `SELECT ${columns},answers FROM crm_submissions WHERE id=$1`,
    [id],
  );
  return result.rows[0];
}

export async function change(pool: Pool, command: Mutation) {
  const statements = {
    read: "UPDATE crm_submissions SET is_read=true WHERE id=$1",
    unread: "UPDATE crm_submissions SET is_read=false WHERE id=$1",
    archive: "UPDATE crm_submissions SET archived=true WHERE id=$1",
    restore: "UPDATE crm_submissions SET archived=false WHERE id=$1",
    delete: "DELETE FROM crm_submissions WHERE id=$1",
  };
  return (await pool.query(statements[command.action], [command.id])).rowCount === 1;
}
