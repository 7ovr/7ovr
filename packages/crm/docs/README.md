# 7Ovr CRM Documentation

Start with [Next.js Integration](routing/next-integration.md) to take a visitor from a contact form to the first unread message in your inbox. For another React app, see [React Without Next.js](routing/react-integration.md).

## Build a Form

- [Define Typed Fields](routing/next-integration.md#define-the-forms) and [Accept Contact Messages](routing/next-integration.md#accept-contact-messages).
- [Show Errors Beside the Fields](forms/submissions.md#show-errors-beside-the-fields) and [Handle Response Codes](forms/submissions.md#response-codes).
- [Collect Newsletter Consent](forms/newsletter-consent.md) with an explicit opt-in.

## Set Up the Inbox

- [Choose Who Signs In](routing/next-integration.md#choose-who-signs-in), [Mount the Inbox](routing/next-integration.md#mount-the-inbox) and [Verify the Setup](routing/next-integration.md#verify-the-setup).
- [Set Up Owner Email Alerts](forms/owner-alerts.md) with Resend or [Use Another Provider](forms/owner-alerts.md#use-another-provider). [Schedule Recovery](forms/owner-alerts.md#schedule-recovery) for interrupted sends.
- [Export Enquiries, Contacts and Newsletter Consent](forms/csv.md) as a filtered CSV file.
- [Browse Contacts](routing/next-integration.md#browse-contacts) and review a sender’s submission history.
- [Share CMS Access](auth/share-cms-access.md) and optionally [Reuse a Connection Pool](auth/share-cms-access.md#reuse-a-connection-pool).
- Review [Spam Controls and Retention](forms/submissions.md#spam-controls-and-retention) and [Customize Submission Limits](forms/submissions.md#customize-submission-limits).

## Add a Dashboard

[Share Sign-In and Connections](https://unpkg.com/@7ovr/analytics/dist/docs/setup/shared-access.html) shows how Analytics can use a standalone CRM login or the CMS session that already opens the inbox.
