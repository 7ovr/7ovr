"use client";
import { CollectionLinks } from "@7ovr/cms/admin";
import { FolderLinks } from "@7ovr/crm/admin";
import { Admin } from "@7ovr/analytics/admin";
import "@7ovr/analytics/admin.css";
import { collections } from "../links";

export default function AnalyticsPage() {
  return (
    <Admin
      basePath="/admin"
      pageLabels={{ "/en": "Welcome" }}
      editPageHref={(path) =>
        path === "/en" ? "/admin/pages?editPath=" + encodeURIComponent(path) : undefined
      }
      navigation={
        <>
          <CollectionLinks collections={collections} />
          <FolderLinks unread={false} />
        </>
      }
    />
  );
}
