import type { Pool } from "@7ovr/core/postgres";

export const alertMigration = {
  name: "004-owner-alerts.sql",
  sql: `CREATE TABLE crm_alert_settings (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    enabled boolean NOT NULL DEFAULT false,
    generation integer NOT NULL DEFAULT 0,
    binding text,
    budget_day date,
    reserved integer NOT NULL DEFAULT 0,
    suppressed integer NOT NULL DEFAULT 0,
    last_reserved boolean NOT NULL DEFAULT false
  );
  INSERT INTO crm_alert_settings DEFAULT VALUES;
  CREATE TABLE crm_alerts (
    submission_id uuid PRIMARY KEY REFERENCES crm_submissions(id) ON DELETE CASCADE,
    generation integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    due_at timestamptz NOT NULL DEFAULT now(),
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','failed','expired','cancelled')),
    attempts integer NOT NULL DEFAULT 0,
    lease_until timestamptz,
    finished_at timestamptz,
    provider_id text,
    error_category text
  );
  CREATE INDEX crm_alerts_due ON crm_alerts(due_at) WHERE state='pending';
  CREATE INDEX crm_alerts_finished ON crm_alerts(finished_at) WHERE finished_at IS NOT NULL;`,
};

export const reportingMigration = {
  name: "005-alert-reporting.sql",
  sql: "ALTER TABLE crm_alerts ADD COLUMN reported boolean NOT NULL DEFAULT false",
};

export const maxAttempts = 26;
export const providerFailures = [
  "credentials",
  "sender",
  "quota",
  "rejected",
  "uncertain",
] as const;
const failureTypes = [...providerFailures, "form_removed", "exhausted", "expired", "unknown"];
const reasonCounts = failureTypes
  .map((type) => `'${type}', count(*) FILTER(WHERE reason='${type}')`)
  .join(", ");
const today = "(now() AT TIME ZONE 'UTC')::date";
const newDay = `(budget_day IS NULL OR budget_day<${today})`;
export function enqueueSql(insert: string) {
  return `, inserted AS (${insert} RETURNING id),
    reservation AS (
      UPDATE crm_alert_settings SET budget_day=greatest(budget_day,${today}),
        last_reserved=${newDay} OR reserved<$6,
        reserved=CASE WHEN ${newDay} THEN 1 WHEN reserved<$6 THEN reserved+1 ELSE reserved END,
        suppressed=CASE WHEN ${newDay} THEN 0
          WHEN reserved >= $6 THEN suppressed+1 ELSE suppressed END
      WHERE enabled AND binding=$5 AND EXISTS(SELECT 1 FROM inserted)
      RETURNING generation,last_reserved
    ), queued AS (
      INSERT INTO crm_alerts(submission_id,generation)
      SELECT id,generation FROM inserted CROSS JOIN reservation WHERE last_reserved
      RETURNING submission_id
    )
    SELECT submission_id,NOT last_reserved AS suppressed
    FROM reservation LEFT JOIN queued ON true`;
}

export function missingSchema(error: unknown) {
  return (
    error instanceof Error && "code" in error && (error.code === "42P01" || error.code === "42703")
  );
}

export async function hasAlertAccess(pool: Pool, enqueueOnly = false) {
  const { rows } = await pool.query<{ allowed: boolean }>(
    `SELECT has_table_privilege('crm_alert_settings','SELECT')
        AND has_table_privilege('crm_alert_settings','UPDATE')
        AND has_table_privilege('crm_alerts','SELECT')
        AND has_table_privilege('crm_alerts','INSERT')
        AND ($1 OR (has_table_privilege('crm_alerts','UPDATE')
          AND has_table_privilege('crm_alerts','DELETE'))) AS allowed`,
    [enqueueOnly],
  );
  return rows[0]?.allowed === true;
}

export async function schemaUnavailable(pool: Pool, error: unknown) {
  if (error instanceof Error && "code" in error && error.code === "42501")
    return !(await hasAlertAccess(pool, true));
  if (!missingSchema(error)) return false;
  try {
    await pool.query(`SELECT s.singleton,s.enabled,s.generation,s.binding,s.budget_day,s.reserved,s.suppressed,s.last_reserved,
      j.submission_id,j.generation,j.due_at,j.lease_until,j.created_at,j.attempts,j.state,j.finished_at,j.provider_id,j.error_category
      FROM crm_alert_settings s CROSS JOIN crm_alerts j LIMIT 0`);
    return false;
  } catch (probeError) {
    if (missingSchema(probeError)) return true;
    throw probeError;
  }
}

const reportSql = `WITH reported AS (
  UPDATE crm_alerts j SET reported=true FROM crm_alert_settings s
  WHERE s.binding=$1 AND j.generation=s.generation AND j.state IN ('failed','expired')
    AND NOT j.reported
  RETURNING j.submission_id
)`;

export async function health(pool: Pool, binding: string, report = false) {
  const {
    rows: [row],
  } = await pool.query<{
    generation: number;
    enabled: boolean;
    changed: boolean;
    suppressed: number;
    pending: number;
    oldestPendingSeconds: number | null;
    overdue: boolean;
    failed: number;
    expired: number;
    accepted: number;
    unhealthy: boolean;
    newFailures: number;
    failureReasons: Record<string, number>;
  }>(
    `${report ? reportSql : ""}
     SELECT ${report ? "(SELECT count(*)::int FROM reported)" : "0"} AS "newFailures",
      generation,enabled AND binding=$1 AS enabled,enabled AND binding IS DISTINCT FROM $1 AS changed,
    CASE WHEN budget_day=${today} THEN suppressed ELSE 0 END AS suppressed, stats.*
    FROM crm_alert_settings s CROSS JOIN LATERAL (
      SELECT count(*) FILTER(WHERE state='pending')::int AS pending,
        floor(extract(epoch FROM now()-min(created_at) FILTER(WHERE state='pending')))::int AS "oldestPendingSeconds",
        count(*) FILTER(WHERE state='failed')::int AS failed,
        count(*) FILTER(WHERE state='expired')::int AS expired,
        count(*) FILTER(WHERE state='accepted')::int AS accepted,
        jsonb_build_object(${reasonCounts}) AS "failureReasons",
        coalesce(min(created_at) FILTER(WHERE state='pending')<now()-interval '2 hours', false) AS overdue,
        ${report ? "" : "coalesce(bool_or(NOT reported) FILTER(WHERE state IN ('failed','expired')),false) OR"}
        coalesce(max(finished_at) FILTER(WHERE state IN ('failed','expired')) >
        coalesce(max(finished_at) FILTER(WHERE state='accepted'),'-infinity'::timestamptz),false) AS unhealthy
      FROM (SELECT state,created_at,finished_at,reported, CASE WHEN state='expired' THEN 'expired'
        WHEN state='failed' THEN coalesce(error_category,'unknown') END AS reason
        FROM crm_alerts WHERE generation=s.generation) outcomes
    ) stats`,
    [binding],
  );
  if (!row) throw new Error("Missing notification settings");
  return row;
}

export async function cleanup(pool: Pool, binding: string) {
  await pool.query(
    `WITH stale AS (
    SELECT j.submission_id, CASE WHEN NOT s.enabled OR j.generation<>s.generation THEN 'cancelled'
      WHEN j.created_at <= now()-interval '23 hours' THEN 'expired' ELSE 'failed' END AS outcome
    FROM crm_alerts j CROSS JOIN crm_alert_settings s
    WHERE j.state='pending' AND (NOT s.enabled OR j.generation<>s.generation OR
      j.created_at<=now()-interval '23 hours' OR (attempts>=${maxAttempts} AND lease_until<=now()))
      AND (s.binding=$1 OR NOT s.enabled)
    LIMIT 500 FOR UPDATE OF j SKIP LOCKED
  ), finished AS (
    UPDATE crm_alerts j SET state=stale.outcome,finished_at=now(),
      error_category=CASE stale.outcome WHEN 'failed' THEN 'exhausted' ELSE stale.outcome END FROM stale WHERE j.submission_id=stale.submission_id
  )
  DELETE FROM crm_alerts WHERE submission_id IN (
    SELECT submission_id FROM crm_alerts WHERE finished_at < now()-interval '30 days' LIMIT 500
  )`,
    [binding],
  );
}

export async function claim(pool: Pool, binding: string, id?: string) {
  const { rows } = await pool.query<{ id: string; attempts: number; form: string }>(
    `WITH candidate AS (
    SELECT j.submission_id, sub.form FROM crm_alerts j
    JOIN crm_submissions sub ON sub.id=j.submission_id
    JOIN crm_alert_settings s ON s.enabled AND s.generation=j.generation AND s.binding=$1
    WHERE state='pending' AND attempts<${maxAttempts} AND due_at<=now() AND (lease_until IS NULL OR lease_until<=now())
      AND j.created_at>now()-interval '23 hours' AND ($2::uuid IS NULL OR j.submission_id=$2)
    ORDER BY due_at LIMIT 1 FOR UPDATE OF j SKIP LOCKED
  )
  UPDATE crm_alerts j SET attempts=j.attempts+1,lease_until=now()+interval '60 seconds'
    FROM candidate c WHERE j.submission_id=c.submission_id
    RETURNING j.submission_id AS id,j.attempts,c.form`,
    [binding, id ?? null],
  );
  return rows[0];
}

export async function maySend(pool: Pool, binding: string, id: string, attempt: number) {
  const result = await pool.query(
    `SELECT 1 FROM crm_alerts j JOIN crm_alert_settings s ON s.generation=j.generation
    WHERE submission_id=$1 AND attempts=$2 AND state='pending' AND lease_until>now()
      AND s.enabled AND s.binding=$3 AND created_at>now()-interval '23 hours'`,
    [id, attempt, binding],
  );
  return result.rowCount === 1;
}

export async function finish(
  pool: Pool,
  id: string,
  attempt: number,
  state: "pending" | "accepted" | "failed",
  delay: number,
  providerId: string | null,
  category: string | null,
) {
  await pool.query(
    `UPDATE crm_alerts SET state=$3,lease_until=NULL,
    finished_at=CASE WHEN $3='pending' THEN NULL ELSE now() END,
    due_at=now()+$4::double precision*interval '1 millisecond',provider_id=$5,error_category=$6
    WHERE submission_id=$1 AND attempts=$2 AND state='pending'`,
    [id, attempt, state, delay, providerId, category],
  );
}
