import type { OwnerAlerts } from "@/owner-alerts";
import { mailArt } from "@/mail-art";

const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';
const envelope = mailArt
  .map(
    (row) =>
      "<tr>" +
      row
        .map(
          ({ color, width }) =>
            `<td colspan="${width}" width="${width * 4}" height="4"${color ? ` bgcolor="${color}"` : ""} style="font-size:0;line-height:0">&nbsp;</td>`,
        )
        .join("") +
      "</tr>",
  )
  .join("");

export function ownerEmail(
  options: Pick<OwnerAlerts, "from" | "to" | "locale">,
  site: string,
  url: string,
) {
  const pl = options.locale === "pl";
  const heading = pl ? "Nowe zapytanie" : "New enquiry";
  const subject = (pl ? "Nowe zapytanie ze strony " : "New enquiry from ") + site;
  const notice = pl
    ? "Ktoś wysłał wiadomość przez formularz na Twojej stronie."
    : "Someone sent you a message through your website.";
  const link = pl ? "Otwórz zapytanie" : "Open enquiry";
  const privacy = pl
    ? "Zaloguj się do skrzynki, aby przeczytać wiadomość i zobaczyć dane kontaktowe."
    : "Sign in to your inbox to read the message and see the sender’s contact details.";
  const name = escapeHtml(site);
  return {
    from: options.from,
    to: options.to,
    subject,
    text: `${subject}\n\n${notice}\n\n${link}\n${url}\n\n${privacy}`,
    html: `<!doctype html>
<html lang="${pl ? "pl" : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f6fa">
<table ${table} width="100%" bgcolor="#f4f6fa">
<tr><td align="center" style="padding:28px 12px">
<table ${table} width="100%" bgcolor="#ffffff" style="max-width:480px;border:1px solid #e1e6ef;border-radius:16px">
<tr><td align="center" style="padding:32px 0 24px;border-radius:16px 16px 0 0;background-image:radial-gradient(#dce5fc 1px,transparent 1px);background-size:12px 12px">
<table ${table} aria-hidden="true" width="84" style="border-collapse:collapse">${envelope}</table>
</td></tr>
<tr><td align="center" style="padding:24px 24px 32px;font-family:Arial,Helvetica,sans-serif">
<p style="margin:0 0 8px;font-size:14px;line-height:20px;font-weight:600;color:#3457cf;word-break:break-word">${name}</p>
<h1 style="margin:0;font-size:28px;line-height:34px;letter-spacing:-0.8px;color:#131927">${heading}</h1>
<p style="margin:12px auto 24px;max-width:320px;font-size:16px;line-height:24px;color:#515e73">${notice}</p>
<table ${table}><tr><td bgcolor="#294fdf" style="border-radius:8px">
<a href="${escapeHtml(url)}" style="display:inline-block;border:solid #294fdf;border-width:13px 22px;border-radius:8px;background:#294fdf;color:#ffffff;font:600 15px/20px Arial,Helvetica,sans-serif;text-decoration:none">${link}&nbsp;&nbsp;&#8594;</a>
</td></tr></table>
</td></tr>
<tr><td align="center" style="border-top:1px solid #edf0f5;padding:18px 24px">
<p style="max-width:340px;margin:0;font:13px/20px Arial,Helvetica,sans-serif;color:#667085">${privacy}</p>
</td></tr></table>
</td></tr></table>
</body></html>`,
  };
}
