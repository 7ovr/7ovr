"use client";
import { FolderLinks } from "@7ovr/crm/admin";
import { Admin } from "@7ovr/cms/admin";
import "@7ovr/cms/admin.css";

export default function AdminPage() {
  return <Admin basePath="/admin" previewPath="/cms-preview" navigation={<FolderLinks />} />;
}
