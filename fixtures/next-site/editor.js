import { createAnalytics } from "@7ovr/analytics";
import { createCms } from "@7ovr/cms/next";
import { connect } from "@7ovr/core/postgres";
import { createCrm } from "@7ovr/crm";
import { site } from "./site.mjs";

const pool = connect(process.env.DATABASE_URL);
export const editor = createCms(site, {
  pool,
  draftRecovery: true,
  publicationCache: process.env.FIXTURE_CACHE,
});
export const crm = createCrm(
  {
    newsletter: {
      label: "Newsletter",
      fields: {
        email: { type: "email", label: "Email", required: true },
        optIn: { type: "consent", label: "Send me news", required: true },
      },
    },
    contact: {
      label: "Contact",
      fields: {
        email: { type: "email", label: "Email", required: true },
        message: { type: "textarea", label: "Message", required: true },
      },
    },
  },
  { pool, authorizeAdmin: editor.authorizeAdmin, retentionMonths: { contact: 12 } },
);
export const analytics = createAnalytics({
  pool,
  authorizeAdmin: editor.authorizeAdmin,
  authNamespace: "cms",
  excludedPaths: ["/en/news"],
});
export const adminHandler = editor.adminHandler;
