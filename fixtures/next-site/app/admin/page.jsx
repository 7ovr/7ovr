"use client";
import { Admin } from "@7ovr/cms/admin";
import "@7ovr/cms/admin.css";

export default function AdminPage() {
  return <Admin previewPath="/cms-preview" navigation={<a href="/admin/inbox">Inbox</a>} />;
}
