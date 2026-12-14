import { createCms } from "@7ovr/cms/next";
import { connect } from "@7ovr/core/postgres";
import { createCrm } from "@7ovr/crm";
import { site } from "./site.mjs";

const pool = connect(process.env.DATABASE_URL);
export const editor = createCms(site, { pool });
export const crm = createCrm(
  {
    contact: {
      label: "Contact",
      fields: {
        email: { type: "email", label: "Email", required: true },
        message: { type: "textarea", label: "Message", required: true },
      },
    },
  },
  { pool, authorizeAdmin: editor.authorizeAdmin },
);
export const adminHandler = editor.adminHandler;
