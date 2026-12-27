# What Is Counted

Analytics stores one row per calendar day, page and consenting browser, with a view count. This pseudonymous history links the pages the same browser viewed on different days. The default retention period is 365 days. New dashboard sign-ins through Core 0.0.2 leave the session IP and user agent empty. Login rate limits can use a keyed digest of the client address.

| Stored                                              | Not stored                                                      |
| --------------------------------------------------- | --------------------------------------------------------------- |
| The day in the configured time zone                 | IP addresses, user agents, referrers, screen sizes or languages |
| The canonical pathname of an approved page          | Query strings, fragments, titles or form data                   |
| A random identifier issued when the visitor accepts | Fingerprints, device IDs or account links                       |
| Server grant time and consent version               | Names or contact details                                        |
| The number of views of that page on that day        | Events, clicks, scroll depth, durations or sessions             |

The identifier lives in an HttpOnly, host-only cookie with `SameSite=Lax`, `Path=/` and `Secure` on HTTPS. Its value carries the identifier, expiry, server grant time, notice version and a signature, and it expires after `consentDays`, 365 by default. Script on the page cannot read it. The `user-agent` header is checked against a short list of bot and automation patterns for each request and then discarded. Pass `isBot` to replace the check or `false` to turn it off.

The browser keeps the decision itself in `localStorage`, without an identifier. Rows older than the retention period are deleted by [the cleanup command](../operations/retention-and-costs.md#delete-old-history).

## Caveats for Your Privacy Policy

- **Consent is still required.** The cookie is not strictly necessary, so most EU and UK sites need opt-in consent before setting it. Treat the identifier as pseudonymous personal data: it can single out a browser across visits until it expires or is withdrawn.
- **Describe it.** Name the cookie, its purpose, its lifetime, the retention period, who can see the dashboard and how to withdraw. Link the policy with `policyUrl`.
- **Your host still sees traffic.** Hosting providers, CDNs and firewalls log requests, including IP addresses, under their own terms. This package does not control those logs.
- **Counts are approximate in practice.** Declines, blocked cookies, private windows, cleared storage, bots that pass the filter, dropped requests during overload and paused collection all change the numbers. Unique visitors are browsers, not people.
- **Withdrawal erases linked visits.** The client stops immediately. With a valid signed cookie the server deletes that browser's daily rows across all paths and days before clearing the cookie. Counts can decrease. A one-way digest of the random identifier blocks replay until the token expires. Daily cleanup removes expired markers. No cookie means no lookup key. Clearing site data, losing the signing key or letting the cookie expire can leave history subject to normal retention. A separate backup and restore policy is required.
- **Keep the notice.** Archive the wording, settings and effective dates outside the analytics data. Pass the same positive integer `consentVersion` (default 1) to `createAnalytics` and `AnalyticsProvider` or `createAnalyticsClient`. Increment it for material changes. Earlier approvals prompt again and refusals stand. Each counted row contains the signed grant time and revision for its latest accepted view. Issuance alone creates no database record. This proves which server grant accompanied a counted view, without establishing human identity or recording the wording itself.
- **Database location matters.** The rows live in your PostgreSQL provider's region. Mention it if your policy lists processors.

This page describes the software. It is not legal advice.

[Consent Panel](../consent/consent-panel.md) / [Retention and Costs](../operations/retention-and-costs.md)

## Upgrading an existing site

Back up first and run `analytics-migrate` with the same authentication mode before rolling out the new server and client. Check every instance and any cached bundles. Older writers do not honor revocations. Pause old collectors during the transition. Prior rows retain null receipt fields until updated or removed. Review them separately. The migration never infers consent or deletes existing history. Valid old cookies can still erase linked rows but cannot collect views without a new choice. A new approval with a still-valid cookie preserves the browser identifier and original expiry so earlier visits remain erasable. Withdrawal followed by a new grant creates a fresh identifier.

Serve the same origin and signing keys on withdrawal, including the previous key during planned rotation. If the database is unavailable, the endpoint fails without clearing the signed credential. Rejection stays in effect locally and the client retries on reconnect or the next visit. If the visitor never returns, no browser retry can be guaranteed. A withdrawal made in one browser cannot locate other browsers.
