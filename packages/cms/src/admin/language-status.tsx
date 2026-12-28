import { ChevronDownIcon } from "lucide-react";
import { Badge } from "@7ovr/ui/badge";
import { HoverPopover, PopoverContent, PopoverTitle, PopoverTrigger } from "@7ovr/ui/popover";
import type { PublicationState } from "@/admin/client";
import { useAdminLanguage } from "@/admin/i18n";
import { StatusBadge, StatusIcon, useStatusText } from "@/admin/status-badge";

export function LanguageStatus({
  languages,
  shared,
}: {
  languages: { code: string; name: string; status: PublicationState }[];
  shared: PublicationState;
}) {
  const { t } = useAdminLanguage();
  const statusText = useStatusText();
  const items = languages.map(({ code, name, status }) => ({
    key: code,
    short: code.toUpperCase(),
    name,
    status,
  }));
  if (shared === "Changed" || shared === "Draft")
    items.push({
      key: "shared",
      short: t("Shared fields"),
      name: t("Shared fields"),
      status: shared,
    });
  const title = t("Languages");
  return (
    <div className="flex min-w-0">
      <HoverPopover>
        <PopoverTrigger
          openOnHover
          onClick={(event) => event.stopPropagation()}
          aria-label={
            title +
            ": " +
            items
              .map(
                ({ short, name, status }) =>
                  name + (short === name ? "" : " (" + short + ")") + " · " + statusText(status),
              )
              .join(", ")
          }
          render={
            <Badge
              variant="secondary"
              className="relative h-auto min-h-6 max-w-full shrink cursor-pointer flex-wrap overflow-visible after:absolute after:inset-x-0 after:-inset-y-2.5 justify-start gap-x-2.5 gap-y-1 font-normal whitespace-normal hover:bg-accent aria-expanded:bg-accent"
              render={<button type="button" />}
            />
          }
        >
          {items.map(({ key, short, status }) => (
            <span key={key} className="inline-flex items-center gap-1" data-status={status}>
              <StatusIcon status={status} className="size-3" />
              {short}
            </span>
          ))}
          <ChevronDownIcon aria-hidden="true" className="size-3 text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          onClick={(event) => event.stopPropagation()}
          className="w-auto min-w-60 max-w-(--available-width) p-3"
        >
          <PopoverTitle>{title}</PopoverTitle>
          <dl className="grid gap-2">
            {items.map(({ key, name, status }) => (
              <div key={key} className="flex items-center justify-between gap-6">
                <dt className="min-w-0 wrap-anywhere">{name}</dt>
                <dd>
                  <StatusBadge status={status} />
                </dd>
              </div>
            ))}
          </dl>
        </PopoverContent>
      </HoverPopover>
    </div>
  );
}
