# Retention, Storage and Costs

Analytics keeps one row per day, page and consenting browser in `analytics_daily`. Each view adds one to `views` with a single parameterized upsert. Page paths are stored once in `analytics_paths` and referenced by integer. Days with paused collection are listed in `analytics_gaps`. Everything runs on your own PostgreSQL database. No paid service, hosted analytics account or firewall plan is required.

## Estimate Storage

Rows per day are roughly consenting visitors multiplied by the distinct pages each one opens. Plan for about 126 bytes per row including receipt fields and the primary key index. These are estimates. Allow extra space for PostgreSQL overhead, paths, gaps and revocation markers.

| Consenting visitors per day | Pages each | Rows per year | Approximate size |
| --------------------------- | ---------- | ------------- | ---------------- |
| 200                         | 3          | 220,000       | 28 MB            |
| 1,000                       | 3          | 1.1 million   | 139 MB           |
| 2,000                       | 3          | 2.2 million   | 277 MB           |

Two developer benchmarks run against a disposable database. Neither touches live data.

```sh
pnpm --filter @7ovr/analytics benchmark <disposable database URL>
pnpm --filter @7ovr/analytics benchmark:report <disposable database URL>
```

The first compares path storage designs. Before consent receipts were added, on PostgreSQL 17 with 538,000 rows, the integer dictionary used 101 bytes per row, a hashed 64-bit path key 128 bytes and an inline pathname 167 bytes.

The second loads about 2.2 million rows over 730 days with 300 paths so two full 365-day periods fit. For each range it times an uncached report with and without a comparison, immediate repeats and revisits. A fresh reader starts with an empty application cache. PostgreSQL may still have data in memory. Report reads use the default five-second deadline. Independent SQL checks visitor and view totals for both periods, daily counts including empty days and the selected period’s page rankings. The benchmark also times writes.

## Repeat Reports

Each Analytics instance keeps up to four recently used reports in memory. These contain aggregate counts, page lists and gap markers without visitor IDs. For example, you can compare the last year with today and return to the yearly report without a second full scan when the database is unchanged.

The previous period adds a totals-only aggregate and a gap lookup to the same statement. It does not rank the previous pages or send another report request. The retention cutoff is part of the cache key. Every stats request still requires authorization. The database checks storage and compares the [PostgreSQL transaction snapshot](https://www.postgresql.org/docs/17/functions-info.html#FUNCTIONS-PG-SNAPSHOT) in the same statement that calculates the report. Reuse requires the same query, instance and snapshot. Writes, including unrelated CMS or CRM changes, can invalidate the snapshot. A read replica always recalculates. A database error fails the request.

Sorting, paging and using Back or Forward within the same complete page list stay in the browser. Refresh, changing the date range and paging through a server-paginated list send a request and can wake Neon. Invalid or expired ranges are rejected before calling the site's authorization handler. The benchmark reports the time to return to a range after looking at its last day separately from an immediate repeat.

## Storage Budget

`storageBudgetMb`, or `ANALYTICS_STORAGE_BUDGET_MB`, defaults to 250 MB and covers the four analytics tables. It is a soft limit checked by each server instance.

- The first eligible batch on a new instance measures storage and conditionally writes its counts in one SQL statement. At a full budget it skips all views and new paths. Later batches wait for this check before writing.
- The next eligible view checks again after 30 minutes, or 10 minutes above 80% of the budget. A full budget backs off to 10, 20 and 40 minutes, then hourly. There is no timer or background query. Opening the dashboard also updates the storage state on the instance that serves it.
- At 80% it calls `onWarning`, which defaults to `console.warn`, and the dashboard shows a warning. Warnings repeat only when the state changes and contain sizes, never paths or identifiers.
- At 100% it stops writing views. The check that finds the budget full records the day as incomplete in the same statement. Browsers are told to pause sending views until the next check.

### Allocated Space and Pruning

PostgreSQL keeps the file space of deleted rows. After `analytics-prune`, `pg_total_relation_size` stays the same, and VACUUM marks the space for reuse by new rows instead of returning it. Analytics therefore reports two numbers.

| Number              | Meaning                                                                                                                                                         |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Allocated**       | Space PostgreSQL holds for the four tables, including free space left by deleted rows.                                                                          |
| **Used** (estimate) | Below 80% of the budget, the allocated size. Above it, daily rows multiplied by 126 bytes, plus the path, gap and revocation tables, never more than allocated. |

Above 80%, daily rows are the larger of PostgreSQL's live row statistic and the row count saved by the last VACUUM or ANALYZE. A table that was never vacuumed or analyzed counts as fully used. Live row statistics restart from zero after crash recovery, a failover, `pg_stat_reset()` or a host restart that discards them, so a large table could otherwise look almost empty after one new row. Taking the larger number keeps the budget conservative.

The budget state follows the used estimate, so collection resumes after pruning without `VACUUM FULL`. Pruning lowers the live row statistic at once. The saved row count drops when the cleanup run finishes and runs `ANALYZE analytics_daily` once, or when autovacuum processes the table. If you delete rows by hand, run `ANALYZE analytics_daily` afterwards. ANALYZE needs the table owner, usually the role that ran `analytics-migrate`. With another role PostgreSQL skips it with a warning and the estimate waits for autovacuum. The storage badge below the Pages table shows estimated use against the budget. Hover over it, tap it or focus it and press Enter to see allocated space. The estimate is approximate, so leave headroom in your database plan.

## Limits at a Glance

| Limit                    | Default                                                   | Notes                                                                                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| View budget              | 2 seconds, `timeouts.collectionMs` from 100 to 10,000     | Each write includes pool wait and transaction. A follower can also wait for one shared storage check.                                                                                                                                                           |
| Report budget            | 5 seconds, `timeouts.reportMs` from 100 to 30,000         | Authorization, pool wait and query together.                                                                                                                                                                                                                    |
| Request body             | 1 KB with its own time limit                              | Checked before PostgreSQL.                                                                                                                                                                                                                                      |
| Concurrent database work | 4 per instance, `traffic.concurrentRequests` from 1 to 64 | Shared by views and reports. Reports use at most half. Extra requests get `429`.                                                                                                                                                                                |
| Connections              | The pool's `max`, 10 for pools from `connect()`           | Analytics work stays within the concurrency limit above. Cleanup and standalone sign-in use the same pool.                                                                                                                                                      |
| Storage budget           | 250 MB, `storageBudgetMb`                                 | Soft limit checked every 30 minutes, every 10 above 80%, with backoff when full.                                                                                                                                                                                |
| Failure pause            | 1 second, doubling to 5 minutes                           | Starts when the failed attempt ends, so a slow timeout still pauses for the full interval.                                                                                                                                                                      |
| Database wake-ups        | Accepted views, dashboard loads and cleanup runs          | No timers, polling or background queries. Grants, refusals without an ID and filtered views skip PostgreSQL. Withdrawal with a valid cookie can wake the database and scan the daily table. A storage check can wake the database even if it pauses collection. |

## Database Failures and Incomplete Days

- Each batch gets a 2 second budget for its pooled connection and write, and each report 5 seconds. A batch that waits for the first storage check then receives its own write budget. With the defaults, that can take around 4 seconds in total. Change them with `timeouts: { collectionMs, reportMs }`. Reading the request body has its own 2 second limit. The 2 second default was chosen without measurements against a waking Neon database. If cold starts take longer, views arriving during the wake-up are dropped and recorded as an incomplete day. Raise `collectionMs` if that happens often.
- Report authorization counts against the report budget. If it has not finished by then, the request answers `503`. The work slot stays taken until the authorization settles, so slow sign-in checks cannot pile up beyond the concurrency limit.
- Writes and reports run in a short transaction with `SET LOCAL statement_timeout` set to the time left, so PostgreSQL cancels a blocked or slow statement itself. The setting ends with the transaction and never reaches other products sharing the pool. An outstanding checkout keeps its concurrency slot after a timeout until it fails or the late connection goes straight back to the pool. If PostgreSQL stops answering entirely, the request gives up one second after its budget and closes that connection. Network delays can still stretch a request beyond these figures.
- Each batch takes three database round trips. These begin the transaction with the timeout and visitor locks, run the conditional write and commit. Establishing a new connection adds network, TLS and authentication exchanges. The benchmark replays identical views as individual transactions, batches of four and unbounded writes, checking the total after each run. The full batch case models simultaneous arrivals on a single instance.
- If PostgreSQL fails or times out, that instance stops writing for 1 second, doubling up to 5 minutes, counted from the end of the failed attempt. Browsers receive `Retry-After` and pause until then.
- Each instance runs at most four analytics database operations at once, shared by views and reports. Reports use at most two of them and are authorized inside that limit. Extra views get `429`.

Incomplete days are recorded in the same statement as the next successful write or storage check. While PostgreSQL is unreachable they are held in memory, up to 16 per instance, and are lost if the instance stops first. Treat gap markers as best effort. The dashboard lists the incomplete days in the selected range with the reason.

## Delete Old History

`ANALYTICS_RETENTION_DAYS` keeps 365 days by default, including today. The dashboard never shows older days, even before cleanup runs. Presets start at the oldest kept day, and custom ranges must end between that day and today.

### Prune From the Site

Run cleanup through the same `analytics` instance the site uses, so it applies the site's own `retentionDays` and `timeZone`. On Vercel Cron, call it from a route that checks the cron secret.

```ts
import { timingSafeEqual } from "node:crypto";
import { analytics } from "@/lib/analytics";

export async function GET(request: Request) {
  const expected = Buffer.from("Bearer " + (process.env.CRON_SECRET ?? ""));
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  if (
    !process.env.CRON_SECRET ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return new Response(null, { status: 401 });
  let deleted = 0;
  let remaining = false;
  for (let batch = 0; batch < 20; batch++) {
    const result = await analytics.purgeExpired({ apply: true, limit: 1000 });
    deleted += result.deleted;
    remaining = result.remaining;
    if (!result.more) break;
  }
  return Response.json({ deleted, remaining });
}
```

`purgeExpired({ limit, apply })` previews unless `apply` is `true` and returns:

| Field       | Meaning                                                                                                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------- |
| `cutoff`    | Rows before this day are expired                                                                                      |
| `matched`   | Expired rows in this batch, at most `limit`                                                                           |
| `deleted`   | Rows deleted, `0` in a preview                                                                                        |
| `gaps`      | Old incomplete-day markers removed or, in a preview, found                                                            |
| `paths`     | Unused paths deleted                                                                                                  |
| `more`      | Another call would find unlocked expired rows. An exact final batch returns `false`.                                  |
| `remaining` | Expired rows still exist, including rows another transaction holds locked                                             |
| `analyzed`  | The call refreshed table statistics. It happens once, on the final batch of a run that deleted rows on this instance. |

### Prune From the Command Line

```sh
npx analytics-prune
npx analytics-prune --apply --retention-days 365 --time-zone Europe/Warsaw --limit 1000 --batches 100
```

The command cannot see options passed to `createAnalytics` in code. It prints the retention period and time zone it uses and where each came from. A preview works with the defaults. `--apply` refuses to run until both come from `--retention-days` and `--time-zone` or from `ANALYTICS_RETENTION_DAYS` and `ANALYTICS_TIME_ZONE`, so a site configured with longer retention in code never loses history to the default. It reads `.env.local` and `.env` from the working directory even when `DATABASE_URL` is already set, and values already in the environment win.

### How Cleanup Works

Each batch deletes up to `--limit` rows with `FOR UPDATE SKIP LOCKED`, so it skips rows that other transactions hold. Old incomplete-day markers are removed too. The batch then reports whether unlocked expired rows remain. When only locked rows are left, the run stops instead of retrying them in a loop.

After the batch commits, cleanup checks the paths whose rows it deleted, 100 at a time, each group in its own short transaction. It checks each candidate with up to one index lookup per kept day. Only when a path in the group looks unused does it wait, for up to a second, for a share lock on `analytics_paths`, rechecks within a one second statement limit and deletes. New views pause only while that lock is held, and a view recorded at the same moment cannot point to a deleted path. If the lock is busy or the recheck runs out of time, those paths stay in the dictionary. Each takes a few dozen bytes and has no rows to show.

The command stops after the last batch or after `--batches` batches. It exits with code 2 if expired rows remain, including rows locked by another transaction, and with code 0 when nothing expired is left. Schedule it next to other database maintenance with the site's settings in the environment, or prefer the route above.

## Emergency Switch

Set `ANALYTICS_ENABLED=false` and redeploy, or pass `enabled: false`. The view handler answers `204` with a pause signal without reading the body or touching PostgreSQL, and browsers stop sending views for an hour. `analytics.page()` returns `null`, so pages rendered after the change load no tracker. Static pages built earlier still send a view until they pause. While disabled, the server refuses grants. Omit the new-consent prompt while keeping settings available to existing visitors. Withdrawal keeps working, and the dashboard shows that collection is off.

## Keep Database Costs Low

The first eligible view starts work immediately. Other validated views on the same instance and calendar day can join while it waits for the storage check or a pool connection. Each request still occupies a concurrency slot, limiting a batch to four views by default. There is no timer, background worker or external queue. Once the connection arrives, the batch closes. PostgreSQL takes shared locks for all participating browsers before checking expiry and revocation. A repeated view adds to the count even if it shares a row with another view in the batch. Every request waits for the same commit, so a failed transaction affects the whole batch.

Batching reduces connections and commits during bursts. Isolated views still wake a sleeping database. A second page in the same visit can extend the awake window even when the daily counter already exists. Normal writes skip the gap table unless there are missing days to record. Granting consent, declining without a visitor cookie and serving cached page markup require no Analytics database connection. Withdrawing with a valid cookie still needs a transaction to erase the visitor's rows and block replay.

Check the whole site when investigating idle time. A CMS redirect proxy can query PostgreSQL before a visitor makes a choice. On a static site, defer ordinary redirects to the catch-all page where supported. Disable the CRM unread badge in long-lived editor tabs with `<FolderLinks unread={false} />` if the minute-by-minute refresh is unnecessary.

[Neon Free quotas](https://neon.com/faqs/free-plan-limits-and-quotas) currently include 100 CU-hours per project each month, 5 GB of public network transfer per project and 1 GB of storage per project, subject to a 20 GB storage limit across the account. At a constant 0.25 CU the monthly allowance buys about 400 active hours, roughly 13 hours a day in a 30-day month. Higher compute sizes use the allowance faster.

When compute or transfer runs out, Neon suspends the project until reset or upgrade. CMS and CRM operations on the same project lose database access too. The 250 MB analytics budget estimates storage only. It cannot protect compute, transfer or overall database capacity.

Check project usage after launch and after traffic increases. If projected use leaves too little room for CMS and CRM, turn off collection with `ANALYTICS_ENABLED=false` and redeploy before the quota runs out. Leave the consent endpoint available for withdrawals. Firewall rules can filter abuse, but regular consenting traffic can still prevent suspension.

- [Neon Free suspends compute after five idle minutes](https://neon.com/docs/guides/scale-to-zero-guide). An isolated view or dashboard request can still wake the database. Shorter queries reduce work while it is awake. Traffic arriving throughout the day may still keep it running.
- Pages and dashboard tabs opened in the background wait for visibility before sending a view or loading statistics. Closing a tab before it becomes visible avoids that request. Consent changes still take effect immediately.
- The dashboard never polls. Render `FolderLinks` with `unread={false}` on the analytics page because the CRM unread badge refreshes every minute. Avoid health checks against the reports API. Run daily cleanup alongside other scheduled database maintenance when possible so they share a wake-up.
- Each counted view writes immediately. If starting the database takes longer than the collection timeout, the view is dropped and Analytics tries to record a gap on a later successful write. The default timeout is not based on Neon measurements; adjust `timeouts.collectionMs` after watching your own cold starts.
- Use the pooled connection string for the site and the direct one for migrations, as described in [Pools and Migrations](https://unpkg.com/@7ovr/core/dist/docs/postgres/pools-and-migrations.html).
- Set `ANALYTICS_ENABLED=false` on preview deployments that share a production database, or give them their own branch.
- Optional firewall or proxy rules stop abusive traffic before it starts a function or wakes the database. See [Vercel Firewall](vercel-firewall.md).

Changing `ANALYTICS_TIME_ZONE` affects new rows only. Existing rows keep the day they were recorded under.

[What Is Counted](../privacy/what-is-counted.md) / [Next.js Integration](../setup/next-integration.md)
