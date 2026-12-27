import { useAdminLanguage } from "@/admin/i18n";
import { cn } from "cn";
import { Badge } from "@7ovr/ui/badge";
import type { PublicationState } from "@/admin/client";
import type { publicationSummary } from "@/admin/collection-index";
import { CheckIcon, CircleDashedIcon, MinusIcon, PencilIcon, CircleDotIcon } from "lucide-react";

type Status = PublicationState | ReturnType<typeof publicationSummary>["label"];
const icons = {
  "Not started": [CircleDashedIcon, "text-muted-foreground"],
  Draft: [MinusIcon, "text-warning"],
  Changed: [PencilIcon, "text-info"],
  "Unpublished changes": [PencilIcon, "text-info"],
  "{{live}} of {{total}} live": [CircleDotIcon, "text-info"],
  Published: [CheckIcon, "text-success"],
} as const;

export function StatusBadge({
  status,
  className,
  children,
  name,
}: {
  status: Status;
  children?: string;
  name?: string;
  className?: string;
}) {
  const { t } = useAdminLanguage();
  const [Icon, tone] = icons[status];
  const text = children ?? (status === "Changed" ? t("Published + draft") : t(status));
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
      <Icon aria-hidden="true" className={tone} />
      <span className="min-w-0 wrap-anywhere">{name ? name + " · " + text : text}</span>
    </Badge>
  );
}
