# What Is Counted

Analytics stores one row per calendar day, page and consenting browser, with a view count. This pseudonymous history links the pages the same browser viewed on different days. The default retention period is 365 days. New dashboard sign-ins through Core 0.0.2 leave the session IP and user agent empty. Login rate limits can use a keyed digest of the client address.

| Stored                                              | Not stored                                                      |
| --------------------------------------------------- | --------------------------------------------------------------- |
| The day in the configured time zone                 | IP addresses, user agents, referrers, screen sizes or languages |
| The canonical pathname of an approved page          | Query strings, fragments, titles or form data                   |
| A random identifier issued when the visitor accepts | Fingerprints, device IDs or account links                       |
| The number of views of that page on that day        | Events, clicks, scroll depth, durations or sessions             |

The identifier lives in an HttpOnly, host-only cookie with `SameSite=Lax`, `Path=/` and `Secure` on HTTPS. Its value carries the identifier, its expiry and a signature, and it expires after `consentDays`, 365 by default. Script on the page cannot read it. The `user-agent` header is checked against a short list of bot and automation patterns for each request and then discarded. Pass `isBot` to replace the check or `false` to turn it off.

The browser keeps the decision itself in `localStorage`, without an identifier. Rows older than the retention period are deleted by [the cleanup command](../operations/retention-and-costs.md#delete-old-history).

## Caveats for Your Privacy Policy

- **Consent is still required.** The cookie is not strictly necessary, so most EU and UK sites need opt-in consent before setting it. Treat the identifier as pseudonymous personal data: it can single out a browser across visits until it expires or is withdrawn.
- **Describe it.** Name the cookie, its purpose, its lifetime, the retention period, who can see the dashboard and how to withdraw. Link the policy with `policyUrl`.
- **Your host still sees traffic.** Hosting providers, CDNs and firewalls log requests, including IP addresses, under their own terms. This package does not control those logs.
- **Counts are approximate in practice.** Declines, blocked cookies, private windows, cleared storage, bots that pass the filter, dropped requests during overload and paused collection all change the numbers. Unique visitors are browsers, not people.
- **Withdrawal is not deletion.** Withdrawing stops future counting and clears the cookie. Earlier rows stay until retention removes them, because the identifier is not linked to a person. If you must erase earlier rows on request, delete them by identifier in PostgreSQL. The visitor cannot read their identifier, so plan how you would verify such a request.
- **Database location matters.** The rows live in your PostgreSQL provider's region. Mention it if your policy lists processors.

This page describes the software. It is not legal advice.

[Consent Panel](../consent/consent-panel.md) / [Retention and Costs](../operations/retention-and-costs.md)
