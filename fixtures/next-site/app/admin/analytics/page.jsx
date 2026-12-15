"use client";
import { CollectionLinks } from "@7ovr/cms/admin";
import { FolderLinks } from "@7ovr/crm/admin";
import { Admin } from "@7ovr/analytics/admin";
import "@7ovr/analytics/admin.css";

export default function AnalyticsPage() {
  return (
    <Admin
      basePath="/admin"
      navigation={
        <>
          <CollectionLinks />
          <FolderLinks unread={false} />
        </>
      }
    />
  );
}
