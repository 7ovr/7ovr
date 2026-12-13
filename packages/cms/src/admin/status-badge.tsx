import { useAdminLanguage } from "@/admin/i18n";
import { cn } from "cn";
import { Badge } from "@/admin/ui/badge";
import type { PublicationState } from "@/admin/client";
import type { publicationSummary } from "@/admin/collection-index";
import { CheckIcon, XIcon, MinusIcon, PencilIcon, CircleDotIcon } from "lucide-react";

type Status = PublicationState | ReturnType<typeof publicationSummary>["label"];
const icons = {
  "Not started": [XIcon, "text-muted-foreground"],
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
}: {
  status: Status;
  children?: string;
  className?: string;
}) {
  const { t } = useAdminLanguage();
  const [Icon, tone] = icons[status];
  return (
    <Badge
      variant="secondary"
      data-status={status}
      className={cn("gap-1.5 font-normal", className)}
    >
      <Icon aria-hidden="true" className={tone} />
      {children ?? t(status)}
    </Badge>
  );
}
