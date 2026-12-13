import { XIcon } from "lucide-react";
import { cn } from "cn";
import { useAdminLanguage } from "@/admin/i18n";
import { Button } from "@/admin/ui/button";

export function ClearFieldButton({
  field,
  disabled,
  className,
  onClick,
}: {
  field: string;
  disabled?: boolean;
  className: string;
  onClick: () => void;
}) {
  const { t } = useAdminLanguage();
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      className={cn("absolute inset-y-0 my-auto text-muted-foreground", className)}
      disabled={disabled}
      aria-label={t("Clear {{field}}", { field })}
      title={t("Clear selection")}
      onClick={onClick}
    >
      <XIcon aria-hidden="true" />
    </Button>
  );
}
