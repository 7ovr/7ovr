# Protect the Routes With Vercel Firewall

These rules are optional. Analytics needs no firewall, WAF or paid plan. The handlers already reject bad requests before they reach PostgreSQL, limit concurrent database work per instance and pause collection when the database fails. Firewall rules reject requests before they start a function, which keeps abusive traffic from costing compute. Which rule types and how many rules you get depends on your Vercel plan, so use the ones available to you. This guide only configures the Vercel Firewall. Analytics does not depend on Vercel, and the same rules translate to any WAF or reverse proxy.

Vercel evaluates custom rules before middleware and functions. Create them under **Firewall** in the project, match on **Request Path** with an exact value, and publish them. Rule and field names in the dashboard may change; check [Vercel's WAF documentation](https://vercel.com/docs/vercel-firewall/vercel-waf/custom-rules) if a label differs. Replace `https://example.com` with your `SITE_URL`.

## Reject Requests the App Would Reject

Use the **Deny** action. Each row is one rule. These requests would fail in the handler anyway, so denying them changes no counts.

| Request Path             | Condition                                                         | Why                                               |
| ------------------------ | ----------------------------------------------------------------- | ------------------------------------------------- |
| `/api/analytics/view`    | Method is not `POST`                                              | Only `POST` records a view                        |
| `/api/analytics/consent` | Method is not `POST` and not `DELETE`                             | Only grant and withdraw exist                     |
| `/api/analytics/stats`   | Method is not `GET`                                               | Reports are read-only                             |
| `/api/analytics/view`    | Header `origin` is not `https://example.com`                      | Browsers send it on same-origin `POST`            |
| `/api/analytics/consent` | Method is `POST` and header `origin` is not `https://example.com` | Leave `DELETE` out so withdrawal is never blocked |
| `/api/analytics/view`    | Header `content-type` does not start with `application/json`      | The handler answers `415`                         |
| `/api/analytics/view`    | Cookie `__Host-7ovr-analytics` does not exist                     | Requests without consent are never counted        |

The last rule saves a function call for every visitor whose cookie has expired or been cleared. The trade-off is that their browser does not learn the cookie is missing, so the panel asks again only when the stored decision expires. Skip that rule if you prefer the panel to reappear sooner.

## Rate Limit by IP Address

Use **Rate Limit** with a fixed one-minute window keyed by IP address. Start every rule with the **Log** follow-up action for a few days of normal traffic. Review the firewall logs, then switch the follow-up action to deny with `429`.

| Request Path             | Extra condition  | Limit per IP | Notes                                                             |
| ------------------------ | ---------------- | ------------ | ----------------------------------------------------------------- |
| `/api/analytics/view`    | Method is `POST` | 60 a minute  | One request per page view. Raise it for kiosks or shared offices. |
| `/api/analytics/consent` | Method is `POST` | 15 a minute  | Applies to issuing consent only                                   |
| `/api/analytics/stats`   | Method is `GET`  | 30 a minute  | Filter and paging changes in the dashboard                        |

Never rate limit or challenge `DELETE /api/analytics/consent`. A visitor must always be able to withdraw. Matching `Method is POST` above leaves it untouched. If you add broader rules, such as a site-wide challenge, add a **Bypass** rule for that method and path first, or move withdrawal behind a separate path you exclude explicitly.

Many visitors share one address on mobile networks and corporate offices. A view over the limit is simply not counted, and the browser never retries.

The firewall counts requests per address at the edge. Analytics stores no IP addresses, and these rules add none to your database. Keep it that way: do not add per-address counters or address logging to the analytics routes to imitate these limits.

## Optional Rules

- **Regional limits.** If the site serves one country, a stricter rate limit for other countries on `/api/analytics/view` reduces bot noise. Keep consent and withdrawal open everywhere.
- **Managed bot protection.** Vercel's managed bot rulesets can deny known automation before it reaches the view route. The handler also discards common bot user agents without storing them.
- **Attack mode.** During an incident, turn on the platform's attack challenge mode, or set `ANALYTICS_ENABLED=false` to stop collection while keeping the site up.

## Other Hosts

Express the same rules in Cloudflare WAF and rate limiting rules, an Nginx `limit_req` zone, or your load balancer. Match the exact paths, keep withdrawal open and start in a log-only mode.

[Retention and Costs](retention-and-costs.md) / [Next.js Integration](../setup/next-integration.md)
