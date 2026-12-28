import { useAdminLanguage } from "@/admin/i18n";
import { cn } from "cn";
import { Badge } from "@7ovr/ui/badge";
import type { PublicationState } from "@/admin/client";
import type { publicationSummary } from "@/admin/collection-index";
import { CheckIcon, CircleDashedIcon, EyeOffIcon, PencilIcon, CircleDotIcon } from "lucide-react";

type Status = PublicationState | ReturnType<typeof publicationSummary>["label"];
const icons = {
  "Not started": [CircleDashedIcon, "text-muted-foreground"],
  Draft: [EyeOffIcon, "text-warning"],
  Changed: [PencilIcon, "text-info"],
  "Unpublished changes": [PencilIcon, "text-info"],
  "{{live}} of {{total}} live": [CircleDotIcon, "text-info"],
  Published: [CheckIcon, "text-success"],
} as const;

export function useStatusText() {
  const { t } = useAdminLanguage();
  return (status: Status) => (status === "Changed" ? t("Published + draft") : t(status));
}

export function StatusIcon({ status, className }: { status: Status; className?: string }) {
  const [Icon, tone] = icons[status];
  return <Icon aria-hidden="true" className={cn(tone, className)} />;
}

export function StatusBadge({
  status,
  className,
  children,
}: {
  status: Status;
  children?: string;
  className?: string;
}) {
  const statusText = useStatusText();
  return (
    <Badge
      variant="secondary"
      data-status={status}
      className={cn(
        "h-auto min-h-5 max-w-full gap-1.5 font-normal whitespace-normal",
        status === "Not started" && "text-muted-foreground",
        className,
      )}
    >
      <StatusIcon status={status} />
      <span className="min-w-0 wrap-anywhere">{children ?? statusText(status)}</span>
    </Badge>
  );
}
