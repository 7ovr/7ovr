"use client";
import type { ReactNode } from "react";
import { InfoIcon } from "lucide-react";
import { Button } from "@/components/button";
import { HoverPopover, PopoverContent, PopoverTrigger } from "@/components/popover";

export function InfoPopover({ label, children }: { label: string; children: ReactNode }) {
  return (
    <HoverPopover>
      <PopoverTrigger
        openOnHover
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            className="relative min-h-6 min-w-6 text-muted-foreground after:absolute after:-inset-2.5"
          />
        }
      >
        <InfoIcon aria-hidden="true" className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="start"
        onClick={(event) => event.stopPropagation()}
        className="w-auto min-w-60 max-w-[min(20rem,var(--available-width))] p-3"
      >
        {children}
      </PopoverContent>
    </HoverPopover>
  );
}
