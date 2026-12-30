import { AnalyticsLink } from "@7ovr/analytics/admin";
import { CollectionLinks } from "@7ovr/cms/admin";
import { Admin } from "@7ovr/crm/admin";
import "@7ovr/crm/admin.css";
import { collections } from "../links";

export default function InboxPage() {
  return (
    <Admin
      basePath="/admin"
      navigation={<CollectionLinks collections={collections} />}
      afterFolders={<AnalyticsLink />}
    />
  );
}
