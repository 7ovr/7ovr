# Export CRM Records

Sign in and open **Inbox** or **Contacts**. Set the form, status, sort order and optional name or email search. Select **Export CSV** (the download icon on small screens), check the filters and choose **Download CSV**. The file includes **all matching pages**, even if you start on page two. Exporting leaves unread messages unread and keeps the current filters.

## Choose the Records

- **Inbox / Submissions** includes one row per submission. The first columns give the submission ID, form label, receipt time and status. Remaining columns contain the full saved answers, including fields since removed. Each column uses the form and field labels, such as "Contact: Message". A blank cell means no saved answer for that column.
- **Contacts** includes one row per normalized sender email. The name and total number of submissions cover the entire contact history. The timestamp identifies the most recent submission matching your filters. Submissions without an identifiable sender email are excluded. Open the main Contacts list to export.
- **Inbox / Newsletter consent records** is available for forms with email and consent fields. The dialog selects the form when only one matches the filters and has both consent and email fields. Otherwise choose the form. Always select the exact opt-in field yourself. If the form has several email fields, choose which one holds the subscriber address. Check the keys in parentheses when labels are similar. The file includes the submission ID, form label, field key, submitted address, original wording and receipt time for each affirmative choice. Repeat grants remain separate.

Only choose fields used for newsletter signups. A privacy acknowledgement is a different choice. The CRM records historical choices. It cannot verify address ownership, track withdrawals made elsewhere or confirm permission to send today. If form keys or fields changed, verify that the selected keys had the same meaning on older submissions. A missing email stays blank.

## Open and Protect the File

Choose comma or semicolon to match the spreadsheet import settings. The Polish panel starts with a semicolon, which Excel expects there. Files use UTF-8 with a byte order mark, quoted fields and CRLF rows. Embedded quotes and line breaks stay inside their cells. The CRM prefixes formula-like text with an apostrophe. A spreadsheet may display this apostrophe, including before a phone number beginning with +48. Import as text when preserving the exact displayed characters matters.

Store the file privately. Deleting a record or running CRM retention leaves downloaded copies in place. Remove those copies separately when no longer needed.

## Limits and Integration

Each export covers one database snapshot, up to 5,000 data rows and 10 MB including the header. Narrow the filters if a limit is exceeded or preparation times out after 15 seconds. Only one export can read the same inbox at a time. Closing the dialog cancels the download. If the session expires, sign in and request the file again. Empty or failed exports produce no file.

The panel sends its language and the browser's time zone with the request, so column names, statuses and times match what the person sees. Requests without `language` keep the machine names (`submission_id`, `form`, `form_label`, `received_utc`, `status`, `contact.message`) and ISO times in UTC.

The existing inbox POST handler accepts the export request. Keep the route private and forward the full response including its content type and attachment headers. Search terms travel in the request body. Authorization runs again before delivery, so custom authorization callbacks must support repeated checks. Check that the host allows the expected response size and request duration. No new route, database migration or storage service is required.
