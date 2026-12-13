import type { AdminProps } from "@7ovr/crm/admin";
import { createCrm, defineForms, type FormValues, type CrmOptions } from "@7ovr/crm";
import type { FormValues as BrowserValues } from "@7ovr/crm/forms";

const forms = defineForms({
  contact: {
    label: "Contact",
    fields: {
      email: { type: "email", label: "Email", required: true },
      note: { type: "textarea", label: "Note" },
    },
  },
  newsletter: {
    label: "Newsletter",
    fields: {
      email: { type: "email", label: "Email", required: true },
      optIn: { type: "consent", label: "Send me the newsletter", required: true },
    },
  },
});
const crm = createCrm(forms);
export const POST: (request: Request) => Promise<Response> = crm.submit("contact");
export const valid: BrowserValues<typeof forms.newsletter> = {
  email: "reader@example.com",
  optIn: true,
};
type Assert<T extends true> = T;
type Contact = FormValues<typeof forms.contact>;
type Newsletter = FormValues<typeof forms.newsletter>;
export type RejectsUnknownForm = Assert<
  "missing" extends Parameters<typeof crm.submit>[0] ? false : true
>;
export type RejectsMissingEmail = Assert<{ note: string } extends Contact ? false : true>;
export type RejectsFalseConsent = Assert<
  { email: string; optIn: false } extends Newsletter ? false : true
>;
export type RejectsNumbers = Assert<{ email: string; note: number } extends Contact ? false : true>;
export type RejectsMixedAuth = Assert<
  { passwordHash: string; authorizeAdmin: () => Promise<void> } extends CrmOptions ? false : true
>;
export type AllowsOptionalFields = Assert<{ email: string } extends Contact ? true : false>;

export const admin: AdminProps = { defaultLanguage: "pl", brand: { name: "Example" } };
