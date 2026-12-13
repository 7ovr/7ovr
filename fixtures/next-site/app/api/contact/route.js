import { crm } from "../../../editor";
export const POST = crm.submit("contact", { successPath: "/contact?sent=1" });
