"use client";
import { ChartColumnIcon } from "lucide-react";
import { WorkspaceNavigation } from "@7ovr/ui/workspace";
import { workspacePath, type WorkspaceBase } from "@7ovr/ui/workspace-path";
import { useCopy } from "@/admin/presentation";

export function AnalyticsLink({
  basePath = "/admin",
  current = false,
}: {
  basePath?: WorkspaceBase;
  current?: boolean;
} = {}) {
  const t = useCopy();
  return (
    <WorkspaceNavigation
      label={t("Reports", "Raporty")}
      {...(current && { current: "analytics" as const })}
      groups={[
        {
          key: "analytics",
          label: t("Analytics", "Statystyki"),
          icon: ChartColumnIcon,
          href: workspacePath(basePath, "analytics"),
        },
      ]}
    />
  );
}
